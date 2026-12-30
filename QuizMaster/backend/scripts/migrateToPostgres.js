import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mssql from 'mssql';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(__dirname, '../../database/schema.postgresql.sql');
const schema = await fs.readFile(schemaPath, 'utf8');
const tables = [
  { name: 'Users', columns: ['Id','FullName','Email','PasswordHash','Role','CreatedAt'], order: 'Id' },
  { name: 'Subjects', columns: ['Id','Name','Description','CreatedBy','CreatedAt'], order: 'Id' },
  { name: 'QuestionImportBatches', columns: ['Id','FileName','SubjectId','ImportedBy','ImportedAt'], order: 'Id' },
  { name: 'Topics', columns: ['Id','SubjectId','Name','CreatedBy','CreatedAt'], order: 'Id' },
  { name: 'Questions', columns: ['Id','SubjectId','TopicId','ImportBatchId','Content','ImagePath','Explanation','IsDeleted','QuestionType','CreatedBy','CreatedAt'], order: 'Id' },
  { name: 'Answers', columns: ['Id','QuestionId','Content','IsCorrect'], order: 'Id' },
  { name: 'Exams', columns: ['Id','Title','SubjectId','AccessCode','DurationMinutes','IsPublished','ShuffleQuestions','ShuffleAnswers','ExamMode','RevealAnswers','CreatedBy','CreatedAt'], order: 'Id' },
  { name: 'ExamQuestions', columns: ['ExamId','QuestionId','SortOrder','PointValue'], order: 'ExamId,SortOrder,QuestionId' },
  { name: 'ExamAttempts', columns: ['Id','ExamId','StudentId','StartedAt','SubmittedAt','Score','CorrectCount','WrongCount','UnansweredCount','Status'], order: 'Id' },
  { name: 'StudentAnswers', columns: ['AttemptId','QuestionId','AnswerId','UpdatedAt'], order: 'AttemptId,QuestionId' },
  { name: 'StudentAnswerSelections', columns: ['AttemptId','QuestionId','AnswerId','UpdatedAt'], order: 'AttemptId,QuestionId,AnswerId' },
  { name: 'AttemptQuestions', columns: ['AttemptId','SortOrder','QuestionId','Content','ImagePath','Explanation','QuestionType','PointValue'], order: 'AttemptId,SortOrder' },
  { name: 'AttemptAnswers', columns: ['AttemptId','AttemptQuestionOrder','AnswerId','Content','IsCorrect'], order: 'AttemptId,AttemptQuestionOrder,AnswerId' },
  { name: 'StoredFiles', columns: ['FilePath','MimeType','Content','CreatedAt'], order: 'FilePath' }
];
const identityTables = ['Users','Subjects','QuestionImportBatches','Topics','Questions','Answers','Exams','ExamAttempts'];
const booleanColumns = new Set(['IsDeleted','IsCorrect','IsPublished','ShuffleQuestions','ShuffleAnswers','RevealAnswers']);
const numericColumns = new Set([
  'Id','SubjectId','CreatedBy','ImportedBy','TopicId','ImportBatchId','QuestionId','SortOrder','ExamId',
  'DurationMinutes','StudentId','CorrectCount','WrongCount','UnansweredCount','AttemptId','AnswerId',
  'AttemptQuestionOrder'
]);
const decimalColumns = new Set(['PointValue','Score']);

function stableValue(column, value) {
  if (value == null) return null;
  if (Buffer.isBuffer(value)) return `buffer:${value.toString('base64')}`;
  if (booleanColumns.has(column)) return Boolean(value);
  if (numericColumns.has(column) || decimalColumns.has(column)) return Number(value);
  if (value instanceof Date) return value.toISOString();
  return value;
}

function digest(rows, columns, postgres = false) {
  const normalized = rows.map(row => columns.map(column => {
    const key = postgres ? column.toLowerCase() : column;
    return stableValue(column, row[key]);
  }));
  return normalized;
}

