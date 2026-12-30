import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createHash, randomBytes } from 'node:crypto';
import { db, sql } from './db.js';
import { readStoredUpload, resolveUploadFilePath, storeUploadFile } from './fileStorage.js';
import { buildReviewDetails } from './review.js';
import { auth, optionalAuth, teacherOnly, studentOnly } from './middleware.js';
import rateLimit from 'express-rate-limit';
import { spawn } from 'child_process';

dotenv.config();
const app = express();
const normalizeDatabaseText=(value)=>{
 if(typeof value!=='string')return value;
 return value.replace(/^\uFEFF/,'').replace(/\u0000/g,'').replace(/\uFFFD/g,'').normalize('NFC').replace(/[ \t]+\n/g,'\n').trim();
};
const distributeExamPoints=(count)=>{
 const totalCents=10000,base=Math.floor(totalCents/count),remainder=totalCents%count;
 return Array.from({length:count},(_,index)=>(base+(index<remainder?1:0))/100);
};
const hashGuestToken=(token)=>createHash('sha256').update(String(token)).digest('hex');
const guestTokenFromRequest=(req)=>{
 const token=String(req.get('x-guest-attempt-token')||'').trim();
 return token&&token.length<=128?hashGuestToken(token):null;
};
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.resolve(__dirname, '../uploads');
fs.mkdirSync(uploadDir,{recursive:true});
const storage = multer.diskStorage({
  destination: (_req,_file,cb)=>cb(null,uploadDir),
  filename: (_req,file,cb)=>cb(null,`${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname).toLowerCase()}`)
});
const upload = multer({storage,limits:{fileSize:5*1024*1024},fileFilter:(_req,file,cb)=>cb(null,/^image\/(png|jpeg|webp)$/.test(file.mimetype))});
const wordStorage = multer.diskStorage({
  destination: (_req,_file,cb)=>cb(null,uploadDir),
  filename: (_req,file,cb)=>cb(null,`${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname).toLowerCase()}`)
});
const wordUpload = multer({
  storage: wordStorage,
  limits:{fileSize:20*1024*1024},
  fileFilter:(req,file,cb)=>{
    if(path.extname(file.originalname).toLowerCase()!=='.docx') return cb(new Error('Chỉ chấp nhận file .docx'));
    cb(null,true);
  }
});
const configuredOrigins=(process.env.CLIENT_ORIGIN||'http://localhost:5173')
 .split(',')
 .map(origin=>origin.trim())
 .filter(Boolean);
configuredOrigins.push('https://quiz-master-teal-seven.vercel.app');
const lanOriginPattern=/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|10(?:\.\d{1,3}){3}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|192\.168(?:\.\d{1,3}){2})(:\d+)?$/;
app.use(cors({
 origin:(origin,callback)=>{
  if(!origin||configuredOrigins.includes(origin)||lanOriginPattern.test(origin)) return callback(null,true);
  return callback(new Error('Origin không được phép truy cập API.'));
 },
 methods:['GET','POST','PUT','PATCH','DELETE','OPTIONS'],
 allowedHeaders:['Content-Type','Authorization','X-Guest-Attempt-Token']
}));
app.use(express.json({limit:'10mb'}));
app.get('/uploads/*',async(req,res,next)=>{
 try{
  const stored=await readStoredUpload(`/uploads/${req.params[0]}`);
  if(stored){res.type(stored.MimeType).send(stored.Content);return;}
  next();
 }catch(error){next(error);}
});
app.use('/uploads',express.static(uploadDir));
app.use('/api/auth',rateLimit({windowMs:15*60*1000,limit:100}));

app.get('/api/health/live',(_req,res)=>res.json({ok:true,service:'quizmaster-api'}));
app.get('/api/health',async(_req,res)=>{try{await db();res.json({ok:true,database:'connected'});}catch{res.status(500).json({ok:false,message:'Không kết nối được cơ sở dữ liệu.'});}});
app.post('/api/auth/register',async(req,res)=>{
 try{
  const {fullName,email,password,role}=req.body;
  if(!fullName?.trim()||!email?.trim()||!password||password.length<8||!['teacher','student'].includes(role)) return res.status(400).json({message:'Vui lòng nhập đủ thông tin; mật khẩu tối thiểu 8 ký tự.'});
  if(role==='teacher' && (!process.env.TEACHER_REGISTRATION_CODE || req.body.teacherCode!==process.env.TEACHER_REGISTRATION_CODE)) return res.status(403).json({message:'Mã đăng ký giáo viên không hợp lệ.'});
  const p=await db(), hash=await bcrypt.hash(password,12);
  const r=await p.request().input('n',sql.NVarChar,fullName.trim()).input('e',sql.NVarChar,email.trim().toLowerCase()).input('p',sql.NVarChar,hash).input('r',sql.VarChar,role)
   .query('INSERT INTO Users(FullName,Email,PasswordHash,Role) OUTPUT INSERTED.Id,INSERTED.FullName,INSERTED.Email,INSERTED.Role VALUES(@n,@e,@p,@r)');
  res.status(201).json({user:r.recordset[0]});
 }catch(e){const duplicate=e.number===2627||e.number===2601||e.code==='23505';res.status(duplicate?409:500).json({message:duplicate?'Email đã được sử dụng.':'Không thể tạo tài khoản.',detail:duplicate?undefined:e.message});}
});
app.post('/api/auth/login',async(req,res)=>{
 try{
  const p=await db(),r=await p.request().input('e',sql.NVarChar,(req.body.email||'').trim().toLowerCase()).query('SELECT TOP 1 * FROM Users WHERE Email=@e');
  const u=r.recordset[0];
  if(!u||!(await bcrypt.compare(req.body.password||'',u.PasswordHash))) return res.status(401).json({message:'Email hoặc mật khẩu không đúng.'});
  const user={id:u.Id,fullName:u.FullName,email:u.Email,role:u.Role};
  res.json({token:jwt.sign({id:u.Id,role:u.Role,fullName:u.FullName},process.env.JWT_SECRET,{expiresIn:'8h'}),user});
 }catch(e){res.status(500).json({message:'Lỗi đăng nhập.',detail:e.message});}
});
app.get('/api/me',auth,(req,res)=>res.json({user:req.user}));

// Subjects
app.get('/api/subjects',auth,async(req,res)=>{const p=await db();const r=await p.request().input('id',sql.Int,req.user.id).query('SELECT s.*,u.FullName AS CreatorName FROM Subjects s JOIN Users u ON u.Id=s.CreatedBy ORDER BY s.Id DESC');res.json(r.recordset);});
app.post('/api/subjects',auth,teacherOnly,async(req,res)=>{try{const p=await db(),r=await p.request().input('n',sql.NVarChar,req.body.name?.trim()).input('d',sql.NVarChar,req.body.description||null).input('u',sql.Int,req.user.id).query('INSERT INTO Subjects(Name,Description,CreatedBy) OUTPUT INSERTED.* VALUES(@n,@d,@u)');res.status(201).json(r.recordset[0]);}catch(e){res.status(400).json({message:'Không thể tạo môn học. Tên có thể đã tồn tại.',detail:e.message});}});
app.put('/api/subjects/:id',auth,teacherOnly,async(req,res)=>{const p=await db(),r=await p.request().input('id',sql.Int,req.params.id).input('n',sql.NVarChar,req.body.name?.trim()).input('d',sql.NVarChar,req.body.description||null).query('UPDATE Subjects SET Name=@n,Description=@d OUTPUT INSERTED.* WHERE Id=@id');res.json(r.recordset[0]||null);});
app.delete('/api/subjects/:id',auth,teacherOnly,async(req,res)=>{try{const p=await db();await p.request().input('id',sql.Int,req.params.id).query('DELETE FROM Subjects WHERE Id=@id');res.json({message:'Đã xóa môn học.'});}catch(e){res.status(409).json({message:'Không thể xóa môn học đang được câu hỏi/đề thi sử dụng.'});}});

