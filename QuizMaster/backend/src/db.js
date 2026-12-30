import 'dotenv/config';
import pg from 'pg';
import sqlServer from 'mssql';

const { Pool } = pg;
const type = (..._args) => ({ type: true });
const sql = {
  Int: type,
  NVarChar: type,
  VarChar: type,
  Decimal: type,
  Bit: type,
  VarBinary: type,
  MAX: -1
};

const propertyNames = new Map(
  'Id FullName Email PasswordHash Role CreatedAt Name Description CreatedBy CreatorName TeacherId StudentName SubjectId GuestName GuestTokenHash FileName FilePath ImportedBy ImportedAt TopicId Content ImagePath Explanation IsDeleted IsCorrect QuestionType ImportBatchId MimeType PointValue Title AccessCode DurationMinutes IsPublished ShuffleQuestions ShuffleAnswers ExamMode RevealAnswers StudentId StartedAt SubmittedAt Score CorrectCount WrongCount UnansweredCount Status ExamId QuestionId AnswerId UpdatedAt SortOrder AttemptId AttemptQuestionOrder Total EarnedPoints TotalPoints SubjectName QuestionCount StudentCount ImportFileName ImportDate Count Correct Wrong n'.split(' ').map(name => [name.toLowerCase(), name])
);
const numericResultColumns = new Set(['n','count','questioncount','studentcount','total','correct','wrong','earnedpoints','totalpoints','pointvalue','score']);

function canonicalRow(row) {
  return Object.fromEntries(Object.entries(row).map(([key, rawValue]) => {
    const lower = key.toLowerCase();
    const value = rawValue != null && numericResultColumns.has(lower) ? Number(rawValue) : rawValue;
    return [propertyNames.get(lower) || key, value];
  }));
}

function translateQuery(source) {
  let text = source.trim().replace(/;\s*$/, '');

  // PostgreSQL uses native booleans while the previous SQL Server used BIT.
  text = text.replace(/\bISNULL\((\s*[\w.]+\s*),\s*0\s*\)/gi, 'COALESCE($1,FALSE)');
  text = text.replace(/\bCOALESCE\((\s*[\w.]+\s*),FALSE\)\s*=\s*1\b/gi, 'COALESCE($1,FALSE)=TRUE');
  text = text.replace(/\bCOALESCE\((\s*[\w.]+\s*),FALSE\)\s*=\s*0\b/gi, 'COALESCE($1,FALSE)=FALSE');
  text = text.replace(/\b(\w*\.)?(IsDeleted|IsCorrect|IsPublished|ShuffleQuestions|ShuffleAnswers|RevealAnswers)\s*=\s*1\b/gi, '$1$2=TRUE');
  text = text.replace(/\b(\w*\.)?(IsDeleted|IsCorrect|IsPublished|ShuffleQuestions|ShuffleAnswers|RevealAnswers)\s*=\s*0\b/gi, '$1$2=FALSE');
  text = text.replace(/\bSYSUTCDATETIME\s*\(\s*\)/gi, 'CURRENT_TIMESTAMP');
  text = text.replace(/\bCOUNT_BIG\s*\(/gi, 'COUNT(');
  text = text.replace(/\bCHARINDEX\(\s*(@[A-Za-z_][A-Za-z0-9_]*)\s*,\s*([\w.]+)\s*\)/gi, 'POSITION($1 IN $2)');

  const output = text.match(/\bOUTPUT\s+INSERTED\.(\*|[\w]+(?:\s*,\s*INSERTED\.[\w]+)*)/i);
  if (output) {
    const fields = output[1] === '*' ? '*' : output[1].split(/\s*,\s*/).map(part => part.replace(/^INSERTED\./i, '').toLowerCase()).join(',');
    text = text.replace(output[0], '').replace(/\s+/g, ' ').trim();
    text += ` RETURNING ${fields}`;
  }

  // The only TOP query in a nested scalar subquery is the scored answer lookup.
  text = text.replace(/SELECT\s+TOP\s+1\s+aa\.IsCorrect([\s\S]*?)\)/i, 'SELECT aa.IsCorrect$1 LIMIT 1)');
  const topMatches = [...text.matchAll(/\bSELECT\s+TOP\s+(\d+)\s+/gi)];
  if (topMatches.length) {
    if (topMatches.length !== 1) throw new Error('Unsupported SQL Server TOP query during PostgreSQL migration.');
    const limit = Number(topMatches[0][1]);
    text = text.replace(topMatches[0][0], 'SELECT ');
    text += ` LIMIT ${limit}`;
  }

  return { text };
}

class Request {
  constructor(owner) {
    this.owner = owner;
    this.values = new Map();
  }
  input(name, _type, value) {
    this.values.set(String(name).toLowerCase(), value);
    return this;
  }
  async query(source) {
    const values = [];
    let index = 0;
    let text = source.trim().replace(/;\s*$/, '');
    text = translateQuery(text).text.replace(/@([A-Za-z_][A-Za-z0-9_]*)/g, (_match, name) => {
      values.push(this.values.get(name.toLowerCase()));
      return `$${++index}`;
    });
    const client = this.owner instanceof Transaction ? this.owner.client : this.owner.pool;
    const result = await client.query(text, values);
    return { recordset: result.rows.map(canonicalRow), rowsAffected: [result.rowCount ?? 0] };
  }
}

class Transaction {
  constructor(pool) { this.pool = pool.pool || pool; this.client = null; }
  async begin() {
    this.client = await this.pool.connect();
    await this.client.query('BEGIN');
  }
  async commit() {
    try { await this.client.query('COMMIT'); } finally { this.client.release(); this.client = null; }
  }
  async rollback() {
    if (!this.client) return;
    try { await this.client.query('ROLLBACK'); } finally { this.client.release(); this.client = null; }
  }
}

class PoolFacade {
  constructor(pool) { this.pool = pool; }
  request() { return new Request(this); }
}

let pool;
let facade;
const usingPostgres = Boolean(process.env.DATABASE_URL);
export async function db() {
  if (!usingPostgres) {
    if (!pool) {
      pool = await sqlServer.connect({
        server: process.env.DB_SERVER || 'localhost',
        port: Number(process.env.DB_PORT || 1433),
        database: process.env.DB_NAME || 'QuizMasterDB',
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        options: { encrypt: process.env.DB_ENCRYPT === 'true', trustServerCertificate: process.env.DB_TRUST_CERT !== 'false' },
        pool: { max: 10, min: 0, idleTimeoutMillis: 30000 }
      });
    }
    return pool;
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSL === 'false' ? false : { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false' },
      max: Number(process.env.DB_POOL_MAX || 5),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000
    });
    pool.on('error', error => console.error('Unexpected PostgreSQL pool error:', error.message));
    await pool.query('SELECT 1');
    facade = new PoolFacade(pool);
  }
  return facade;
}

const activeSql = usingPostgres ? sql : sqlServer;
if (usingPostgres) {
  sql.Request = Request;
  sql.Transaction = Transaction;
}
export { activeSql as sql };
