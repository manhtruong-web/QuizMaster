import jwt from 'jsonwebtoken';
export function auth(req,res,next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i,'');
  if (!token) return res.status(401).json({message:'Vui lòng đăng nhập.'});
  try { req.user = jwt.verify(token, process.env.JWT_SECRET); next(); }
  catch { return res.status(401).json({message:'Phiên đăng nhập không hợp lệ.'}); }
}
export function optionalAuth(req,res,next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i,'');
  if (!token) { req.user = null; return next(); }
  try { req.user = jwt.verify(token, process.env.JWT_SECRET); next(); }
  catch { return res.status(401).json({message:'Phiên đăng nhập không hợp lệ.'}); }
}
export const teacherOnly = (req,res,next) =>
  req.user?.role === 'teacher' ? next() : res.status(403).json({message:'Chỉ giáo viên được thực hiện chức năng này.'});
export const studentOnly = (req,res,next) =>
  req.user?.role === 'student' ? next() : res.status(403).json({message:'Chức năng dành cho học sinh.'});