// Questions and answers
const QUESTION_TYPES=new Set(['single','multiple','true_false','essay']);
function applyQuestionFilters(request,query){
 const filters=['ISNULL(q.IsDeleted,0)=0'];
 const type=String(query.questionType||'all');
 if(type!=='all'){
  if(!QUESTION_TYPES.has(type))throw Object.assign(new Error('Loại câu hỏi không hợp lệ.'),{statusCode:400});
  request.input('questionType',sql.NVarChar(20),type);
  filters.push('q.QuestionType=@questionType');
 }
 const subject=String(query.subjectId||'all');
 if(subject!=='all'){
  const subjectId=Number(subject);
  if(!Number.isSafeInteger(subjectId)||subjectId<1)throw Object.assign(new Error('Môn học không hợp lệ.'),{statusCode:400});
  request.input('subjectId',sql.Int,subjectId);
  filters.push('q.SubjectId=@subjectId');
 }
 const importBatch=String(query.importBatchId||'all');
 if(importBatch==='none')filters.push('q.ImportBatchId IS NULL');
 else if(importBatch!=='all'){
  const importBatchId=Number(importBatch);
  if(!Number.isSafeInteger(importBatchId)||importBatchId<1)throw Object.assign(new Error('File Word không hợp lệ.'),{statusCode:400});
  request.input('importBatchId',sql.Int,importBatchId);
  filters.push('q.ImportBatchId=@importBatchId');
 }
 const search=typeof query.search==='string'?query.search.trim().slice(0,4000):'';
 if(search){
  request.input('search',sql.NVarChar(4000),search);
  filters.push('CHARINDEX(@search,q.Content)>0');
 }
 return filters.join(' AND ');
}
app.get('/api/questions',auth,teacherOnly,async(req,res)=>{
 try{
  const p=await db(),request=p.request(),where=applyQuestionFilters(request,req.query);
  const r=await request.query(`SELECT q.*,s.Name SubjectName,b.FileName ImportFileName,b.ImportedAt ImportDate FROM Questions q JOIN Subjects s ON s.Id=q.SubjectId LEFT JOIN QuestionImportBatches b ON b.Id=q.ImportBatchId WHERE ${where} ORDER BY q.Id DESC`);
  const rows=r.recordset;
  for(const q of rows){const a=await p.request().input('id',sql.Int,q.Id).query('SELECT Id,QuestionId,Content,IsCorrect FROM Answers WHERE QuestionId=@id');q.answers=a.recordset;}
  res.json(rows);
 }catch(e){res.status(e.statusCode||500).json({message:e.statusCode?e.message:'Không thể tải câu hỏi.',detail:e.statusCode?undefined:e.message});}
});
app.get('/api/question-imports',auth,teacherOnly,async(_req,res)=>{
 try{
  const p=await db();
  const r=await p.request().query(`
   SELECT b.Id,b.FileName,b.ImportedAt,b.SubjectId,s.Name SubjectName,COUNT(q.Id) QuestionCount
   FROM QuestionImportBatches b
   JOIN Subjects s ON s.Id=b.SubjectId
   LEFT JOIN Questions q ON q.ImportBatchId=b.Id AND ISNULL(q.IsDeleted,0)=0
   GROUP BY b.Id,b.FileName,b.ImportedAt,b.SubjectId,s.Name
   HAVING COUNT(q.Id)>0
   ORDER BY b.ImportedAt DESC,b.Id DESC`);
  res.json(r.recordset);
 }catch(e){res.status(500).json({message:'Không thể tải danh sách file Word.',detail:e.message});}
});
app.get('/api/questions/counts',auth,teacherOnly,async(req,res)=>{
 try{
  const p=await db(),request=p.request(),where=applyQuestionFilters(request,{...req.query,questionType:'all'});
  const r=await request.query(`SELECT COALESCE(NULLIF(q.QuestionType,''),'single') QuestionType,COUNT_BIG(1) Count FROM Questions q WHERE ${where} GROUP BY COALESCE(NULLIF(q.QuestionType,''),'single')`);
  const counts={all:0,single:0,multiple:0,true_false:0,essay:0};
  for(const row of r.recordset){const type=QUESTION_TYPES.has(row.QuestionType)?row.QuestionType:'single';counts[type]=Number(row.Count);counts.all+=Number(row.Count);}
  res.json(counts);
 }catch(e){res.status(e.statusCode||500).json({message:e.statusCode?e.message:'Không thể tải số lượng câu hỏi.',detail:e.statusCode?undefined:e.message});}
});
app.post('/api/questions',auth,teacherOnly,upload.single('image'),async(req,res)=>{
 try{
  const answers=JSON.parse(req.body.answers||'[]').map(a=>({...a,content:normalizeDatabaseText(a.content||'')}));const correctCount=answers.filter(a=>a.isCorrect).length;const content=normalizeDatabaseText(req.body.content||'');const requestedType=req.body.questionType||'single';const type=['essay','true_false','single','multiple'].includes(requestedType)?requestedType:'single';
  if(!content)return res.status(400).json({message:'Câu hỏi cần có nội dung.'});
  if(type==='essay'){}
  else if(answers.length<2||correctCount<1)return res.status(400).json({message:'Câu hỏi trắc nghiệm cần ít nhất 2 đáp án và ít nhất 1 đáp án đúng.'});
  if(type==='single'&&correctCount!==1)return res.status(400).json({message:'Câu hỏi một đáp án chỉ được có đúng 1 đáp án đúng.'});
  if(type==='multiple'&&correctCount<2)return res.status(400).json({message:'Câu hỏi nhiều đáp án cần ít nhất 2 đáp án đúng.'});
  if(type==='true_false'&&(answers.length!==2||correctCount!==1))return res.status(400).json({message:'Câu đúng/sai cần đúng 2 phương án và 1 đáp án đúng.'});
  const p=await db(),tx=new sql.Transaction(p);await tx.begin();
  try{
   const q=await new sql.Request(tx).input('s',sql.Int,Number(req.body.subjectId)).input('c',sql.NVarChar,content).input('i',sql.NVarChar,req.file?`/uploads/${req.file.filename}`:null).input('u',sql.Int,req.user.id).input('t',sql.NVarChar,type).query('INSERT INTO Questions(SubjectId,Content,ImagePath,CreatedBy,QuestionType) OUTPUT INSERTED.Id VALUES(@s,@c,@i,@u,@t)');
   for(const a of answers) await new sql.Request(tx).input('q',sql.Int,q.recordset[0].Id).input('c',sql.NVarChar,a.content).input('ok',sql.Bit,!!a.isCorrect).query('INSERT INTO Answers(QuestionId,Content,IsCorrect) VALUES(@q,@c,@ok)');
   await tx.commit();res.status(201).json({id:q.recordset[0].Id,message:'Đã tạo câu hỏi.'});
  }catch(e){await tx.rollback();throw e;}
 }catch(e){res.status(400).json({message:'Không thể tạo câu hỏi.',detail:e.message});}
});
app.put('/api/questions/:id',auth,teacherOnly,async(req,res)=>{
 try{const answers=req.body.answers||[];const correctCount=answers.filter(a=>a.isCorrect).length;const requestedType=req.body.questionType||'single';const type=['essay','true_false','single','multiple'].includes(requestedType)?requestedType:'single';if(type!=='essay'&&(answers.length<2||correctCount<1))return res.status(400).json({message:'Cần ít nhất 2 đáp án và ít nhất 1 đáp án đúng.'});
 const p=await db(),tx=new sql.Transaction(p);await tx.begin();try{
 await new sql.Request(tx).input('id',sql.Int,req.params.id).input('s',sql.Int,req.body.subjectId).input('c',sql.NVarChar,req.body.content).input('t',sql.NVarChar,type).query('UPDATE Questions SET SubjectId=@s,Content=@c,QuestionType=@t WHERE Id=@id');
 await new sql.Request(tx).input('id',sql.Int,req.params.id).query('DELETE FROM Answers WHERE QuestionId=@id');
 for(const a of answers)await new sql.Request(tx).input('q',sql.Int,req.params.id).input('c',sql.NVarChar,a.content).input('ok',sql.Bit,!!a.isCorrect).query('INSERT INTO Answers(QuestionId,Content,IsCorrect) VALUES(@q,@c,@ok)');
 await tx.commit();res.json({message:'Đã cập nhật câu hỏi.'});}catch(e){await tx.rollback();throw e;}}
 catch(e){res.status(400).json({message:'Không thể cập nhật câu hỏi.',detail:e.message});}
});
app.delete('/api/questions/:id',auth,teacherOnly,async(req,res)=>{
 try{
  const p=await db();
  await p.request().input('id',sql.Int,req.params.id).query('UPDATE Questions SET IsDeleted=1 WHERE Id=@id');
  res.json({message:'Đã chuyển câu hỏi vào trạng thái xóa.'});
 }catch(e){res.status(409).json({message:'Không thể xóa câu hỏi.',detail:e.message});}
});
app.post('/api/questions/bulk-delete',auth,teacherOnly,async(req,res)=>{
 const ids=Array.isArray(req.body.ids)?[...new Set(req.body.ids.map(Number).filter(Number.isInteger))]:[];
 if(!ids.length)return res.status(400).json({message:'Chưa chọn câu hỏi để xóa.'});
 if(ids.length>500)return res.status(400).json({message:'Chỉ được xóa tối đa 500 câu mỗi lần.'});
 const p=await db(),tx=new sql.Transaction(p);
 try{
  await tx.begin();
  let deleted=0;
  let protectedCount=0;
  for(const id of ids){
   const linked=await new sql.Request(tx).input('id',sql.Int,id).query(`
    SELECT COUNT(*) n FROM (
      SELECT QuestionId FROM ExamQuestions WHERE QuestionId=@id
      UNION ALL
      SELECT QuestionId FROM StudentAnswers WHERE QuestionId=@id
    ) x`);
   if(linked.recordset[0].n>0)protectedCount++;
   const r=await new sql.Request(tx).input('id',sql.Int,id)
    .query('UPDATE Questions SET IsDeleted=1 WHERE Id=@id AND ISNULL(IsDeleted,0)=0');
   deleted+=r.rowsAffected?.[0]||0;
  }
  await tx.commit();
  res.json({deleted,protectedCount,message:`Đã xóa mềm ${deleted} câu hỏi. ${protectedCount} câu đang được đề thi hoặc lịch sử sử dụng đã được giữ dữ liệu lịch sử.`});
 }catch(e){
  try{await tx.rollback();}catch{}
  res.status(409).json({message:'Không thể xóa một số câu hỏi đang được sử dụng.',detail:e.message});
 }
});
app.post('/api/questions/upload',auth,teacherOnly,upload.single('image'),async(req,res)=>{
 if(!req.file)return res.status(400).json({message:'Vui lòng chọn ảnh PNG, JPG hoặc WEBP (tối đa 5MB).'});
 const imagePath=`/uploads/${req.file.filename}`;
 try{
  await storeUploadFile(imagePath,uploadDir,req.file.mimetype);
  await fs.promises.unlink(req.file.path).catch(()=>{});
  res.json({imagePath});
 }catch{
  res.status(500).json({message:'Không thể lưu ảnh vào cơ sở dữ liệu.'});
 }
});
app.post('/api/questions/import/analyze',auth,teacherOnly,(req,res)=>{
 wordUpload.single('file')(req,res,(uploadError)=>{
  if(uploadError)return res.status(400).json({message:uploadError.message||'Không thể tải file Word.'});
  if(!req.file)return res.status(400).json({message:'Vui lòng chọn file .docx.'});
  const script=path.resolve(__dirname,'import_word.py');
  const pythonCommand=process.env.PYTHON_BIN||(process.platform==='win32'?'python':'python3');
  const child=spawn(pythonCommand,[script,req.file.path,uploadDir],{windowsHide:true});
  let stdout='',stderr='',finished=false;
  const timeout=setTimeout(()=>{
   if(finished)return;
   finished=true;
   child.kill();
   fs.unlink(req.file.path,()=>{});
   res.status(504).json({message:'Phân tích file Word quá thời gian. Vui lòng thử file nhỏ hơn.'});
  },120000);
  child.stdout.on('data',chunk=>stdout+=chunk);
  child.stderr.on('data',chunk=>stderr+=chunk);
  child.on('error',()=>{
   if(finished)return;
   finished=true;
   clearTimeout(timeout);
   fs.unlink(req.file.path,()=>{});
   res.status(500).json({message:'Không khởi động được Python để phân tích file.'});
  });
  child.on('close',async code=>{
   if(finished)return;
   finished=true;
   clearTimeout(timeout);
   fs.unlink(req.file.path,()=>{});
   if(code!==0){
    let detail='Không thể phân tích file Word.';
    try{const parsed=JSON.parse(stdout);detail=parsed.error||detail;}catch{}
    if(stderr) detail+=' '+stderr.trim();
    return res.status(400).json({message:detail});
   }
   try{
    const result=JSON.parse(stdout);
    const imagePaths=[...new Set(Object.values(result.images||{}).filter(value=>typeof value==='string'&&value.startsWith('/uploads/')))];
    for(const imagePath of imagePaths){
     const localPath=resolveUploadFilePath(uploadDir,imagePath);
     await storeUploadFile(imagePath,uploadDir);
     await fs.promises.unlink(localPath).catch(()=>{});
    }
    res.json({
     fileName:req.file.originalname,
     fileSize:req.file.size,
     questions:result.questions,
     warnings:result.warnings||[],
     images:result.images||{}
    });
   }catch{
    res.status(500).json({message:'Không thể hoàn tất việc lưu kết quả phân tích file Word.'});
   }
  });
 });
});
app.post('/api/questions/import/save',auth,teacherOnly,async(req,res)=>{
 try{
  const subjectId=Number(req.body.subjectId);
  const questions=Array.isArray(req.body.questions)?req.body.questions:[];
  const allowUnidentified=req.body.allowUnidentified===true;
  const fileName=path.basename(String(req.body.fileName||'').trim()).slice(0,260)||'Không rõ tên file.docx';
  if(!subjectId) return res.status(400).json({message:'Vui lòng chọn môn học.'});
  if(!questions.length||questions.length>500) return res.status(400).json({message:'Số câu hợp lệ cần từ 1 đến 500 câu.'});
  const p=await db(),tx=new sql.Transaction(p);
  await tx.begin();
  let added=0,failed=0,duplicates=0,tagged=0,restored=0,importBatchId=null;
  try{
   const subject=await new sql.Request(tx).input('subject',sql.Int,subjectId).query('SELECT TOP 1 Id FROM Subjects WHERE Id=@subject');
   if(!subject.recordset.length){await tx.rollback();return res.status(400).json({message:'Môn học không tồn tại.'});}
   const ensureImportBatch=async()=>{
    if(importBatchId!==null)return importBatchId;
    const batch=await new sql.Request(tx).input('fileName',sql.NVarChar(260),fileName).input('subject',sql.Int,subjectId).input('user',sql.Int,req.user.id)
     .query('INSERT INTO QuestionImportBatches(FileName,SubjectId,ImportedBy) OUTPUT INSERTED.Id VALUES(@fileName,@subject,@user)');
    importBatchId=batch.recordset[0].Id;
    return importBatchId;
   };
   for(const item of questions){
    const content=normalizeDatabaseText(item.content||'');
    const explanation=normalizeDatabaseText(item.explanation||'')||null;
    let type=['single','multiple','true_false','essay'].includes(item.type)?item.type:'single';
    const answers=Array.isArray(item.answers)?item.answers:[];
    if(!content){failed++;continue;}
    if(type==='essay'){}
    else if(answers.length<2){failed++;continue;}
    const correctIndexes=answers.map((a,i)=>a.isCorrect?i:-1).filter(i=>i>=0);
    if(correctIndexes.length===0&&!allowUnidentified){failed++;continue;}
    if(correctIndexes.length>1) type='multiple';
    if(type==='single'&&correctIndexes.length>1){failed++;continue;}
    if(type==='multiple'&&correctIndexes.length===0){type='single';}
    if(type==='multiple'&&correctIndexes.length<2){failed++;continue;}
    if(type==='true_false'){
     if(answers.length!==2||correctIndexes.length!==1){failed++;continue;}
    }
    if(type!=='essay'){
     const hasEmptyAnswer=answers.some(a=>typeof a.content!=='string'||!a.content.trim());
     if(hasEmptyAnswer){failed++;continue;}
    }
    const duplicate=await new sql.Request(tx).input('subject',sql.Int,subjectId).input('content',sql.NVarChar,content)
     .query('SELECT Id,ImportBatchId,IsDeleted,Explanation FROM Questions WHERE SubjectId=@subject AND Content=@content');
    if(duplicate.recordset.length){
     duplicates++;
     if(explanation){
      for(const row of duplicate.recordset){
       if(!String(row.Explanation||'').trim()){
        await new sql.Request(tx).input('questionId',sql.Int,row.Id).input('explanation',sql.NVarChar,explanation)
         .query('UPDATE Questions SET Explanation=@explanation WHERE Id=@questionId');
       }
      }
     }
     const untagged=duplicate.recordset.filter(row=>row.ImportBatchId==null);
     if(untagged.length){
      const batchId=await ensureImportBatch();
      for(const row of untagged){
       const update=await new sql.Request(tx).input('questionId',sql.Int,row.Id).input('batchId',sql.Int,batchId)
        .query('UPDATE Questions SET ImportBatchId=@batchId WHERE Id=@questionId AND ImportBatchId IS NULL');
       tagged+=update.rowsAffected?.[0]||0;
      }
     }
     for(const row of duplicate.recordset.filter(item=>item.IsDeleted)){
      const update=await new sql.Request(tx).input('questionId',sql.Int,row.Id)
       .query('UPDATE Questions SET IsDeleted=0 WHERE Id=@questionId AND ISNULL(IsDeleted,0)=1');
      restored+=update.rowsAffected?.[0]||0;
     }
     continue;
     }
    await ensureImportBatch();
    const inserted=await new sql.Request(tx).input('subject',sql.Int,subjectId).input('content',sql.NVarChar,content)
      .input('explanation',sql.NVarChar,explanation).input('type',sql.NVarChar,type).input('user',sql.Int,req.user.id).input('batch',sql.Int,importBatchId)
      .query('INSERT INTO Questions(SubjectId,Content,ImagePath,Explanation,CreatedBy,QuestionType,ImportBatchId) OUTPUT INSERTED.Id VALUES(@subject,@content,NULL,@explanation,@user,@type,@batch)');
    if(type!=='essay'){
     for(let i=0;i<answers.length;i++){
      const answer=answers[i];
      const answerContent=normalizeDatabaseText(answer.content||'');
      if(!answerContent){continue;}
      await new sql.Request(tx).input('q',sql.Int,inserted.recordset[0].Id).input('content',sql.NVarChar,answerContent)
       .input('correct',sql.Bit,correctIndexes.includes(i)).query('INSERT INTO Answers(QuestionId,Content,IsCorrect) VALUES(@q,@content,@correct)');
     }
    }
    added++;
   }
   await tx.commit();
   res.json({added,tagged,restored,failed,duplicates,importBatchId,fileName,message:`Đã lưu ${added} câu mới, gắn ${tagged} câu đã có vào file “${fileName}”, khôi phục ${restored} câu đã xóa mềm; ${failed} câu không hợp lệ; ${duplicates} câu trùng đã bỏ qua.`});
  }catch(error){await tx.rollback();throw error;}
 }catch(e){res.status(400).json({message:'Không thể lưu câu hỏi nhập từ Word.',detail:e.message});}
});

