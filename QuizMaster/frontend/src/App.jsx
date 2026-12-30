import React,{useEffect,useRef,useState}from'react';import{Routes,Route,Link,useNavigate,useParams}from'react-router-dom';import{BookOpen,ClipboardList,GraduationCap,LogOut,Plus,Trash2,Upload,Clock,CheckCircle}from'lucide-react';import api,{API_ORIGIN} from './api';import{readReviewCache,writeReviewCache}from'./reviewCache';
const msg=e=>e.response?.data?.message||e.message||'Có lỗi xảy ra';
const normalizeText=value=>typeof value==='string'?value.replace(/^\uFEFF/,'').replace(/\u0000/g,'').replace(/\uFFFD/g,'').normalize('NFC').replace(/[ \t]+\n/g,'\n').trim():value;
const distributeQuestionPoints=count=>{if(!count)return[];const totalCents=10000,base=Math.floor(totalCents/count),remainder=totalCents%count;return Array.from({length:count},(_,index)=>(base+(index<remainder?1:0))/100);};
function App(){const[user,setUser]=useState(JSON.parse(localStorage.getItem('qm_user')||'null'));const nav=useNavigate();function logout(){localStorage.clear();setUser(null);nav('/login');}return <div className="app"><header><Link to="/" className="brand">✦ QuizMaster</Link><div>{user?<><span className="muted">{user.fullName} · {user.role==='teacher'?'Giáo viên':'Học sinh'}</span><button className="ghost" onClick={logout}><LogOut size={16}/> Đăng xuất</button></>:<Link to="/login">Đăng nhập</Link>}</div></header><Routes><Route path="/login" element={<Auth setUser={setUser}/>}/><Route path="/" element={user?<Home user={user}/>:<Landing/>}/><Route path="/questions" element={<Guard user={user} role="teacher"><Questions/></Guard>}/><Route path="/questions/import" element={<Guard user={user} role="teacher"><WordImport/></Guard>}/><Route path="/exams" element={<Guard user={user} role="teacher"><Exams/></Guard>}/><Route path="/exams/:id/edit" element={<Guard user={user} role="teacher"><ExamEditor/></Guard>}/><Route path="/exams/:id/history" element={<Guard user={user} role="teacher"><TeacherAttemptHistory/></Guard>}/><Route path="/take" element={<Guard user={user} role="student"><Take/></Guard>}/><Route path="/exam/:code" element={<Take/>}/><Route path="/history" element={<Guard user={user} role="student"><AttemptHistory/></Guard>}/><Route path="/attempts/:id/review" element={<AttemptReview/>}/><Route path="/result/:id" element={<Result/>}/></Routes><footer>QuizMaster · Nền tảng thi trắc nghiệm trực tuyến</footer></div>}
function Guard({user,role,children}){return !user?<Auth/>:role&&user.role!==role?<div className="panel">Bạn không có quyền truy cập chức năng này.</div>:children}
function Landing(){return <main className="hero"><div className="pill">NỀN TẢNG THI TRỰC TUYẾN</div><h1>Kiến thức vững vàng.<br/><span>Bứt phá điểm số.</span></h1><p>Quản lý ngân hàng câu hỏi, tạo đề thi và tổ chức thi trực tuyến trên một nền tảng.</p><Link className="primary btn" to="/login">Bắt đầu sử dụng</Link></main>}
function Auth({setUser}){const[mode,S]=useState('login'),[form,F]=useState({fullName:'',email:'',password:'',role:'student',teacherCode:''}),[error,E]=useState('');const nav=useNavigate();async function submit(e){e.preventDefault();E('');try{const {data}=await api.post(`/auth/${mode}`,form);if(mode==='register'){S('login');E('Tạo tài khoản thành công. Hãy đăng nhập.');}else{localStorage.setItem('qm_token',data.token);localStorage.setItem('qm_user',JSON.stringify(data.user));setUser?.(data.user);nav('/');}}catch(x){E(msg(x));}}return <main className="auth panel"><h2>{mode==='login'?'Đăng nhập QuizMaster':'Tạo tài khoản'}</h2>{error&&<p className="notice">{error}</p>}<form onSubmit={submit}>{mode==='register'&&<input placeholder="Họ và tên" required value={form.fullName} onChange={e=>F({...form,fullName:e.target.value})}/>}<input type="email" placeholder="Email" required value={form.email} onChange={e=>F({...form,email:e.target.value})}/><input type="password" minLength="8" placeholder="Mật khẩu (ít nhất 8 ký tự)" required value={form.password} onChange={e=>F({...form,password:e.target.value})}/>{mode==='register'&&<select value={form.role} onChange={e=>F({...form,role:e.target.value})}><option value="student">Học sinh</option><option value="teacher">Giáo viên</option></select>}{mode==='register'&&form.role==='teacher'&&<input placeholder="Mã đăng ký giáo viên" value={form.teacherCode} onChange={e=>F({...form,teacherCode:e.target.value})}/>}<button className="primary">{mode==='login'?'Đăng nhập':'Đăng ký'}</button></form><button className="linkbtn" onClick={()=>{S(mode==='login'?'register':'login');E('');}}>{mode==='login'?'Chưa có tài khoản? Đăng ký':'Đã có tài khoản? Đăng nhập'}</button></main>}
function Home({user}){return <main><div className="welcome"><div><div className="pill">KHÔNG GIAN HỌC TẬP</div><h1>Xin chào, {user.fullName}!</h1><p>Chọn chức năng để bắt đầu.</p></div><GraduationCap size={70}/></div><div className="tiles">{user.role==='teacher'?<><Tile to="/questions" icon={<BookOpen/>} title="Ngân hàng câu hỏi" desc="Quản lý môn học, câu hỏi, đáp án và hình ảnh."/><Tile to="/exams" icon={<ClipboardList/>} title="Quản lý đề thi" desc="Tạo đề, chọn câu hỏi, tạo mã và công bố đề."/></>:<><Tile to="/take" icon={<GraduationCap/>} title="Tham gia thi" desc="Nhập mã đề, làm bài và xem kết quả sau khi nộp."/><Tile to="/history" icon={<ClipboardList/>} title="Lịch sử làm bài" desc="Xem lại các bài đã làm, đáp án đúng và lời giải."/></>}</div></main>}
function Tile({to,icon,title,desc}){return <Link className="tile" to={to}><div className="tileicon">{icon}</div><h3>{title}</h3><p>{desc}</p><span className="arrow">Mở chức năng →</span></Link>}
function Questions(){
 const[subjects,S]=useState([]),[qs,Q]=useState([]),[importBatches,IB]=useState([]),[subjectName,N]=useState(''),[subjectId,SI]=useState(''),[content,C]=useState(''),[answers,A]=useState(['','','','']),[correctAnswers,CA]=useState([0]),[questionType,QT]=useState('single'),[image,I]=useState(null),[error,E]=useState(''),[selected,SEL]=useState([]),[filterType,FT]=useState('all'),[filterSubject,FS]=useState('all'),[filterBatch,FB]=useState('all'),[searchText,ST]=useState(''),[randomCount,RC]=useState(''),[randomPreview,setRandomPreview]=useState([]),[deleteConfirm,setDeleteConfirm]=useState(false),[typeCounts,TC]=useState({all:0,essay:0,single:0,true_false:0,multiple:0});
 const loadVersion=useRef(0);
 async function load(){const version=++loadVersion.current;try{const params={questionType:filterType,subjectId:filterSubject,importBatchId:filterBatch,search:searchText};const[s,q,c,b]=await Promise.all([api.get('/subjects'),api.get('/questions',{params}),api.get('/questions/counts',{params:{subjectId:filterSubject,importBatchId:filterBatch,search:searchText}}),api.get('/question-imports')]);if(version!==loadVersion.current)return;S(s.data);Q(q.data);TC(c.data);IB(b.data);if(!subjectId&&s.data[0])SI(String(s.data[0].Id));}catch(e){if(version===loadVersion.current)E(msg(e));}}
 useEffect(()=>{const timer=setTimeout(()=>load(),180);return()=>clearTimeout(timer);},[filterType,filterSubject,filterBatch,searchText]);
 async function addSubject(){if(!subjectName.trim())return;try{await api.post('/subjects',{name:subjectName});N('');load();}catch(e){E(msg(e));}}
 async function addQuestion(e){e.preventDefault();E('');
  try{
   const fd=new FormData();fd.append('subjectId',subjectId);fd.append('content',normalizeText(content));fd.append('questionType',questionType);
   if(questionType==='essay')fd.append('answers','[]');
   else if(questionType==='true_false')fd.append('answers',JSON.stringify([{content:'Đúng',isCorrect:correctAnswers.includes(0)},{content:'Sai',isCorrect:correctAnswers.includes(1)}]));
   else fd.append('answers',JSON.stringify(answers.map((text,i)=>({content:normalizeText(text),isCorrect:questionType==='multiple'?correctAnswers.includes(i):correctAnswers[0]===i}))));
   if(image)fd.append('image',image);
   await api.post('/questions',fd);C('');A(['','','','']);CA([0]);QT('single');I(null);load();
  }catch(e){E(msg(e));}
 }
 async function del(id){if(confirm('Xóa câu hỏi này?'))try{await api.delete(`/questions/${id}`);load();}catch(e){E(msg(e));}}
 function toggleSelected(id){SEL(v=>v.includes(id)?v.filter(x=>x!==id):[...v,id]);}
 function toggleCorrect(i){CA(v=>questionType==='multiple'?(v.includes(i)?v.filter(x=>x!==i):[...v,i]):[i]);}
 const filtered=qs;
 const allSelected=filtered.length>0&&filtered.every(q=>selected.includes(q.Id));
 function selectRandom(){
  const count=Math.max(0,Math.min(Number(randomCount||0),filtered.length));
  if(count<=0){setRandomPreview([]);return;}
  const shuffled=[...filtered].sort(()=>Math.random()-0.5);
  const picked=shuffled.slice(0,count);
  setRandomPreview(picked);SEL(picked.map(q=>q.Id));
 }
 async function confirmDelete(){
  if(!selected.length)return;
  try{await api.post('/questions/bulk-delete',{ids:selected});setDeleteConfirm(false);setRandomPreview([]);SEL([]);await load();}catch(e){E(msg(e));}
 }
 return <main>
  <PageTitle title="Ngân hàng câu hỏi" subtitle="Tạo, lọc và quản lý nội dung câu hỏi theo từng môn học."/>
  <div className="grid2">
   <section className="panel"><h3><BookOpen size={18}/> Môn học</h3><div className="inline"><input value={subjectName} onChange={e=>N(e.target.value)} placeholder="Tên môn học"/><button className="primary" onClick={addSubject}><Plus size={16}/></button></div><div className="chips">{subjects.map(s=><span className="chip" key={s.Id}>{s.Name}</span>)}</div></section>
   <section className="panel"><h3><Plus size={18}/> Thêm câu hỏi</h3>{error&&<p className="notice">{error}</p>}
    <form onSubmit={addQuestion}>
     <select required value={subjectId} onChange={e=>SI(e.target.value)}><option value="">Chọn môn học</option>{subjects.map(s=><option value={s.Id} key={s.Id}>{s.Name}</option>)}</select>
     <select value={questionType} onChange={e=>{QT(e.target.value);CA([0]);}}><option value="single">Trắc nghiệm một đáp án</option><option value="multiple">Trắc nghiệm nhiều đáp án</option><option value="true_false">Câu đúng/sai</option><option value="essay">Câu tự luận</option></select>
     <textarea required rows="3" placeholder="Nhập nội dung câu hỏi..." value={content} onChange={e=>C(e.target.value)}/>
     {questionType==='essay'?<p className="muted">Câu tự luận không có phương án lựa chọn.</p>:questionType==='true_false'?<div className="answeredit"><label><input type={questionType==='multiple'?'checkbox':'radio'} checked={correctAnswers.includes(0)} onChange={()=>toggleCorrect(0)}/> Đúng</label><label><input type={questionType==='multiple'?'checkbox':'radio'} checked={correctAnswers.includes(1)} onChange={()=>toggleCorrect(1)}/> Sai</label></div>:answers.map((a,i)=><div className="answeredit" key={i}><input required placeholder={`Đáp án ${String.fromCharCode(65+i)}`} value={a} onChange={e=>A(answers.map((v,j)=>j===i?e.target.value:v))}/><label><input type={questionType==='multiple'?'checkbox':'radio'} checked={correctAnswers.includes(i)} onChange={()=>toggleCorrect(i)}/> Đúng</label></div>)}
     <label className="file"><Upload size={16}/> Chọn ảnh minh họa<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>I(e.target.files[0])}/></label>
     <button className="primary">Lưu câu hỏi</button>
    </form>
   </section>
  </div>
  <section className="panel">
   <div className="question-filter-tabs">
    {[['all','Tất cả'],['essay','Tự luận'],['single','Một đáp án'],['true_false','Đúng/sai'],['multiple','Nhiều đáp án']].map(([value,label])=><button type="button" key={value} className={filterType===value?'filter-tab active':'filter-tab'} onClick={()=>{FT(value);SEL([]);setRandomPreview([]);}}>{label} ({typeCounts[value]||0})</button>)}
   </div>
   <div className="question-filter-row"><input placeholder="Tìm theo nội dung câu hỏi..." value={searchText} onChange={e=>{ST(e.target.value);SEL([]);setRandomPreview([]);}}/><select value={filterSubject} onChange={e=>{FS(e.target.value);SEL([]);setRandomPreview([]);}}><option value="all">Tất cả môn học</option>{subjects.map(s=><option key={s.Id} value={s.Id}>{s.Name}</option>)}</select><select value={filterBatch} onChange={e=>{FB(e.target.value);SEL([]);setRandomPreview([]);}}><option value="all">Tất cả file Word</option>{importBatches.map(b=><option key={b.Id} value={b.Id}>{b.FileName} · {new Date(b.ImportedAt).toLocaleString('vi-VN')}</option>)}<option value="none">Câu hỏi không gắn file Word</option></select><div className="random-delete"><input type="number" min="1" max={filtered.length||1} value={randomCount} onChange={e=>RC(e.target.value)} placeholder="Số câu ngẫu nhiên"/><button className="ghost" onClick={selectRandom} disabled={!filtered.length}>Chọn ngẫu nhiên</button></div></div>
   {randomPreview.length>0&&<div className="random-preview"><b>Sẽ xóa {randomPreview.length} câu hỏi được chọn ngẫu nhiên</b><ul>{randomPreview.map(q=><li key={q.Id}>{normalizeText(q.Content)}</li>)}</ul></div>}
   <div className="question-list-toolbar"><h3>Danh sách câu hỏi ({filtered.length})</h3><div><label><input type="checkbox" checked={allSelected} onChange={e=>SEL(e.target.checked?filtered.map(q=>q.Id):[])} disabled={!filtered.length}/> Chọn tất cả</label><button className="danger ghost" disabled={!selected.length} onClick={()=>setDeleteConfirm(true)}><Trash2 size={15}/> Xóa câu hỏi đã chọn ({selected.length})</button></div></div>
    {filtered.map(q=><div className="questionrow" key={q.Id}><label className="question-select"><input type="checkbox" checked={selected.includes(q.Id)} onChange={()=>toggleSelected(q.Id)}/></label><div><b>{normalizeText(q.Content)}</b><small>{q.SubjectName} · {q.QuestionType==='essay'?'Tự luận':q.QuestionType==='true_false'?'Đúng/sai':q.QuestionType==='multiple'?'Nhiều đáp án':'Một đáp án'} · {q.answers?.length||0} đáp án · {q.ImportFileName?`File Word: ${q.ImportFileName}`:'Chưa gắn file Word'}</small>{q.ImagePath&&<img className="qimage" src={`${API_ORIGIN}${q.ImagePath}`}/>}<div className="muted">{q.answers?.map(a=><span className={a.IsCorrect?'correct':''} key={a.Id}>{normalizeText(a.Content)} · </span>)}</div>{q.Explanation&&<div className="question-explanation"><b>Giải thích:</b> {normalizeText(q.Explanation)}</div>}</div><button className="danger ghost" onClick={()=>del(q.Id)}><Trash2 size={16}/></button></div>)}
  </section>
  {deleteConfirm&&<div className="submit-modal-backdrop" role="dialog" aria-modal="true"><div className="submit-modal"><h2>Xác nhận xóa</h2><p>Bạn có chắc chắn muốn xóa {selected.length} câu hỏi đã chọn không?</p>{randomPreview.length>0&&<div className="random-preview"><b>Danh sách câu hỏi sẽ xóa</b><ul>{randomPreview.map(q=><li key={q.Id}>{normalizeText(q.Content)}</li>)}</ul></div>}<div className="submit-modal-actions"><button className="ghost" onClick={()=>setDeleteConfirm(false)}>Hủy</button><button className="danger ghost" onClick={confirmDelete}>Xác nhận xóa</button></div></div></div>}
 </main>;
}
function WordImport(){
 const[subjects,S]=useState([]),[subjectId,SI]=useState(''),[file,F]=useState(null),[analyzedFileName,AFN]=useState(''),[questions,Q]=useState([]),[busy,B]=useState(false),[error,E]=useState(''),[selected,SEL]=useState([]),[statusFilter,SF]=useState('all'),[typeFilter,TF]=useState('all'),[searchText,ST]=useState(''),[randomCount,RC]=useState(''),[allow,AL]=useState(false);
 useEffect(()=>{api.get('/subjects').then(r=>{S(r.data);if(r.data[0])SI(String(r.data[0].Id));}).catch(e=>E(msg(e)));},[]);
 function updateQuestion(index,patch){Q(v=>v.map((q,i)=>i===index?{...q,...patch}:q));}
 function toggleAnswer(qIndex,aIndex){Q(v=>v.map((q,i)=>i===qIndex?{...q,answers:q.answers.map((a,j)=>({...a,isCorrect:j===aIndex?!a.isCorrect:q.type==='multiple'?a.isCorrect:false}))}:q));}
 function changeType(qIndex,type){Q(v=>v.map((q,i)=>i===qIndex?{...q,type,answers:type==='essay'?[]:q.answers.length?q.answers:[{label:'A',content:'',isCorrect:false},{label:'B',content:'',isCorrect:false}]}:q));}
 function addAnswer(qIndex){Q(v=>v.map((q,i)=>i===qIndex?{...q,answers:[...q.answers,{label:String.fromCharCode(65+q.answers.length),content:'',isCorrect:false}]}:q));}
 async function analyze(){
  if(!file)return E('Vui lòng chọn file .docx.');
  if(!/\.docx$/i.test(file.name))return E('Chỉ chấp nhận file .docx.');
  B(true);E('');
  try{const fd=new FormData();fd.append('file',file);const{data}=await api.post('/questions/import/analyze',fd,{headers:{'Content-Type':'multipart/form-data'}});Q(data.questions||[]);AFN(data.fileName||file.name);SEL([]);SF('all');TF('all');ST('');RC('');}catch(e){E(msg(e));}finally{B(false);}
 }
 const filtered=questions.filter(q=>(typeFilter==='all'||(q.type||'single')===typeFilter)&&(!searchText.trim()||normalizeText(q.content||'').toLowerCase().includes(normalizeText(searchText.trim()).toLowerCase()))&&(statusFilter==='all'||(statusFilter==='identified'&&q.status==='identified')||(statusFilter==='unknown'&&q.status==='unidentified')||(statusFilter==='review'&&q.status==='needs_review')));
 async function save(scope='all'){
  if(!subjectId)return E('Vui lòng chọn môn học.');
  const toSave=scope==='selected'?questions.filter((_,i)=>selected.includes(i)):scope==='filtered'?filtered:questions;
  if(!toSave.length)return E('Chưa có câu hỏi để lưu theo lựa chọn hiện tại.');
  const invalid=toSave.filter(q=>!q.content?.trim()||(q.type!=='essay'&&(q.answers?.length<2||!q.answers.some(a=>a.isCorrect))));
  if(invalid.length&&!allow)return E(`Có ${invalid.length} câu chưa hợp lệ hoặc chưa chọn đáp án. Hãy chỉnh sửa hoặc xác nhận lưu câu chưa xác định.`);
  B(true);E('');
  try{const normalized=toSave.map(q=>({...q,content:normalizeText(q.content),explanation:normalizeText(q.explanation||''),answers:(q.answers||[]).map(a=>({...a,content:normalizeText(a.content)})),warning:normalizeText(q.warning||'')}));const{data}=await api.post('/questions/import/save',{subjectId,fileName:analyzedFileName||file?.name,questions:normalized,allowUnidentified:allow});alert(data.message);window.location.href='/questions';}catch(e){E(msg(e));}finally{B(false);}
 }
 const identified=questions.filter(q=>q.status==='identified').length,unknown=questions.filter(q=>q.status==='unidentified').length,review=questions.filter(q=>q.status==='needs_review').length;
 const types={single:questions.filter(q=>(q.type||'single')==='single').length,multiple:questions.filter(q=>q.type==='multiple').length,true_false:questions.filter(q=>q.type==='true_false').length,essay:questions.filter(q=>q.type==='essay').length};
 const visibleIndexes=filtered.map(q=>questions.indexOf(q)),allVisibleSelected=visibleIndexes.length>0&&visibleIndexes.every(i=>selected.includes(i));
 function selectRandom(){const count=Math.max(0,Math.min(Math.floor(Number(randomCount||0)),visibleIndexes.length));if(!count){SEL([]);return;}const shuffled=[...visibleIndexes];for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}SEL(shuffled.slice(0,count));}
 function removeSelected(){const removed=new Set(selected);Q(v=>v.filter((_,i)=>!removed.has(i)));SEL([]);}
 function deleteQuestion(index){Q(v=>v.filter((_,i)=>i!==index));SEL(v=>v.filter(i=>i!==index).map(i=>i>index?i-1:i));}
 return <main>
  <PageTitle title="Nhập câu hỏi từ Word" subtitle="Tải .docx, lọc và kiểm tra câu hỏi trước khi lưu vào ngân hàng."/>
  <div className="import-layout">
   <section className="panel import-step">
    <div className="step-head"><b>1</b><h3>Tải file Word</h3></div>
    <select value={subjectId} onChange={e=>SI(e.target.value)}><option value="">Chọn môn học</option>{subjects.map(s=><option value={s.Id} key={s.Id}>{s.Name}</option>)}</select>
    <label className="dropzone" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();F(e.dataTransfer.files[0]);}}><Upload size={28}/><b>Kéo thả file Word vào đây</b><span>hoặc nhấn để chọn file .docx</span><input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={e=>F(e.target.files[0])}/></label>
    {file&&<div className="fileinfo"><b>{file.name}</b><small>{(file.size/1024/1024).toFixed(2)} MB</small><button className="ghost" onClick={()=>F(null)}>Chọn lại</button></div>}
    <button className="primary full" disabled={busy||!file} onClick={analyze}>{busy?'Đang phân tích...':'Phân tích câu hỏi'}</button>
    {error&&<p className="notice">{error}</p>}
   </section>
   <section className="import-preview">
    <div className="step-head"><b>2</b><h3>Xem trước và chỉnh sửa</h3></div>
    {questions.length>0&&<>
     <div className="import-stats"><div><b>{questions.length}</b><small>Tổng câu</small></div><div><b>{types.single+types.true_false}</b><small>Trắc nghiệm</small></div><div><b>{types.multiple}</b><small>Đa đáp án</small></div><div><b>{types.essay}</b><small>Tự luận</small></div><div><b>{identified}</b><small>Đã nhận diện</small></div><div><b>{unknown+review}</b><small>Cần kiểm tra</small></div></div>
     <div className="question-filter-tabs">{[['all','Tất cả',questions.length],['essay','Tự luận',types.essay],['single','Một đáp án',types.single],['true_false','Đúng/sai',types.true_false],['multiple','Nhiều đáp án',types.multiple]].map(([value,label,count])=><button type="button" key={value} className={typeFilter===value?'filter-tab active':'filter-tab'} onClick={()=>{TF(value);SEL([]);}}>{label} ({count})</button>)}</div>
     <div className="question-filter-row"><input placeholder="Tìm theo nội dung câu hỏi..." value={searchText} onChange={e=>{ST(e.target.value);SEL([]);}}/><select value={statusFilter} onChange={e=>{SF(e.target.value);SEL([]);}}><option value="all">Mọi trạng thái</option><option value="identified">Đã nhận diện</option><option value="unknown">Chưa xác định</option><option value="review">Cần kiểm tra</option></select><div className="random-delete"><input type="number" min="1" max={filtered.length||1} value={randomCount} onChange={e=>RC(e.target.value)} placeholder="Số câu ngẫu nhiên"/><button className="ghost" onClick={selectRandom} disabled={!filtered.length}>Chọn ngẫu nhiên</button></div></div>
     <div className="preview-tools"><label><input type="checkbox" checked={allVisibleSelected} onChange={e=>SEL(e.target.checked?visibleIndexes:[])}/> Chọn tất cả đang lọc ({filtered.length})</label><span className="muted">Đã chọn {selected.length} câu</span><button className="danger ghost" disabled={!selected.length} onClick={removeSelected}><Trash2 size={15}/> Xóa đã chọn</button></div>
     <div className="question-cards">{filtered.map(q=>{const realIndex=questions.indexOf(q);return <article className={q.status==='needs_review'||q.status==='unidentified'?'question-card warning-card':'question-card'} key={realIndex}>
      <div className="card-top"><label><input type="checkbox" checked={selected.includes(realIndex)} onChange={e=>SEL(v=>e.target.checked?[...v,realIndex]:v.filter(i=>i!==realIndex))}/><b>Câu {q.number||realIndex+1}</b></label><button className="danger ghost" onClick={()=>deleteQuestion(realIndex)}><Trash2 size={15}/></button></div>
      <textarea rows="2" value={q.content||''} onChange={e=>updateQuestion(realIndex,{content:e.target.value,status:q.status==='needs_review'?'needs_review':q.status})}/>
      <div className="card-options"><select value={q.type||'single'} onChange={e=>changeType(realIndex,e.target.value)}><option value="single">Một đáp án</option><option value="multiple">Nhiều đáp án</option><option value="true_false">Đúng/Sai</option><option value="essay">Tự luận</option></select>{q.status==='unidentified'&&<span className="status unknown">Chưa xác định đáp án</span>}{q.status==='needs_review'&&<span className="status review">Cần kiểm tra</span>}{q.status==='identified'&&<span className="status on">Đã nhận diện đáp án</span>}</div>
      {q.answers?.map((a,ai)=><div className="import-answer" key={ai}><input type="checkbox" checked={!!a.isCorrect} onChange={()=>toggleAnswer(realIndex,ai)} disabled={q.type==='essay'}/><input value={a.content||''} onChange={e=>Q(v=>v.map((x,xi)=>xi===realIndex?{...x,answers:x.answers.map((y,yi)=>yi===ai?{...y,content:e.target.value}:y)}:x))}/><button className="ghost" onClick={()=>Q(v=>v.map((x,xi)=>xi===realIndex?{...x,answers:x.answers.filter((_,yi)=>yi!==ai)}:x))}><Trash2 size={14}/></button></div>)}
      {q.type!=='essay'&&<button className="ghost" onClick={()=>addAnswer(realIndex)}><Plus size={14}/> Thêm phương án</button>}<textarea rows="3" placeholder="Giải thích đáp án (không bắt buộc)" value={q.explanation||''} onChange={e=>updateQuestion(realIndex,{explanation:e.target.value})}/>{q.warning&&<p className="warning-text">{q.warning}</p>}
     </article>})}</div>
     {!filtered.length&&<div className="empty-preview">Không có câu hỏi khớp bộ lọc.</div>}
     <label className="confirm-save"><input type="checkbox" checked={allow} onChange={e=>AL(e.target.checked)}/> Cho phép lưu câu chưa xác định đáp án</label>
     <div className="import-save-actions"><button className="primary" disabled={busy||!filtered.length} onClick={()=>save('filtered')}>Lưu {filtered.length} câu đang lọc</button><button className="ghost" disabled={busy||!selected.length} onClick={()=>save('selected')}>Lưu {selected.length} câu đã chọn</button><button className="ghost" disabled={busy||!questions.length} onClick={()=>save('all')}>Lưu tất cả {questions.length} câu</button></div>
    </>}
    {!questions.length&&!busy&&<div className="empty-preview">Chọn file Word và nhấn “Phân tích câu hỏi”.</div>}
   </section>
  </div>
 </main>;
}function PageTitle({title,subtitle}){return <div className="pagetitle"><div><h1>{title}</h1><p>{subtitle}</p></div><div className="title-actions">{title==='Ngân hàng câu hỏi'&&<Link className="primary btn" to="/questions/import"><Upload size={16}/> Nhập từ Word</Link>}<Link to="/" className="back">← Trang chủ</Link></div></div>}
function ExamsLegacy(){}
function TakeLegacy(){}
function Result(){
 const{id}=useParams(),[result,setResult]=useState(null),[error,setError]=useState('');
 useEffect(()=>{let active=true;api.get(`/attempts/${id}/result`).then(({data})=>{if(active)setResult(data);}).catch(e=>{if(active)setError(msg(e));});return()=>{active=false;};},[id]);
 const durationSeconds=result?.StartedAt&&result?.SubmittedAt?Math.max(0,Math.floor((new Date(result.SubmittedAt)-new Date(result.StartedAt))/1000)):null;
 const durationLabel=durationSeconds==null?'—':`${Math.floor(durationSeconds/60).toString().padStart(2,'0')}:${(durationSeconds%60).toString().padStart(2,'0')}`;
 return <main className="result panel"><CheckCircle size={54}/><h1>Kết quả bài thi</h1>{error&&<p className="notice">{error}</p>}{result?<><h2>{result.Title}</h2><div className="score">{Number(result.Score||0).toFixed(2)}<small>/ 100 điểm</small></div><div className="stats result-stats"><div><b>{result.CorrectCount||0}</b><small>Đúng</small></div><div><b>{result.WrongCount||0}</b><small>Sai</small></div><div><b>{result.UnansweredCount||0}</b><small>Bỏ trống</small></div><div><b>{durationLabel}</b><small>Thời gian</small></div></div><div className="result-actions"><Link to={`/attempts/${id}/review`} className="primary">Xem bài làm</Link><Link to="/" className="ghost">Về trang chủ</Link></div></>:!error?<p className="muted">Đang tải kết quả...</p>:<Link to="/" className="ghost">Về trang chủ</Link>}</main>;
}