const sourceConfig = {
  server: process.env.DB_SERVER || 'localhost',
  port: Number(process.env.DB_PORT || 1433),
  database: process.env.DB_NAME || 'QuizMasterDB',
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  options: { encrypt: process.env.DB_ENCRYPT === 'true', trustServerCertificate: process.env.DB_TRUST_CERT !== 'false' },
  pool: { max: 2, min: 0, idleTimeoutMillis: 30000 }
};
if (!sourceConfig.user || !sourceConfig.password) throw new Error('Local SQL Server credentials are not configured in the ignored backend .env file.');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must point to the new Neon project before migration.');

const backupDir = path.resolve(__dirname, '../../../.local-backups');
const backups = (await fs.readdir(backupDir)).filter(name => /^QuizMasterDB-precloud-.*\.bak$/i.test(name));
if (!backups.length) throw new Error('The verified pre-cloud SQL Server backup was not found; refusing to migrate.');

let sourcePool;
const targetPool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 2,
  connectionTimeoutMillis: 15000,
  idleTimeoutMillis: 30000
});
try {
  sourcePool = await mssql.connect(sourceConfig);
  const sourceRows = new Map();
  for (const table of tables) {
    const columns = table.columns.map(column => `[${column}]`).join(',');
    const result = await sourcePool.request().query(`SELECT ${columns} FROM dbo.[${table.name}] ORDER BY ${table.order}`);
    sourceRows.set(table.name, result.recordset);
  }

  const client = await targetPool.connect();
  try {
    await client.query('BEGIN');
    for (const statement of schema.split(';').map(part => part.trim()).filter(Boolean)) {
      await client.query(statement);
    }
    const existing = await Promise.all(tables.map(async table => {
      const result = await client.query(`SELECT COUNT(*)::int AS count FROM "${table.name.toLowerCase()}"`);
      return { table: table.name, count: result.rows[0].count };
    }));
    const populated = existing.filter(item => item.count !== 0);
    if (populated.length) throw new Error(`Neon destination is not empty (${populated.map(item => `${item.table}:${item.count}`).join(', ')}); refusing to overwrite cloud data.`);

    for (const table of tables) {
      const rows = sourceRows.get(table.name);
      const columns = table.columns;
      const names = columns.map(column => `"${column.toLowerCase()}"`).join(',');
      const placeholders = columns.map((_column, index) => `$${index + 1}`).join(',');
      const insert = `INSERT INTO "${table.name.toLowerCase()}" (${names}) VALUES (${placeholders})`;
      for (const row of rows) await client.query(insert, columns.map(column => row[column]));
    }

    for (const tableName of identityTables) {
      const table = tableName.toLowerCase();
      await client.query(`SELECT setval(pg_get_serial_sequence('public.${table}','id'),COALESCE(MAX(id),1),MAX(id) IS NOT NULL) FROM "${table}"`);
    }

    for (const table of tables) {
      const cloud = await client.query(`SELECT * FROM "${table.name.toLowerCase()}" ORDER BY ${table.order.split(',').map(column => `"${column.trim().toLowerCase()}"`).join(',')}`);
      const source = sourceRows.get(table.name);
      const sourceDigest = JSON.stringify(digest(source, table.columns));
      const cloudDigest = JSON.stringify(digest(cloud.rows, table.columns, true));
      if (source.length !== cloud.rows.length || sourceDigest !== cloudDigest) {
        throw new Error(`Integrity verification failed for ${table.name}: source rows ${source.length}, cloud rows ${cloud.rows.length}.`);
      }
    }
    await client.query('COMMIT');
    for (const table of tables) console.log(`${table.name}: ${sourceRows.get(table.name).length} rows copied and verified`);
    console.log('All source/cloud row contents matched; PostgreSQL constraints accepted the full migration.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
} finally {
  if (sourcePool) await sourcePool.close();
  await targetPool.end();
}
