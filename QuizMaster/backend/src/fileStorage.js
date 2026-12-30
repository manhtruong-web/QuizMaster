import fs from 'fs/promises';
import path from 'path';
import { db, sql } from './db.js';

const MIME_TYPES = {
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.webp': 'image/webp'
};

export function resolveUploadFilePath(uploadDir, publicPath) {
  if (typeof publicPath !== 'string' || !publicPath.startsWith('/uploads/')) {
    throw new Error('Đường dẫn tệp tải lên không hợp lệ.');
  }

  let parts;
  try {
    parts = publicPath.slice('/uploads/'.length).split('/').map(part => decodeURIComponent(part));
  } catch {
    throw new Error('Đường dẫn tệp tải lên không hợp lệ.');
  }
  if (parts.some(part => !part || part === '.' || part === '..')) {
    throw new Error('Đường dẫn tệp tải lên không hợp lệ.');
  }

  const root = path.resolve(uploadDir);
  const filePath = path.resolve(root, ...parts);
  const relativePath = path.relative(root, filePath);
  if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new Error('Đường dẫn tệp tải lên không hợp lệ.');
  }
  return filePath;
}

export async function storeUploadFile(publicPath, uploadDir, contentType) {
  const localPath = resolveUploadFilePath(uploadDir, publicPath);
  const content = await fs.readFile(localPath);
  const mimeType = contentType || MIME_TYPES[path.extname(localPath).toLowerCase()] || 'application/octet-stream';
  const pool = await db();
  const request = pool.request()
    .input('path', sql.NVarChar(500), publicPath)
    .input('mime', sql.VarChar(100), mimeType)
    .input('content', sql.VarBinary(sql.MAX), content);
  if (process.env.DATABASE_URL) {
    await request.query(`
      INSERT INTO StoredFiles(FilePath,MimeType,Content)
      VALUES(@path,@mime,@content)
      ON CONFLICT (FilePath) DO UPDATE SET MimeType=EXCLUDED.MimeType,Content=EXCLUDED.Content
    `);
  } else {
    await request.query(`
      UPDATE dbo.StoredFiles SET MimeType=@mime,Content=@content WHERE FilePath=@path;
      IF @@ROWCOUNT=0 INSERT INTO dbo.StoredFiles(FilePath,MimeType,Content) VALUES(@path,@mime,@content);
    `);
  }
}

export async function readStoredUpload(publicPath) {
  const pool = await db();
  const result = await pool.request()
    .input('path', sql.NVarChar(500), publicPath)
    .query(process.env.DATABASE_URL
      ? 'SELECT MimeType,Content FROM StoredFiles WHERE FilePath=@path'
      : 'SELECT MimeType,Content FROM dbo.StoredFiles WHERE FilePath=@path');
  return result.recordset[0] || null;
}