function Exams(){
 const[subjects,S]=useState([]),[qs,Q]=useState([]),[exams,E]=useState([]),[archived,EA]=useState([]),[error,ER]=useState('');
 const[form,F]=useState({title:'',subjectId:'',durationMinutes:30,questionIds:[],shuffleQuestions:true,shuffleAnswers:true,isPublished:false,examMode:'test',revealAnswers:false});
 async function load(){try{const[a,b,c,d]=await Promise.all([api.get('/subjects'),api.get('/questions'),api.get('/exams'),api.get('/exams/archived')]);S(a.data);Q(b.data);E(c.data);EA(d.data);if(!form.subjectId&&a.data[0])F(v=>({...v,subjectId:String(a.data[0].Id)}));}catch(e){ER(msg(e));}}
 useEffect(()=>{load();},[]);
 const subjectQuestions=qs.filter(q=>!form.subjectId||String(q.SubjectId)===String(form.subjectId));
 const subjectQuestionIds=subjectQuestions.map(q=>Number(q.Id));
 const allSubjectSelected=subjectQuestionIds.length>0&&subjectQuestionIds.every(id=>form.questionIds.includes(id));
 const automaticPoints=distributeQuestionPoints(form.questionIds.length);
 function toggle(id){F(v=>({...v,questionIds:v.questionIds.includes(id)?v.questionIds.filter(x=>x!==id):[...v.questionIds,id]}));}
 function toggleAllSubjectQuestions(){F(v=>{const ids=subjectQuestions.map(q=>Number(q.Id)),all=ids.length>0&&ids.every(id=>v.questionIds.includes(id));return{...v,questionIds:all?v.questionIds.filter(id=>!ids.includes(id)):[...new Set([...v.questionIds,...ids])]};});}
 async function create(e){e.preventDefault();ER('');try{const{data}=await api.post('/exams',form);alert(`Tạo đề thành công. Mã đề: ${data.AccessCode}`);F(v=>({...v,title:'',questionIds:[]}));load();}catch(e){ER(msg(e));}}
 async function publish(x){try{await api.put(`/exams/${x.Id}/publish`,{isPublished:!x.IsPublished});load();}catch(e){ER(msg(e));}}
 async function del(x){if(confirm(`Đưa “${x.Title}” vào mục Đề đã xóa? Học sinh sẽ không thể mở đề này nữa. ${x.StudentCount?'Các lượt thi và bài làm cũ vẫn được giữ.':''}`))try{await api.delete(`/exams/${x.Id}`);load();}catch(e){ER(msg(e));}}
 async function restore(x){try{await api.put(`/exams/${x.Id}/restore`);load();}catch(e){ER(msg(e));}}
 async function share(x){const url=`${window.location.origin}/exam/${encodeURIComponent(x.AccessCode)}`;try{await navigator.clipboard.writeText(url);alert('Đã sao chép link bài thi. Gửi link này cho học sinh.');}catch{window.prompt('Sao chép link bài thi cho học sinh:',url);}}
 return <main>
  <PageTitle title="Quản lý đề thi" subtitle="Tạo, cấu hình và chỉnh sửa đề thi."/>
  <div className="grid2">
   <section className="panel"><h3><Plus size={18}/> Tạo đề thi</h3>{error&&<p className="notice">{error}</p>}
    <form onSubmit={create}>
     <input required placeholder="Tên đề thi" value={form.title} onChange={e=>F({...form,title:e.target.value})}/>
     <select required value={form.subjectId} onChange={e=>F({...form,subjectId:e.target.value,questionIds:[]})}><option value="">Chọn môn học</option>{subjects.map(s=><option key={s.Id} value={s.Id}>{s.Name}</option>)}</select>
     <label>Thời gian (phút)</label><input type="number" min="1" max="300" value={form.durationMinutes} onChange={e=>F({...form,durationMinutes:Number(e.target.value)})}/>
     <label>Chế độ làm bài</label><select value={form.examMode} onChange={e=>F({...form,examMode:e.target.value})}><option value="test">Thi chính thức</option><option value="practice">Luyện tập</option></select>
     {form.examMode==='test'&&<label className="checks"><input type="checkbox" checked={form.revealAnswers} onChange={e=>F({...form,revealAnswers:e.target.checked})}/> Công bố đáp án sau khi nộp bài</label>}
     <div className="checks"><label><input type="checkbox" checked={form.shuffleQuestions} onChange={e=>F({...form,shuffleQuestions:e.target.checked})}/> Trộn câu hỏi</label><label><input type="checkbox" checked={form.shuffleAnswers} onChange={e=>F({...form,shuffleAnswers:e.target.checked})}/> Trộn đáp án</label><label><input type="checkbox" checked={form.isPublished} onChange={e=>F({...form,isPublished:e.target.checked})}/> Công bố ngay</label></div>
     <div className="question-selection-toolbar"><h4>Chọn câu hỏi ({form.questionIds.length})</h4><button type="button" className="ghost" onClick={toggleAllSubjectQuestions} disabled={!subjectQuestionIds.length}>{allSubjectSelected?'Bỏ chọn tất cả':'Chọn tất cả câu trong môn này'} ({subjectQuestionIds.length})</button></div>
     <p className="question-score-note">Tổng điểm đề thi luôn là 100. Hệ thống tự chia đều {form.questionIds.length?`${form.questionIds.length} câu đã chọn`:'các câu được chọn'}.</p>
     <div className="picklist">{subjectQuestions.map((q,questionIndex)=>{const selectedIndex=form.questionIds.indexOf(Number(q.Id));return <div className="question-pick-item" key={q.Id}><label><input type="checkbox" checked={selectedIndex>=0} onChange={()=>toggle(Number(q.Id))}/><span className="question-order">Câu {questionIndex+1}.</span>{q.Content}</label>{selectedIndex>=0&&<span>{automaticPoints[selectedIndex].toFixed(2)} điểm</span>}</div>})}{!subjectQuestions.length&&<p className="muted">Môn học này chưa có câu hỏi.</p>}</div>
     <button className="primary" disabled={!form.questionIds.length}>Tạo đề thi</button>
    </form>
   </section>
   <section className="panel"><h3>Đề thi đã tạo ({exams.length})</h3>{exams.map(x=><div className="examrow" key={x.Id}><div><b>{x.Title}</b><small>{x.SubjectName} · {x.QuestionCount} câu · {x.DurationMinutes} phút · {x.ExamMode==='practice'?'Luyện tập':'Thi chính thức'}</small><div className="code">Mã đề: {x.AccessCode}</div><span className={x.IsPublished?'status on':'status'}>{x.IsPublished?'Đã công bố':'Chưa công bố'}</span></div><div className="actions"><Link className="ghost" to={`/exams/${x.Id}/edit`}>Sửa</Link><Link className="ghost" to={`/exams/${x.Id}/history`}>Học sinh ({x.StudentCount||0})</Link><button className="ghost" onClick={()=>share(x)} disabled={!x.IsPublished} title={!x.IsPublished?'Hãy công bố đề trước khi chia sẻ':''}>Chia sẻ link</button><button className="ghost" onClick={()=>publish(x)}>{x.IsPublished?'Ẩn đề':'Công bố'}</button><button className="danger ghost" title="Đưa vào mục đã xóa" aria-label={`Đưa ${x.Title} vào mục đã xóa`} onClick={()=>del(x)}><Trash2 size={15}/></button></div></div>)}{!exams.length&&<p className="muted">Chưa có đề thi.</p>}</section>
  </div>
  {archived.length>0&&<section className="panel archived-exams"><h3>Đề đã xóa ({archived.length})</h3><p className="muted">Các lượt thi cũ vẫn được lưu và xem lại. Khôi phục đề nếu cần dùng lại.</p>{archived.map(x=><div className="examrow" key={x.Id}><div><b>{x.Title}</b><small>{x.SubjectName} · {x.QuestionCount} câu · {x.StudentCount||0} lượt thi</small></div><div className="actions"><Link className="ghost" to={`/exams/${x.Id}/history`}>Xem lượt thi</Link><button className="ghost" onClick={()=>restore(x)}>Khôi phục đề</button></div></div>)}</section>}
 </main>;
}