// Exams
app.get('/api/exams',auth,teacherOnly,async(req,res)=>{const p=await db(),r=await p.request().input('u',sql.Int,req.user.id).query('SELECT e.*,s.Name SubjectName,(SELECT COUNT(*) FROM ExamQuestions x WHERE x.ExamId=e.Id) QuestionCount,(SELECT COUNT(DISTINCT a.StudentId)+COALESCE(SUM(CASE WHEN a.StudentId IS NULL THEN 1 ELSE 0 END),0) FROM ExamAttempts a WHERE a.ExamId=e.Id) StudentCount FROM Exams e JOIN Subjects s ON s.Id=e.SubjectId WHERE e.CreatedBy=@u AND e.IsDeleted=0 ORDER BY e.Id DESC');res.json(r.recordset);});
app.get('/api/exams/archived',auth,teacherOnly,async(req,res)=>{const p=await db(),r=await p.request().input('u',sql.Int,req.user.id).query('SELECT e.*,s.Name SubjectName,(SELECT COUNT(*) FROM ExamQuestions x WHERE x.ExamId=e.Id) QuestionCount,(SELECT COUNT(DISTINCT a.StudentId)+COALESCE(SUM(CASE WHEN a.StudentId IS NULL THEN 1 ELSE 0 END),0) FROM ExamAttempts a WHERE a.ExamId=e.Id) StudentCount FROM Exams e JOIN Subjects s ON s.Id=e.SubjectId WHERE e.CreatedBy=@u AND e.IsDeleted=1 ORDER BY e.Id DESC');res.json(r.recordset);});
app.post('/api/exams',auth,teacherOnly,async(req,res)=>{
 try{const {title,subjectId,durationMinutes,questionIds,shuffleQuestions=true,shuffleAnswers=true,isPublished=false,examMode='test',revealAnswers=false}=req.body;
 if(!title?.trim()||!Number.isInteger(Number(subjectId))||Number(subjectId)<1||!Number.isInteger(Number(durationMinutes))||durationMinutes<1||!Array.isArray(questionIds)||!questionIds.length||questionIds.length>500)return res.status(400).json({message:'Nhập tên, môn học, thời gian và chọn từ 1 đến 500 câu hỏi.'});
 const selectedQuestionIds=questionIds.map(Number);
 if(selectedQuestionIds.some(id=>!Number.isInteger(id)||id<1)||new Set(selectedQuestionIds).size!==selectedQuestionIds.length)return res.status(400).json({message:'Danh sách câu hỏi không hợp lệ hoặc có câu bị chọn lặp.'});
 if(!['practice','test'].includes(examMode))return res.status(400).json({message:'Chế độ đề không hợp lệ.'});
 const p=await db(),code=Math.random().toString(36).slice(2,8).toUpperCase(),tx=new sql.Transaction(p);await tx.begin();try{
 const available=await new sql.Request(tx).input('s',sql.Int,Number(subjectId)).query('SELECT Id FROM Questions WHERE SubjectId=@s AND ISNULL(IsDeleted,0)=0');
 const availableIds=new Set(available.recordset.map(row=>Number(row.Id)));
 if(selectedQuestionIds.some(id=>!availableIds.has(id)))throw new Error('Tất cả câu hỏi phải thuộc môn đã chọn và chưa bị xóa.');
 const e=await new sql.Request(tx).input('t',sql.NVarChar,title).input('s',sql.Int,subjectId).input('c',sql.VarChar,code).input('d',sql.Int,durationMinutes).input('sq',sql.Bit,shuffleQuestions).input('sa',sql.Bit,shuffleAnswers).input('pub',sql.Bit,isPublished).input('mode',sql.VarChar,examMode).input('reveal',sql.Bit,examMode==='test'?!!revealAnswers:false).input('u',sql.Int,req.user.id).query('INSERT INTO Exams(Title,SubjectId,AccessCode,DurationMinutes,ShuffleQuestions,ShuffleAnswers,IsPublished,ExamMode,RevealAnswers,CreatedBy) OUTPUT INSERTED.* VALUES(@t,@s,@c,@d,@sq,@sa,@pub,@mode,@reveal,@u)');
 const points=distributeExamPoints(selectedQuestionIds.length);
 for(let i=0;i<selectedQuestionIds.length;i++){
  await new sql.Request(tx).input('e',sql.Int,e.recordset[0].Id).input('q',sql.Int,selectedQuestionIds[i]).input('o',sql.Int,i+1).input('p',sql.Decimal(6,2),points[i]).query('INSERT INTO ExamQuestions(ExamId,QuestionId,SortOrder,PointValue) VALUES(@e,@q,@o,@p)');
 }
 await tx.commit();res.status(201).json(e.recordset[0]);}catch(err){await tx.rollback();throw err;}
 }catch(e){res.status(400).json({message:'Không thể tạo đề thi.',detail:e.message});}
});
app.get('/api/exams/:id/detail',auth,teacherOnly,async(req,res)=>{
 try{
  const p=await db();
  const exam=await p.request().input('id',sql.Int,req.params.id).input('u',sql.Int,req.user.id)
   .query('SELECT e.*,s.Name SubjectName FROM Exams e JOIN Subjects s ON s.Id=e.SubjectId WHERE e.Id=@id AND e.CreatedBy=@u AND e.IsDeleted=0');
  if(!exam.recordset[0])return res.status(404).json({message:'Không tìm thấy đề thi.'});
  const details=await p.request().input('id',sql.Int,req.params.id).query(`
    SELECT q.Id,q.SubjectId,q.Content,q.ImagePath,q.Explanation,q.QuestionType,
           x.SortOrder,x.PointValue
    FROM ExamQuestions x
    JOIN Questions q ON q.Id=x.QuestionId
    WHERE x.ExamId=@id ORDER BY x.SortOrder`);
  const questions=[];
  for(const row of details.recordset){
   const answers=await p.request().input('q',sql.Int,row.Id).query('SELECT Id,Content,IsCorrect FROM Answers WHERE QuestionId=@q ORDER BY Id');
   questions.push({...row,answers:answers.recordset});
  }
  res.json({...exam.recordset[0],questions});
 }catch(e){res.status(500).json({message:'Không thể tải dữ liệu chỉnh sửa đề thi.',detail:e.message});}
});
app.put('/api/exams/:id',auth,teacherOnly,async(req,res)=>{
 try{
  const {title,subjectId,durationMinutes,shuffleQuestions=true,shuffleAnswers=true,isPublished=false,examMode='test',revealAnswers=false,questions=[]}=req.body;
  if(!title?.trim()||!subjectId||!Number.isInteger(Number(durationMinutes))||durationMinutes<1)return res.status(400).json({message:'Tên, môn học và thời gian làm bài không hợp lệ.'});
  if(!Array.isArray(questions)||!questions.length||questions.length>500)return res.status(400).json({message:'Đề thi cần ít nhất 1 câu hỏi và tối đa 500 câu.'});
  if(!['practice','test'].includes(examMode))return res.status(400).json({message:'Chế độ đề không hợp lệ.'});
  const p=await db(),tx=new sql.Transaction(p);await tx.begin();
  try{
   const owner=await new sql.Request(tx).input('id',sql.Int,req.params.id).input('u',sql.Int,req.user.id).query('SELECT Id FROM Exams WHERE Id=@id AND CreatedBy=@u AND IsDeleted=0');
   if(!owner.recordset[0])throw new Error('Không tìm thấy đề thi hoặc bạn không có quyền sửa.');
   await new sql.Request(tx).input('id',sql.Int,req.params.id).input('t',sql.NVarChar,title.trim()).input('s',sql.Int,subjectId)
    .input('d',sql.Int,durationMinutes).input('sq',sql.Bit,!!shuffleQuestions).input('sa',sql.Bit,!!shuffleAnswers).input('pub',sql.Bit,!!isPublished)
    .input('mode',sql.VarChar,examMode).input('reveal',sql.Bit,examMode==='test'?!!revealAnswers:false)
    .query('UPDATE Exams SET Title=@t,SubjectId=@s,DurationMinutes=@d,ShuffleQuestions=@sq,ShuffleAnswers=@sa,IsPublished=@pub,ExamMode=@mode,RevealAnswers=@reveal WHERE Id=@id');
   await new sql.Request(tx).input('id',sql.Int,req.params.id).query('DELETE FROM ExamQuestions WHERE ExamId=@id');
   const pointValues=distributeExamPoints(questions.length);
   for(let i=0;i<questions.length;i++){
    const item=questions[i],content=normalizeDatabaseText(item.content||'');
    const answers=Array.isArray(item.answers)?item.answers:[];
    if(!content||answers.length<2)throw new Error(`Câu ${i+1} cần nội dung và ít nhất 2 phương án.`);
    const correctIndexes=answers.map((a,j)=>a.isCorrect?j:-1).filter(j=>j>=0);
    if(!correctIndexes.length)throw new Error(`Câu ${i+1} chưa có đáp án đúng.`);
    if(answers.some(a=>typeof a.content!=='string'||!a.content.trim()))throw new Error(`Câu ${i+1} có phương án chưa nhập nội dung.`);
    let questionId=Number(item.id||0);
    if(questionId){
     await new sql.Request(tx).input('id',sql.Int,questionId).input('s',sql.Int,subjectId).input('c',sql.NVarChar,content)
      .input('img',sql.NVarChar,item.imagePath||null).input('exp',sql.NVarChar,item.explanation||null)
      .query('UPDATE Questions SET SubjectId=@s,Content=@c,ImagePath=@img,Explanation=@exp WHERE Id=@id');
     const existingAnswers=await new sql.Request(tx).input('q',sql.Int,questionId).query('SELECT Id FROM Answers WHERE QuestionId=@q ORDER BY Id');
     for(let j=0;j<answers.length;j++){
      const answer=answers[j],answerContent=normalizeDatabaseText(answer.content||'');
      if(existingAnswers.recordset[j]){
       await new sql.Request(tx).input('id',sql.Int,existingAnswers.recordset[j].Id).input('c',sql.NVarChar,answerContent)
        .input('ok',sql.Bit,!!answer.isCorrect).query('UPDATE Answers SET Content=@c,IsCorrect=@ok WHERE Id=@id');
      }else{
       await new sql.Request(tx).input('q',sql.Int,questionId).input('c',sql.NVarChar,answerContent)
        .input('ok',sql.Bit,!!answer.isCorrect).query('INSERT INTO Answers(QuestionId,Content,IsCorrect) VALUES(@q,@c,@ok)');
      }
     }
    }else{
     const inserted=await new sql.Request(tx).input('s',sql.Int,subjectId).input('c',sql.NVarChar,content).input('img',sql.NVarChar,item.imagePath||null)
      .input('exp',sql.NVarChar,item.explanation||null).input('u',sql.Int,req.user.id).query('INSERT INTO Questions(SubjectId,Content,ImagePath,Explanation,CreatedBy) OUTPUT INSERTED.Id VALUES(@s,@c,@img,@exp,@u)');
     questionId=inserted.recordset[0].Id;
     for(let j=0;j<answers.length;j++){
      await new sql.Request(tx).input('q',sql.Int,questionId).input('c',sql.NVarChar,normalizeDatabaseText(answers[j].content||''))
       .input('ok',sql.Bit,!!answers[j].isCorrect).query('INSERT INTO Answers(QuestionId,Content,IsCorrect) VALUES(@q,@c,@ok)');
     }
    }
    await new sql.Request(tx).input('e',sql.Int,req.params.id).input('q',sql.Int,questionId).input('o',sql.Int,i+1).input('p',sql.Decimal(6,2),pointValues[i])
     .query('INSERT INTO ExamQuestions(ExamId,QuestionId,SortOrder,PointValue) VALUES(@e,@q,@o,@p)');
   }
   await tx.commit();res.json({message:'Đã lưu thay đổi đề thi.'});
  }catch(e){await tx.rollback();throw e;}
 }catch(e){res.status(400).json({message:'Không thể lưu thay đổi đề thi.',detail:e.message});}
});
app.put('/api/exams/:id/publish',auth,teacherOnly,async(req,res)=>{const p=await db();await p.request().input('id',sql.Int,req.params.id).input('u',sql.Int,req.user.id).input('v',sql.Bit,!!req.body.isPublished).query('UPDATE Exams SET IsPublished=@v WHERE Id=@id AND CreatedBy=@u AND IsDeleted=0');res.json({message:'Đã cập nhật trạng thái đề thi.'});});
app.delete('/api/exams/:id',auth,teacherOnly,async(req,res)=>{try{const p=await db(),r=await p.request().input('id',sql.Int,req.params.id).input('u',sql.Int,req.user.id).query('UPDATE Exams SET IsDeleted=1,IsPublished=0 WHERE Id=@id AND CreatedBy=@u AND IsDeleted=0');if(!r.rowsAffected[0])return res.status(404).json({message:'Không tìm thấy đề thi.'});res.json({message:'Đã chuyển đề thi vào mục đã xóa. Lịch sử các lượt thi vẫn được giữ.'});}catch(e){res.status(500).json({message:'Không thể xóa đề thi.',detail:e.message});}});
app.put('/api/exams/:id/restore',auth,teacherOnly,async(req,res)=>{try{const p=await db(),r=await p.request().input('id',sql.Int,req.params.id).input('u',sql.Int,req.user.id).query('UPDATE Exams SET IsDeleted=0 WHERE Id=@id AND CreatedBy=@u AND IsDeleted=1');if(!r.rowsAffected[0])return res.status(404).json({message:'Không tìm thấy đề thi đã xóa.'});res.json({message:'Đã khôi phục đề thi. Hãy công bố lại nếu muốn học sinh tiếp tục tham gia.'});}catch(e){res.status(500).json({message:'Không thể khôi phục đề thi.',detail:e.message});}});
app.get('/api/exams/code/:code',async(req,res)=>{
 const p=await db(),r=await p.request().input('c',sql.VarChar,req.params.code.toUpperCase()).query('SELECT e.Id,e.Title,e.DurationMinutes,e.AccessCode,s.Name SubjectName FROM Exams e JOIN Subjects s ON s.Id=e.SubjectId WHERE e.AccessCode=@c AND e.IsPublished=1 AND e.IsDeleted=0');
 if(!r.recordset[0])return res.status(404).json({message:'Không tìm thấy đề thi hoặc đề chưa được công bố.'});res.json(r.recordset[0]);
});
app.post('/api/attempts/start',optionalAuth,async(req,res)=>{
 try{
 const p=await db(),code=String(req.body.code||'').trim().toUpperCase();
 const r=await p.request().input('c',sql.VarChar,code).query('SELECT * FROM Exams WHERE AccessCode=@c AND IsPublished=1 AND IsDeleted=0');
 const e=r.recordset[0];if(!e)return res.status(404).json({message:'Không tìm thấy đề thi hoặc đề chưa được công bố.'});
 const userId=req.user?.role==='student'?Number(req.user.id):null;
 let attempt=null,guestToken=null,guestTokenHash=null,guestName='';
 if(userId){
  const existing=await p.request().input('e',sql.Int,e.Id).input('u',sql.Int,userId).query("SELECT TOP 1 * FROM ExamAttempts WHERE ExamId=@e AND StudentId=@u AND Status='in_progress' ORDER BY Id DESC");
  attempt=existing.recordset[0]||null;
 }else{
  const submittedToken=String(req.body.guestToken||'').trim();
  if(submittedToken){
   if(submittedToken.length>128)return res.status(400).json({message:'Mã truy cập lượt làm không hợp lệ.'});
   guestToken=submittedToken;guestTokenHash=hashGuestToken(guestToken);
   const existing=await p.request().input('e',sql.Int,e.Id).input('h',sql.VarChar(64),guestTokenHash).query('SELECT TOP 1 * FROM ExamAttempts WHERE ExamId=@e AND GuestTokenHash=@h ORDER BY Id DESC');
   attempt=existing.recordset[0]||null;
   if(!attempt)return res.status(403).json({message:'Không xác thực được lượt làm này. Hãy nhập tên để bắt đầu lượt mới.'});
   guestName=attempt.GuestName||'';
   if(attempt.Status!=='in_progress')return res.status(409).json({message:'Bài thi này đã nộp. Đang mở kết quả.',attemptId:attempt.Id});
  }else{
   guestName=normalizeDatabaseText(req.body.studentName||'').replace(/\s+/g,' ');
   if(!guestName||guestName.length>120)return res.status(400).json({message:'Vui lòng nhập tên (tối đa 120 ký tự).'});
   guestToken=randomBytes(32).toString('base64url');guestTokenHash=hashGuestToken(guestToken);
  }
 }
 if(!attempt){
  const created=await p.request().input('e',sql.Int,e.Id).input('u',sql.Int,userId).input('n',sql.NVarChar(120),userId?null:guestName).input('h',sql.VarChar(64),guestTokenHash)
   .query('INSERT INTO ExamAttempts(ExamId,StudentId,GuestName,GuestTokenHash) OUTPUT INSERTED.* VALUES(@e,@u,@n,@h)');
  attempt=created.recordset[0];
 }
 const snapshotCount=await p.request().input('a',sql.Int,attempt.Id).query('SELECT COUNT(*) n FROM AttemptQuestions WHERE AttemptId=@a');
 let questions=[];
 if(snapshotCount.recordset[0].n){
  const snapshot=await p.request().input('a',sql.Int,attempt.Id).query('SELECT SortOrder,QuestionId,Content,ImagePath,Explanation,QuestionType,PointValue FROM AttemptQuestions WHERE AttemptId=@a ORDER BY SortOrder');
  questions=snapshot.recordset.map(q=>({Id:q.QuestionId,Content:q.Content,ImagePath:q.ImagePath,Explanation:q.Explanation,QuestionType:q.QuestionType,PointValue:q.PointValue}));
  for(const item of questions){
   const answers=await p.request().input('a',sql.Int,attempt.Id).input('o',sql.Int,questions.indexOf(item)+1).query('SELECT AnswerId Id,Content,IsCorrect FROM AttemptAnswers WHERE AttemptId=@a AND AttemptQuestionOrder=@o ORDER BY AnswerId');
   item.answers=answers.recordset.map(a=>({Id:a.Id,Content:a.Content,IsCorrect:!!a.IsCorrect}));
  }
 }else{
  let q=await p.request().input('e',sql.Int,e.Id).query('SELECT q.Id,q.Content,q.ImagePath,q.Explanation,q.QuestionType,x.PointValue FROM ExamQuestions x JOIN Questions q ON q.Id=x.QuestionId WHERE x.ExamId=@e ORDER BY x.SortOrder');
  questions=q.recordset;if(e.ShuffleQuestions)questions.sort(()=>Math.random()-.5);
  for(const item of questions){
   let a=await p.request().input('q',sql.Int,item.Id).query('SELECT Id,Content,IsCorrect FROM Answers WHERE QuestionId=@q');
   item.answers=a.recordset;if(e.ShuffleAnswers)item.answers.sort(()=>Math.random()-.5);
  }
  for(let i=0;i<questions.length;i++){
   const item=questions[i];
   await p.request().input('a',sql.Int,attempt.Id).input('o',sql.Int,i+1).input('q',sql.Int,item.Id)
    .input('c',sql.NVarChar,item.Content).input('img',sql.NVarChar,item.ImagePath||null).input('exp',sql.NVarChar,item.Explanation||null)
    .input('qt',sql.NVarChar,item.QuestionType||'single')
    .input('p',sql.Decimal(6,2),item.PointValue||1)
     .query('INSERT INTO AttemptQuestions(AttemptId,SortOrder,QuestionId,Content,ImagePath,Explanation,QuestionType,PointValue) VALUES(@a,@o,@q,@c,@img,@exp,@qt,@p)');
   for(const answer of item.answers){
     const correctAnswer=await p.request().input('aid',sql.Int,answer.Id).query('SELECT IsCorrect FROM Answers WHERE Id=@aid');
    await p.request().input('a',sql.Int,attempt.Id).input('o',sql.Int,i+1).input('aid',sql.Int,answer.Id)
      .input('c',sql.NVarChar,answer.Content).input('ok',sql.Bit,!!correctAnswer.recordset[0]?.IsCorrect)
     .query('INSERT INTO AttemptAnswers(AttemptId,AttemptQuestionOrder,AnswerId,Content,IsCorrect) VALUES(@a,@o,@aid,@c,@ok)');
   }
  }
 }
 const saved=await p.request().input('a',sql.Int,attempt.Id).query('SELECT QuestionId,AnswerId FROM StudentAnswers WHERE AttemptId=@a');
 const savedSelections=await p.request().input('a',sql.Int,attempt.Id).query('SELECT QuestionId,AnswerId FROM StudentAnswerSelections WHERE AttemptId=@a');
 const deadline=new Date(new Date(attempt.StartedAt).getTime()+e.DurationMinutes*60000);
 if(Date.now()>deadline.getTime()){await submitAttempt(p,attempt.Id,userId,true,guestTokenHash);return res.status(409).json({message:'Thời gian làm bài đã hết.',attemptId:attempt.Id});}
 res.json({attemptId:attempt.Id,studentName:userId?(req.user.fullName||''):guestName,guestToken,exam:{title:e.Title,durationMinutes:e.DurationMinutes,deadline,examMode:e.ExamMode||'test',revealAnswers:!!e.RevealAnswers},questions,savedAnswers:saved.recordset,savedSelections:savedSelections.recordset});
 }catch(e){res.status(500).json({message:'Không thể bắt đầu bài thi.',detail:e.message});}
});
async function saveStudentAnswer(pool,attemptId,questionId,answerId){
 const query=process.env.DATABASE_URL
  ? 'INSERT INTO StudentAnswers(AttemptId,QuestionId,AnswerId) VALUES(@a,@q,@v) ON CONFLICT (AttemptId,QuestionId) DO UPDATE SET AnswerId=EXCLUDED.AnswerId,UpdatedAt=CURRENT_TIMESTAMP'
  : 'MERGE StudentAnswers AS t USING (SELECT @a AttemptId,@q QuestionId) AS s ON t.AttemptId=s.AttemptId AND t.QuestionId=s.QuestionId WHEN MATCHED THEN UPDATE SET AnswerId=@v,UpdatedAt=SYSUTCDATETIME() WHEN NOT MATCHED THEN INSERT(AttemptId,QuestionId,AnswerId) VALUES(@a,@q,@v);';
 await pool.request().input('a',sql.Int,attemptId).input('q',sql.Int,questionId).input('v',sql.Int,answerId).query(query);
}
async function submitAttempt(p,id,userId,expired=false,guestTokenHash=null){
 const a=await p.request().input('id',sql.Int,id).input('u',sql.Int,userId||null).input('h',sql.VarChar(64),guestTokenHash).query("SELECT a.*,e.DurationMinutes FROM ExamAttempts a JOIN Exams e ON e.Id=a.ExamId WHERE a.Id=@id AND (a.StudentId=@u OR a.GuestTokenHash=@h)");
 if(!a.recordset[0])throw new Error('Không tìm thấy bài thi');const attempt=a.recordset[0];if(attempt.Status!=='in_progress')return attempt;
 const due=new Date(attempt.StartedAt).getTime()+attempt.DurationMinutes*60000;if(Date.now()>due)expired=true;
 const snapshotCount=await p.request().input('id',sql.Int,id).query('SELECT COUNT(*) n FROM AttemptQuestions WHERE AttemptId=@id');
 let r;
 if(snapshotCount.recordset[0].n){
  r=await p.request().input('id',sql.Int,id).query(`
    WITH Scored AS (
     SELECT aq.SortOrder,aq.PointValue,sa.AnswerId,
       CASE
         WHEN EXISTS(SELECT 1 FROM StudentAnswerSelections sas WHERE sas.AttemptId=@id AND sas.QuestionId=aq.QuestionId)
          THEN CASE WHEN
            NOT EXISTS(
              SELECT 1 FROM AttemptAnswers aa
              WHERE aa.AttemptId=@id AND aa.AttemptQuestionOrder=aq.SortOrder AND aa.IsCorrect=1
                AND NOT EXISTS(SELECT 1 FROM StudentAnswerSelections sas WHERE sas.AttemptId=@id AND sas.QuestionId=aq.QuestionId AND sas.AnswerId=aa.AnswerId)
            )
            AND NOT EXISTS(
              SELECT 1 FROM StudentAnswerSelections sas
              WHERE sas.AttemptId=@id AND sas.QuestionId=aq.QuestionId
                AND NOT EXISTS(SELECT 1 FROM AttemptAnswers aa WHERE aa.AttemptId=@id AND aa.AttemptQuestionOrder=aq.SortOrder AND aa.AnswerId=sas.AnswerId AND aa.IsCorrect=1)
            )
          THEN 1 ELSE 0 END
         ELSE COALESCE((SELECT CASE WHEN aa.IsCorrect=1 THEN 1 ELSE 0 END
                 FROM AttemptAnswers aa
                 WHERE aa.AttemptId=@id AND aa.AttemptQuestionOrder=aq.SortOrder
                   AND aa.AnswerId=sa.AnswerId),0)
       END CorrectFlag
     FROM AttemptQuestions aq
     LEFT JOIN StudentAnswers sa ON sa.AttemptId=@id AND sa.QuestionId=aq.QuestionId
     WHERE aq.AttemptId=@id
    )
    SELECT COUNT(*) Total,
      SUM(CASE WHEN AnswerId IS NOT NULL AND CorrectFlag=1 THEN 1 ELSE 0 END) Correct,
      SUM(CASE WHEN AnswerId IS NOT NULL AND CorrectFlag=0 THEN 1 ELSE 0 END) Wrong,
      SUM(PointValue) TotalPoints,
      SUM(CASE WHEN AnswerId IS NOT NULL AND CorrectFlag=1 THEN PointValue ELSE 0 END) EarnedPoints
    FROM Scored`);
 }else{
  r=await p.request().input('id',sql.Int,id).query(`SELECT COUNT(*) Total,SUM(CASE WHEN sa.AnswerId IS NOT NULL AND an.IsCorrect=1 THEN 1 ELSE 0 END) Correct,SUM(CASE WHEN sa.AnswerId IS NOT NULL AND an.IsCorrect=0 THEN 1 ELSE 0 END) Wrong,SUM(eq.PointValue) TotalPoints,SUM(CASE WHEN sa.AnswerId IS NOT NULL AND an.IsCorrect=1 THEN eq.PointValue ELSE 0 END) EarnedPoints FROM ExamQuestions eq LEFT JOIN StudentAnswers sa ON sa.QuestionId=eq.QuestionId AND sa.AttemptId=@id LEFT JOIN Answers an ON an.Id=sa.AnswerId WHERE eq.ExamId=${attempt.ExamId}`);
 }
 const x=r.recordset[0],correct=Number(x.Correct||0),wrong=Number(x.Wrong||0),unanswered=Number(x.Total)-correct-wrong,totalPoints=Number(x.TotalPoints||0),earnedPoints=Number(x.EarnedPoints||0),score=totalPoints?Math.round(earnedPoints/totalPoints*10000)/100:0;
 const out=await p.request().input('id',sql.Int,id).input('score',sql.Decimal(6,2),score).input('c',sql.Int,correct).input('w',sql.Int,wrong).input('n',sql.Int,unanswered).input('status',sql.VarChar,expired?'expired':'submitted').query("UPDATE ExamAttempts SET SubmittedAt=SYSUTCDATETIME(),Score=@score,CorrectCount=@c,WrongCount=@w,UnansweredCount=@n,Status=@status OUTPUT INSERTED.* WHERE Id=@id");
 return out.recordset[0];
}
app.put('/api/attempts/:id/answer',optionalAuth,async(req,res)=>{
 try{const p=await db(),userId=req.user?.role==='student'?Number(req.user.id):null,guestTokenHash=guestTokenFromRequest(req),a=await p.request().input('id',sql.Int,req.params.id).input('u',sql.Int,userId).input('h',sql.VarChar(64),guestTokenHash).query("SELECT a.*,e.DurationMinutes,e.ExamMode,e.RevealAnswers FROM ExamAttempts a JOIN Exams e ON e.Id=a.ExamId WHERE a.Id=@id AND (a.StudentId=@u OR a.GuestTokenHash=@h) AND a.Status='in_progress'");
 if(!a.recordset[0])return res.status(404).json({message:'Bài thi không tồn tại hoặc đã nộp.'});const at=a.recordset[0];if(Date.now()>new Date(at.StartedAt).getTime()+at.DurationMinutes*60000){await submitAttempt(p,at.Id,userId,true,guestTokenHash);return res.status(409).json({message:'Đã hết giờ, bài thi được tự động nộp.',attemptId:at.Id});}
 const existingAnswer=await p.request().input('a',sql.Int,at.Id).input('q',sql.Int,req.body.questionId).query('SELECT TOP 1 AnswerId FROM StudentAnswers WHERE AttemptId=@a AND QuestionId=@q');
 const existingSelection=await p.request().input('a',sql.Int,at.Id).input('q',sql.Int,req.body.questionId).query('SELECT TOP 1 AnswerId FROM StudentAnswerSelections WHERE AttemptId=@a AND QuestionId=@q');
 if(existingAnswer.recordset[0]?.AnswerId!=null||existingSelection.recordset[0]?.AnswerId!=null)return res.status(409).json({message:'Câu này đã được trả lời và không thể thay đổi.'});
 const question=await p.request().input('q',sql.Int,req.body.questionId).query('SELECT Id,QuestionType,Explanation FROM Questions WHERE Id=@q');
 const type=question.recordset[0]?.QuestionType||'single';
 const answerIds=Array.isArray(req.body.answerIds)?[...new Set(req.body.answerIds.map(Number).filter(Number.isInteger))]:[Number(req.body.answerId||0)].filter(Boolean);
 if(!answerIds.length)return res.status(400).json({message:'Vui lòng chọn ít nhất một đáp án.'});
 if(type==='single'&&answerIds.length!==1)return res.status(400).json({message:'Câu hỏi một đáp án chỉ được chọn 1 phương án.'});
 if(type==='essay')return res.status(400).json({message:'Câu tự luận cần lưu nội dung câu trả lời, chức năng chưa hỗ trợ tại API này.'});
 for(const answerId of answerIds){
  const valid=await p.request().input('q',sql.Int,req.body.questionId).input('e',sql.Int,at.ExamId).input('ans',sql.Int,answerId).query('SELECT COUNT(*) n FROM ExamQuestions eq LEFT JOIN Answers a ON a.Id=@ans AND a.QuestionId=eq.QuestionId WHERE eq.ExamId=@e AND eq.QuestionId=@q AND a.Id IS NOT NULL');
  if(!valid.recordset[0].n)return res.status(400).json({message:'Câu hỏi hoặc đáp án không hợp lệ.'});
 }
 if(type==='multiple'){
  for(const answerId of answerIds)await p.request().input('a',sql.Int,at.Id).input('q',sql.Int,req.body.questionId).input('v',sql.Int,answerId).query('INSERT INTO StudentAnswerSelections(AttemptId,QuestionId,AnswerId) VALUES(@a,@q,@v)');
  await saveStudentAnswer(p,at.Id,req.body.questionId,answerIds[0]);
 }else{
  await saveStudentAnswer(p,at.Id,req.body.questionId,answerIds[0]);
 }
 const correct=await p.request().input('q',sql.Int,req.body.questionId).query('SELECT Id,Content FROM Answers WHERE QuestionId=@q AND IsCorrect=1');
 let isCorrect=false;
 if(type==='multiple'){
  const correctIds=correct.recordset.map(x=>Number(x.Id)).sort((x,y)=>x-y);
  const selectedIds=[...answerIds].sort((x,y)=>x-y);
  isCorrect=correctIds.length===selectedIds.length&&correctIds.every((id,i)=>id===selectedIds[i]);
 }else isCorrect=correct.recordset.some(x=>Number(x.Id)===answerIds[0]);
 res.json({saved:true,feedback:{isCorrect,explanation:question.recordset[0]?.Explanation||'',correctAnswers:correct.recordset}});
 }catch(e){res.status(500).json({message:'Không lưu được câu trả lời.',detail:e.message});}
});
app.post('/api/attempts/:id/submit',optionalAuth,async(req,res)=>{try{const p=await db(),userId=req.user?.role==='student'?Number(req.user.id):null,guestTokenHash=guestTokenFromRequest(req),a=await submitAttempt(p,Number(req.params.id),userId,false,guestTokenHash);res.json({score:a.Score,correct:a.CorrectCount,wrong:a.WrongCount,unanswered:a.UnansweredCount,status:a.Status});}catch(e){res.status(400).json({message:'Không thể nộp bài.',detail:e.message});}});
app.get('/api/attempts/history',auth,studentOnly,async(req,res)=>{
 try{
  const p=await db();
  const r=await p.request().input('u',sql.Int,req.user.id).query(`
   SELECT a.Id,a.StartedAt,a.SubmittedAt,a.Score,a.CorrectCount,a.WrongCount,a.UnansweredCount,a.Status,
          e.Title,s.Name SubjectName
   FROM ExamAttempts a JOIN Exams e ON e.Id=a.ExamId JOIN Subjects s ON s.Id=e.SubjectId
   WHERE a.StudentId=@u ORDER BY a.StartedAt DESC`);
  res.json(r.recordset);
 }catch(e){res.status(500).json({message:'Không thể tải lịch sử làm bài.',detail:e.message});}
});
app.get('/api/attempts/:id/review',optionalAuth,async(req,res)=>{
 try{
  const p=await db();
  const attempt=await p.request().input('id',sql.Int,req.params.id).input('u',sql.Int,req.user?.id||null).input('role',sql.VarChar(20),req.user?.role||null).input('h',sql.VarChar(64),guestTokenFromRequest(req)).query(`
   SELECT a.Id,a.ExamId,a.StudentId,a.GuestName,COALESCE(u.FullName,a.GuestName) StudentName,a.StartedAt,a.SubmittedAt,a.Score,a.CorrectCount,a.WrongCount,a.UnansweredCount,a.Status,e.Title,s.Name SubjectName
   FROM ExamAttempts a JOIN Exams e ON e.Id=a.ExamId JOIN Subjects s ON s.Id=e.SubjectId LEFT JOIN Users u ON u.Id=a.StudentId
   WHERE a.Id=@id AND (a.StudentId=@u OR (@role='teacher' AND e.CreatedBy=@u) OR a.GuestTokenHash=@h)`);
  if(!attempt.recordset[0])return res.status(404).json({message:'Không tìm thấy bài làm.'});
  const a=attempt.recordset[0];
  if(a.Status==='in_progress')return res.status(409).json({message:'Chỉ xem lại được bài làm sau khi đã nộp.'});
  const snapshotCount=await p.request().input('id',sql.Int,req.params.id).query('SELECT COUNT(*) n FROM AttemptQuestions WHERE AttemptId=@id');
  if(!snapshotCount.recordset[0].n)return res.status(409).json({message:'Lượt làm này được tạo trước khi hệ thống lưu bản chụp câu hỏi. Không thể dựng lại chính xác bài làm cũ sau khi đề thi đã thay đổi.'});
  const qs=await p.request().input('id',sql.Int,req.params.id).query('SELECT * FROM AttemptQuestions WHERE AttemptId=@id ORDER BY SortOrder');
  const questions=[];
  for(const q of qs.recordset){
   const ans=await p.request().input('id',sql.Int,req.params.id).input('o',sql.Int,q.SortOrder).query('SELECT AnswerId Id,Content,IsCorrect FROM AttemptAnswers WHERE AttemptId=@id AND AttemptQuestionOrder=@o ORDER BY AnswerId');
   questions.push({...q,answers:ans.recordset.map(x=>({...x,IsCorrect:!!x.IsCorrect}))});
  }
  const selected=await p.request().input('id',sql.Int,req.params.id).query('SELECT QuestionId,AnswerId FROM StudentAnswers WHERE AttemptId=@id');
  const selections=await p.request().input('id',sql.Int,req.params.id).query('SELECT QuestionId,AnswerId FROM StudentAnswerSelections WHERE AttemptId=@id');
  const details=buildReviewDetails(questions,selected.recordset,selections.recordset);
  res.json({attempt:a,questions:details});
 }catch(e){res.status(500).json({message:'Không thể xem lại bài làm.',detail:e.message});}
});
app.get('/api/exams/:id/attempts',auth,teacherOnly,async(req,res)=>{
 try{
  const p=await db();
  const r=await p.request().input('exam',sql.Int,req.params.id).input('u',sql.Int,req.user.id).query(`
   SELECT a.Id,a.StudentId,a.GuestName,COALESCE(u.FullName,a.GuestName) StudentName,u.Email,a.StartedAt,a.SubmittedAt,a.Score,a.CorrectCount,a.WrongCount,a.UnansweredCount,a.Status
   FROM ExamAttempts a JOIN Exams e ON e.Id=a.ExamId LEFT JOIN Users u ON u.Id=a.StudentId
   WHERE a.ExamId=@exam AND e.CreatedBy=@u ORDER BY a.StartedAt DESC`);
  res.json(r.recordset);
 }catch(e){res.status(500).json({message:'Không thể tải danh sách bài làm.',detail:e.detail?.message||e.message});}
});
app.get('/api/attempts/:id/result',optionalAuth,async(req,res)=>{
 try{
  const p=await db();
  const r=await p.request().input('id',sql.Int,req.params.id).input('u',sql.Int,req.user?.id||null).input('role',sql.VarChar(20),req.user?.role||null).input('h',sql.VarChar(64),guestTokenFromRequest(req)).query(`
   SELECT a.Id,a.Score,a.CorrectCount,a.WrongCount,a.UnansweredCount,a.Status,a.StartedAt,a.SubmittedAt,e.Title
   FROM ExamAttempts a JOIN Exams e ON e.Id=a.ExamId
   WHERE a.Id=@id AND (a.StudentId=@u OR (@role='teacher' AND e.CreatedBy=@u) OR a.GuestTokenHash=@h)`);
  if(!r.recordset[0])return res.status(404).json({message:'Không tìm thấy kết quả.'});
  res.json(r.recordset[0]);
 }catch(e){res.status(500).json({message:'Không thể tải kết quả.',detail:e.message});}
});

app.use((err,_req,res,_next)=>{console.error(err);res.status(500).json({message:'Lỗi máy chủ.'});});
const port=process.env.PORT||5000;
const host=process.env.HOST||'0.0.0.0';
app.listen(port,host,()=>{
 console.log(`QuizMaster API running on http://0.0.0.0:${port}`);
 console.log(`LAN access: use the computer LAN IP, for example http://<LAN-IP>:${port}`);
});