function SubmitConfirmDialog({count,onContinue,onConfirm}){
 return <div className="submit-modal-backdrop" role="dialog" aria-modal="true"><div className="submit-modal"><h2>Xác nhận nộp bài</h2><p>Bạn còn {count} câu chưa trả lời. Bạn có chắc chắn muốn nộp bài không?</p><div className="submit-modal-actions"><button className="ghost" onClick={onContinue}>Tiếp tục làm bài</button><button className="primary" onClick={onConfirm}>Xác nhận nộp</button></div></div></div>;
}
function Take(){
 const{code:sharedCode}=useParams(),[account]=useState(()=>{try{return JSON.parse(localStorage.getItem('qm_user')||'null');}catch{return null;}}),[guestRecord,setGuestRecord]=useState(()=>{if(!sharedCode)return null;try{return JSON.parse(localStorage.getItem(`qm_guest_link_${sharedCode.toUpperCase()}`)||'null');}catch{return null;}}),[guestName,GN]=useState(''),[examInfo,EI]=useState(null),[code,C]=useState(sharedCode?.toUpperCase()||''),[session,S]=useState(null),[attempt,A]=useState(null),[index,I]=useState(0),[selected,SEL]=useState({}),[multipleSelected,MS]=useState({}),[locked,LK]=useState({}),[feedback,F]=useState({}),[correctCount,CC]=useState(0),[wrongCount,WC]=useState(0),[error,E]=useState(''),[seconds,SS]=useState(0),[submitPrompt,setSubmitPrompt]=useState(false),nav=useNavigate();
 const loggedStudent=account?.role==='student',publicLink=Boolean(sharedCode);
 useEffect(()=>{if(!sharedCode)return;const normalized=sharedCode.toUpperCase();C(normalized);api.get(`/exams/code/${encodeURIComponent(normalized)}`).then(({data})=>EI(data)).catch(e=>E(msg(e)));try{setGuestRecord(JSON.parse(localStorage.getItem(`qm_guest_link_${normalized}`)||'null'));}catch{setGuestRecord(null);}},[sharedCode]);
 async function start(e){e.preventDefault();E('');try{
  const payload={code};
  if(!loggedStudent){if(guestRecord?.token)payload.guestToken=guestRecord.token;else payload.studentName=account?.fullName||guestName.trim();}
  const{data}=await api.post('/attempts/start',payload);
  if(data.guestToken){const record={token:data.guestToken,name:data.studentName||account?.fullName||guestName.trim(),attemptId:data.attemptId};setGuestRecord(record);localStorage.setItem(`qm_guest_link_${code.toUpperCase()}`,JSON.stringify(record));localStorage.setItem(`qm_guest_attempt_${data.attemptId}`,data.guestToken);}
  S(data);A(data.attemptId);
  const initial=Object.fromEntries(data.savedAnswers.map(x=>[x.QuestionId,x.AnswerId]));
  const initialSelectionIds={};
  for(const x of data.savedSelections||[])initialSelectionIds[x.QuestionId]=[...(initialSelectionIds[x.QuestionId]||[]),x.AnswerId];
  MS(initialSelectionIds);
  const initialSelections=Object.fromEntries((data.savedSelections||[]).map(x=>[x.QuestionId,x.AnswerId]));
  SEL(initial);
  const restoredLocked={},restoredFeedback={};
  let restoredCorrect=0,restoredWrong=0;
  for(const q of data.questions){
   const aid=initial[q.Id];
   if(aid){
    restoredLocked[q.Id]=true;
    const chosen=q.answers.find(a=>a.Id===aid);
    const correctAnswers=q.answers.filter(a=>a.IsCorrect);
    if(chosen){
     const isCorrect=!!chosen?.IsCorrect;
     restoredFeedback[q.Id]={isCorrect,explanation:q.Explanation||'',correctAnswers};
     if(isCorrect)restoredCorrect++;else restoredWrong++;
    }
   }
  }
  LK(restoredLocked);F(restoredFeedback);CC(restoredCorrect);WC(restoredWrong);
  const left=Math.max(0,Math.floor((new Date(data.exam.deadline)-Date.now())/1000));SS(left);
 }catch(e){if(e.response?.data?.attemptId){nav(`/result/${e.response.data.attemptId}`);return;}E(msg(e));}}
 useEffect(()=>{if(!attempt||seconds<=0)return;const timer=setInterval(()=>SS(v=>v-1),1000);return()=>clearInterval(timer);},[attempt,seconds>0]);
 useEffect(()=>{if(attempt&&seconds===0)submit(true);},[seconds]);
 async function choose(answer){
  if(!session)return;
  const q=session.questions[index];
  if(locked[q.Id])return;
   if(q.QuestionType==='multiple'){
    MS(v=>({...v,[q.Id]:v[q.Id]?.includes(answer.Id)?v[q.Id].filter(id=>id!==answer.Id):[...(v[q.Id]||[]),answer.Id]}));
    return;
   }
  SEL(v=>({...v,[q.Id]:answer.Id}));
  LK(v=>({...v,[q.Id]:true}));
  try{
   const{data}=await api.put(`/attempts/${attempt}/answer`,{questionId:q.Id,answerId:answer.Id});
   if(data.feedback){
    F(v=>({...v,[q.Id]:data.feedback}));
    if(data.feedback.isCorrect)CC(v=>v+1);else WC(v=>v+1);
   }
  }catch(e){
   SEL(v=>{const next={...v};delete next[q.Id];return next;});
   LK(v=>{const next={...v};delete next[q.Id];return next;});
   E(msg(e));
  }
 }
  async function submitMultiple(){
   if(!session)return;
   const q=session.questions[index];
   const ids=multipleSelected[q.Id]||[];
   if(!ids.length)return E('Vui lòng chọn ít nhất một đáp án.');
   SEL(v=>({...v,[q.Id]:ids[0]}));LK(v=>({...v,[q.Id]:true}));
   try{
    const{data}=await api.put(`/attempts/${attempt}/answer`,{questionId:q.Id,answerIds:ids});
    if(data.feedback){
     F(v=>({...v,[q.Id]:data.feedback}));
     if(data.feedback.isCorrect)CC(v=>v+1);else WC(v=>v+1);
    }
   }catch(e){
    LK(v=>{const next={...v};delete next[q.Id];return next;});E(msg(e));
   }
  }
 async function confirmSubmit(auto=false){
  if(!attempt)return;
  setSubmitPrompt(false);
  try{
   const attemptId=attempt,{data}=await api.post(`/attempts/${attemptId}/submit`);
   nav(`/result/${attemptId}`,{state:data});
   let user=null;try{user=JSON.parse(localStorage.getItem('qm_user')||'null');}catch{}
   if(user?.id!=null)api.get(`/attempts/${attemptId}/review`).then(({data:review})=>writeReviewCache(user.id,attemptId,review)).catch(()=>{});
  }catch(e){E(msg(e));}
 }
 async function submit(auto=false){
  if(!attempt)return;
  if(auto){await confirmSubmit(true);return;}
  const unanswered=session?session.questions.filter(q=>selected[q.Id]==null).length:0;
  if(unanswered>0)setSubmitPrompt(true);else await confirmSubmit(false);
 }
 if(!session)return <main className="auth panel"><PageTitle title="Tham gia thi" subtitle={publicLink?'Link tham gia bài thi của giáo viên.':'Nhập mã đề do giáo viên cung cấp.'}/>{examInfo&&<p className="public-exam-info"><b>{examInfo.Title}</b><br/>{examInfo.SubjectName} · {examInfo.DurationMinutes} phút</p>}<form onSubmit={start}>{publicLink?<input value={code} readOnly aria-label="Mã đề"/>:<input value={code} onChange={e=>C(e.target.value.toUpperCase())} placeholder="Nhập mã đề" required/>}{loggedStudent?<p className="muted">Bạn sẽ vào thi bằng tài khoản <b>{account.fullName}</b>.</p>:guestRecord?.token?<p className="muted">Đang tiếp tục với tên <b>{guestRecord.name}</b>. Nếu bài đã nộp, kết quả sẽ được mở.</p>:account?.fullName?<p className="muted">Bạn sẽ vào thi với tên tài khoản <b>{account.fullName}</b>.</p>:publicLink&&<input value={guestName} onChange={e=>GN(e.target.value)} placeholder="Nhập họ tên để vào thi" maxLength="120" required/>}<button className="primary">{loggedStudent?'Vào phòng thi':guestRecord?.token?'Tiếp tục bài thi / xem kết quả':'Vào phòng thi'}</button></form>{guestRecord?.token&&!loggedStudent&&<button className="ghost" onClick={()=>{if(guestRecord.attemptId)localStorage.removeItem(`qm_guest_attempt_${guestRecord.attemptId}`);localStorage.removeItem(`qm_guest_link_${code.toUpperCase()}`);setGuestRecord(null);GN('');}}>Bắt đầu bằng tên khác</button>}{error&&<p className="notice">{error}</p>}</main>;
 if(index>=session.questions.length)return <main className="result panel"><CheckCircle size={54}/><h1>Hoàn thành luyện tập</h1><div className="stats"><div><b>{correctCount}</b><small>Câu đúng</small></div><div><b>{wrongCount}</b><small>Câu sai</small></div><div><b>{session.questions.length}</b><small>Tổng câu</small></div></div><button className="primary" onClick={()=>submit(false)}>Nộp kết quả</button><button className="ghost" onClick={()=>I(0)}>Làm lại từ đầu</button></main>;
 const q=session.questions[index],practice=session.exam.examMode==='practice',fb=feedback[q.Id];
 const unansweredCount=session.questions.filter(x=>selected[x.Id]==null).length;
 return <main><div className="testtop"><div><div className="pill">{practice?'CHẾ ĐỘ LUYỆN TẬP':'CHẾ ĐỘ THI CHÍNH THỨC'}</div><h1>{session.exam.title}</h1></div><div className="timer"><Clock/>{Math.floor(seconds/60).toString().padStart(2,'0')}:{(seconds%60).toString().padStart(2,'0')}</div></div>{error&&<p className="notice">{error}</p>}<div className="testlayout"><section className="panel"><div className="muted">Câu {index+1}/{session.questions.length}</div><h2>{q.Content}</h2>{q.ImagePath&&<img className="qimage large" src={`${API_ORIGIN}${q.ImagePath}`}/>}<div className="progressline"><span style={{width:`${((index+(locked[q.Id]?1:0))/session.questions.length)*100}%`}}/></div><div className="optionlist">{q.answers.map((a,i)=>{
  const chosen=q.QuestionType==='multiple'?(multipleSelected[q.Id]||[]).includes(a.Id):selected[q.Id]===a.Id;
  const correctPractice=fb&&fb.correctAnswers.some(x=>x.Id===a.Id);
  const wrongChoice=fb&&chosen&&!fb.isCorrect;
  return <label className={`option ${chosen?'selected':''} ${wrongChoice?'option-wrong':''} ${correctPractice?'option-correct':''}`} key={a.Id}><input type={q.QuestionType==='multiple'?'checkbox':'radio'} name={`q${q.Id}`} checked={chosen} disabled={locked[q.Id]} onChange={()=>choose(a)}/><b>{String.fromCharCode(65+i)}.</b>{a.Content}</label>;
 })}</div>{fb&&<div className={fb.isCorrect?'practice-feedback correct-feedback':'practice-feedback wrong-feedback'}><b>{fb.isCorrect?'Chính xác!':'Bạn đã chọn sai!'}</b>{!fb.isCorrect&&fb.correctAnswers?.length>0&&<p>Đáp án đúng là: {fb.correctAnswers.map(correct=>{const pos=q.answers.findIndex(a=>a.Id===correct.Id);return pos>=0?`${String.fromCharCode(65+pos)}. ${correct.Content}`:'';}).filter(Boolean).join('; ')}</p>}{fb.explanation&&<p>{fb.explanation}</p>}</div>}<div className="testnav"><button className="ghost" disabled={index===0} onClick={()=>I(index-1)}>← Câu trước</button>{q.QuestionType==='multiple'&&!locked[q.Id]?<button className="primary" disabled={!(multipleSelected[q.Id]||[]).length} onClick={submitMultiple}>Xác nhận đáp án</button>:practice&&locked[q.Id]?<button className="primary" onClick={()=>I(index+1)}>{index===session.questions.length-1?'Hoàn thành':'Câu tiếp theo →'}</button>:<button className="primary" disabled={index===session.questions.length-1&&!locked[q.Id]} onClick={()=>I(index+1)}>Câu tiếp theo →</button>}</div></section><aside className="panel"><h3>Tiến độ</h3><p>{`${Object.keys(selected).filter(qId=>session.questions.some(x=>String(x.Id)===String(qId))).length}/${session.questions.length} câu đã trả lời`}</p>{practice&&<div className="stats compact"><div><b>{correctCount}</b><small>Đúng</small></div><div><b>{wrongCount}</b><small>Sai</small></div></div>}<div className="numbergrid">{session.questions.map((x,i)=><button key={x.Id} className={i===index?'num active':selected[x.Id]?'num done':'num'} onClick={()=>I(i)}>{i+1}</button>)}</div><button className="primary full" onClick={()=>submit(false)}>Nộp bài</button></aside></div>{submitPrompt&&<SubmitConfirmDialog count={unansweredCount} onContinue={()=>setSubmitPrompt(false)} onConfirm={()=>confirmSubmit(false)}/>}</main>;
}

function ExamEditor(){
 const{id}=useParams(),nav=useNavigate(),[subjects,S]=useState([]),[exam,E]=useState(null),[error,ER]=useState('');
 useEffect(()=>{Promise.all([api.get('/subjects'),api.get(`/exams/${id}/detail`)]).then(([s,e])=>{S(s.data);E(e.data);}).catch(e=>ER(msg(e)));},[id]);
 function updateQuestion(index,patch){E(v=>({...v,questions:v.questions.map((q,i)=>i===index?{...q,...patch}:q)}));}
 function updateAnswer(qIndex,aIndex,patch){E(v=>({...v,questions:v.questions.map((q,i)=>i===qIndex?{...q,answers:q.answers.map((a,j)=>j===aIndex?{...a,...patch}:a)}:q)}));}
 function move(index,direction){E(v=>{const next=[...v.questions],target=index+direction;if(target<0||target>=next.length)return v;[next[index],next[target]]=[next[target],next[index]];return {...v,questions:next};});}
 async function uploadImage(qIndex,file){if(!file)return;const fd=new FormData();fd.append('image',file);try{const{data}=await api.post('/questions/upload',fd);updateQuestion(qIndex,{imagePath:data.imagePath});}catch(e){ER(msg(e));}}
 async function save(){ER('');try{await api.put(`/exams/${id}`,{title:normalizeText(exam.Title),subjectId:exam.SubjectId,durationMinutes:Number(exam.DurationMinutes),shuffleQuestions:!!exam.ShuffleQuestions,shuffleAnswers:!!exam.ShuffleAnswers,isPublished:!!exam.IsPublished,examMode:exam.ExamMode||'test',revealAnswers:!!exam.RevealAnswers,questions:exam.questions.map(q=>({id:q.Id,content:normalizeText(q.Content),imagePath:q.ImagePath,explanation:normalizeText(q.Explanation||''),answers:q.answers.map(a=>({content:normalizeText(a.Content),isCorrect:!!a.IsCorrect}))}))});alert('Đã lưu thay đổi đề thi.');nav('/exams');}catch(e){ER(msg(e));}}
 if(!exam)return <main className="panel">{error||'Đang tải...'}</main>;
 return <main><PageTitle title={`Sửa đề thi: ${exam.Title}`} subtitle="Cập nhật nội dung, đáp án và thứ tự câu hỏi. Điểm từng câu tự chia từ thang 100."/><div className="exam-editor">
  {error&&<p className="notice">{error}</p>}<section className="panel"><div className="edit-grid"><input value={exam.Title||''} onChange={e=>E({...exam,Title:e.target.value})}/><select value={exam.SubjectId||''} onChange={e=>E({...exam,SubjectId:Number(e.target.value)})}>{subjects.map(s=><option key={s.Id} value={s.Id}>{s.Name}</option>)}</select><label>Thời gian<input type="number" min="1" max="300" value={exam.DurationMinutes||30} onChange={e=>E({...exam,DurationMinutes:Number(e.target.value)})}/></label><label>Chế độ<select value={exam.ExamMode||'test'} onChange={e=>E({...exam,ExamMode:e.target.value})}><option value="test">Thi chính thức</option><option value="practice">Luyện tập</option></select></label>{(exam.ExamMode||'test')==='test'&&<label><input type="checkbox" checked={!!exam.RevealAnswers} onChange={e=>E({...exam,RevealAnswers:e.target.checked})}/> Công bố đáp án sau nộp bài</label>}</div></section>
  {exam.questions.map((q,qi)=><section className="panel edit-question" key={`${q.Id||'new'}-${qi}`}><div className="card-top"><b>Câu {qi+1}</b><div><button className="ghost" disabled={qi===0} onClick={()=>move(qi,-1)}>↑</button><button className="ghost" disabled={qi===exam.questions.length-1} onClick={()=>move(qi,1)}>↓</button><button className="danger ghost" onClick={()=>E({...exam,questions:exam.questions.filter((_,i)=>i!==qi)})}><Trash2 size={15}/></button></div></div><textarea rows="3" value={q.Content||''} onChange={e=>updateQuestion(qi,{Content:e.target.value})}/><p className="question-score-note">Điểm tự động: {distributeQuestionPoints(exam.questions.length)[qi]?.toFixed(2)} / 100</p>{q.ImagePath&&<img className="qimage" src={`${API_ORIGIN}${q.ImagePath}`}/>}<label className="file">Tải/đổi hình ảnh<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>uploadImage(qi,e.target.files[0])}/></label>
   {q.answers.map((a,ai)=><div className="import-answer" key={ai}><input type="checkbox" checked={!!a.IsCorrect} onChange={e=>updateAnswer(qi,ai,{IsCorrect:e.target.checked})}/><input value={a.Content||''} onChange={e=>updateAnswer(qi,ai,{Content:e.target.value})}/><button className="ghost" onClick={()=>updateQuestion(qi,{answers:q.answers.filter((_,i)=>i!==ai)})}><Trash2 size={14}/></button></div>)}
   <button className="ghost" onClick={()=>updateQuestion(qi,{answers:[...q.answers,{Content:'',IsCorrect:false}]})}><Plus size={14}/> Thêm phương án</button><textarea rows="2" placeholder="Giải thích đáp án" value={q.Explanation||''} onChange={e=>updateQuestion(qi,{Explanation:e.target.value})}/>
  </section>)}
  <button className="ghost" onClick={()=>E({...exam,questions:[...exam.questions,{Id:0,Content:'',Explanation:'',ImagePath:null,answers:[{Content:'',IsCorrect:false},{Content:'',IsCorrect:false}]}]})}><Plus size={16}/> Thêm câu hỏi</button>
  <div className="edit-actions"><button className="ghost" onClick={()=>nav('/exams')}>Hủy</button><button className="primary" onClick={save}>Lưu thay đổi</button></div>
  </div></main>;
}
function AttemptHistory(){
  const[rows,setRows]=useState([]),[error,setError]=useState('');
  useEffect(()=>{api.get('/attempts/history').then(r=>setRows(r.data)).catch(e=>setError(msg(e)));},[]);
  return <main><PageTitle title="Lịch sử làm bài" subtitle="Xem lại toàn bộ các bài thi đã bắt đầu và hoàn thành."/><section className="panel">{error&&<p className="notice">{error}</p>}<div className="history-list">{rows.map(x=>{const duration=x.SubmittedAt&&x.StartedAt?Math.max(0,Math.round((new Date(x.SubmittedAt)-new Date(x.StartedAt))/60000)):null;return <div className="historyrow" key={x.Id}><div><b>{x.Title}</b><small>{x.SubjectName} · {new Date(x.StartedAt).toLocaleString('vi-VN')}</small><span className={x.Status==='in_progress'?'status':'status on'}>{x.Status==='in_progress'?'Chưa hoàn thành':x.Status==='expired'?'Hết giờ':'Đã hoàn thành'}</span></div><div className="history-stats"><span><b>{x.Score==null?'—':Number(x.Score).toFixed(2)}</b><small>Điểm</small></span><span><b>{x.CorrectCount||0}</b><small>Đúng</small></span><span><b>{x.WrongCount||0}</b><small>Sai</small></span><span><b>{duration==null?'—':`${duration} phút`}</b><small>Thời gian</small></span></div><Link className="ghost" to={`/attempts/${x.Id}/review`}>Xem lại bài làm</Link></div>})}{!rows.length&&!error&&<p className="muted">Chưa có bài làm nào.</p>}</div></section></main>;
}
function TeacherAttemptHistory(){
  const{id}=useParams(),[rows,setRows]=useState([]),[error,setError]=useState('');
  useEffect(()=>{api.get(`/exams/${id}/attempts`).then(r=>setRows(r.data)).catch(e=>setError(msg(e)));},[id]);
  return <main><PageTitle title="Học sinh làm bài" subtitle="Danh sách học sinh đã bắt đầu hoặc nộp bài cho đề thi này; giáo viên có thể mở từng bài đã nộp."/><section className="panel">{error&&<p className="notice">{error}</p>}<div className="history-list">{rows.map(x=>{const duration=x.SubmittedAt&&x.StartedAt?Math.max(0,Math.round((new Date(x.SubmittedAt)-new Date(x.StartedAt))/60000)):null;return <div className="historyrow" key={x.Id}><div><b>{x.StudentName||'Học sinh không đăng nhập'}</b><small>{x.Email?`${x.Email} · `:'Khách · '}Bắt đầu {new Date(x.StartedAt).toLocaleString('vi-VN')}</small><span className={x.Status==='in_progress'?'status':'status on'}>{x.Status==='in_progress'?'Đang làm':x.Status==='expired'?'Hết giờ':'Hoàn thành'}</span></div><div className="history-stats"><span><b>{x.Score==null?'—':Number(x.Score).toFixed(2)}</b><small>Điểm / 100</small></span><span><b>{x.CorrectCount||0}</b><small>Đúng</small></span><span><b>{x.WrongCount||0}</b><small>Sai</small></span><span><b>{x.UnansweredCount||0}</b><small>Bỏ trống</small></span><span><b>{duration==null?'—':`${duration} phút`}</b><small>Thời gian</small></span></div>{x.Status==='in_progress'?<span className="muted">Học sinh đang làm</span>:<Link className="ghost" to={`/attempts/${x.Id}/review`}>Xem bài làm</Link>}</div>})}{!rows.length&&!error&&<p className="muted">Chưa có học sinh làm đề này.</p>}</div></section></main>;
}
function AttemptReview(){
  const{id}=useParams(),[data,setData]=useState(null),[error,setError]=useState(''),[fromCache,setFromCache]=useState(false);
  useEffect(()=>{
   let active=true;
   setData(null);setError('');setFromCache(false);
   let user=null;
   try{user=JSON.parse(localStorage.getItem('qm_user')||'null');}catch{}
   async function load(){
    try{
     const{data:review}=await api.get(`/attempts/${id}/review`);
     if(!active)return;
     setData(review);
     if(user?.id!=null)writeReviewCache(user.id,id,review).catch(()=>{});
    }catch(e){
     const canUseCache=(!e.response||e.response.status>=500)&&user?.id!=null;
     if(canUseCache){
      try{const cached=await readReviewCache(user.id,id);if(active&&cached){setData(cached);setFromCache(true);return;}}catch{}
     }
     if(active)setError(msg(e));
    }
   }
   load();
   return()=>{active=false;};
  },[id]);
  if(error)return <main><p className="notice">{error}</p><Link className="ghost" to={`/result/${id}`}>← Quay lại kết quả</Link></main>;
  if(!data)return <main className="panel">Đang tải bài làm...</main>;
  const a=data.attempt;
  function jumpToQuestion(sortOrder){document.getElementById(`review-question-${sortOrder}`)?.scrollIntoView({behavior:'smooth',block:'start'});}
  return <main>
   <div className="review-back-row"><Link className="ghost" to={`/result/${a.Id}`}>← Quay lại kết quả</Link>{fromCache&&<span className="muted">Đang xem bản lưu trên thiết bị</span>}</div>
   <PageTitle title={`Xem lại: ${a.Title}`} subtitle={`Học sinh: ${a.StudentName||''} · ${new Date(a.StartedAt).toLocaleString('vi-VN')}`}/>
   <section className="panel result-summary"><div className="score">{Number(a.Score||0).toFixed(2)}<small>/ 100 điểm</small></div><div className="stats"><div><b>{a.CorrectCount||0}</b><small>Đúng</small></div><div><b>{a.WrongCount||0}</b><small>Sai</small></div><div><b>{a.UnansweredCount||0}</b><small>Bỏ trống</small></div></div></section>
   <section className="panel review-jump"><h3>Chuyển nhanh đến câu</h3><div className="review-jump-grid">{data.questions.map(q=><button type="button" key={q.SortOrder} className={`review-jump-button ${q.isBlank?'blank':q.isCorrect?'correct':'wrong'}`} onClick={()=>jumpToQuestion(q.SortOrder)} aria-label={`Đến câu ${q.index}`}>{q.index}</button>)}</div></section>
   <div className="review-list">{data.questions.map(q=>{
    const selectedIds=new Set((q.selectedAnswerIds||[q.selectedAnswerId].filter(Boolean)).map(Number));
    return <section className="panel review-question" id={`review-question-${q.SortOrder}`} key={q.SortOrder}>
     <div className="card-top"><b>Câu {q.index||q.SortOrder}</b><span className={q.isBlank?'status unknown':q.isCorrect?'status on':'status wrong'}>{q.isBlank?'Bỏ trống':q.isCorrect?'Làm đúng':'Làm sai'}</span></div>
     <h3>{q.Content}</h3>{q.ImagePath&&<img className="qimage large" src={`${API_ORIGIN}${q.ImagePath}`} alt="Hình minh họa câu hỏi"/>}
     {q.answers?.length>0?<div className="optionlist">{q.answers.map((answer,index)=>{const isSelected=selectedIds.has(Number(answer.Id)),isCorrect=!!answer.IsCorrect;const className=isSelected&&isCorrect?'option-correct':isSelected?'option-wrong':isCorrect?'option-correct':'';return <div className={`option review-option ${className}`} key={answer.Id}><b>{String.fromCharCode(65+index)}.</b><span>{answer.Content}</span><div className="review-answer-tags">{isSelected&&<strong className={isCorrect?'answer-tag correct-tag':'answer-tag selected-tag'}>Bạn đã chọn</strong>}{isCorrect&&<strong className="answer-tag correct-tag">Đáp án đúng</strong>}</div></div>;})}</div>:<p className="muted">Câu tự luận không có phương án lựa chọn.</p>}
     {q.isBlank&&<p className="notice">Bạn chưa trả lời câu này.</p>}
     {q.Explanation&&<div className="practice-feedback"><b>Lời giải</b><p>{q.Explanation}</p></div>}
    </section>;
   })}</div>
  </main>;
}
export default App;
