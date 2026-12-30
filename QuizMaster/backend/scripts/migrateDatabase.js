import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import sql from 'mssql';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const backupDirectory = path.join(projectRoot, '.local-backups');
const backupPrefix = 'QuizMasterDB-';
const tableOrder = [
  'Users', 'Subjects', 'QuestionImportBatches', 'Topics', 'Questions', 'Answers',
  'Exams', 'ExamQuestions', 'ExamAttempts', 'StudentAnswers',
  'StudentAnswerSelections', 'AttemptQuestions', 'AttemptAnswers', 'StoredFiles'
];

function connectionConfig(prefix) {
  const isTarget = prefix === 'TARGET_';
  const server = process.env[`${prefix}DB_SERVER`] || (prefix ? '' : process.env.DB_SERVER || 'localhost');
  const database = process.env[`${prefix}DB_NAME`] || (prefix ? '' : process.env.DB_NAME || 'QuizMasterDB');
  const user = process.env[`${prefix}DB_USER`] || (prefix ? '' : process.env.DB_USER);
  const password = process.env[`${prefix}DB_PASSWORD`] || (prefix ? '' : process.env.DB_PASSWORD);
  if (!server || !database || !user || !password) throw new Error('DB_CONFIG_MISSING');
  if (prefix === 'TARGET_' && process.env.TARGET_DB_ENCRYPT !== 'true') throw new Error('TARGET_TLS_REQUIRED');
  return {
    server,
    port: Number(process.env[`${prefix}DB_PORT`] || process.env.DB_PORT || 1433),
    database,
    user,
    password,
    options: {
      encrypt: isTarget
        ? process.env.TARGET_DB_ENCRYPT === 'true'
        : process.env.DB_ENCRYPT === 'true',
      trustServerCertificate: isTarget
        ? process.env.TARGET_DB_TRUST_CERT === 'true'
        : process.env.DB_TRUST_CERT === 'true'
    },
    pool: { max: 4, min: 0, idleTimeoutMillis: 30000 }
  };
}

function assertIdentifier(value) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error('INVALID_DATABASE_IDENTIFIER');
  return value;
}

function serialize(value) {
  return Buffer.isBuffer(value) ? { __type: 'buffer', base64: value.toString('base64') } : value;
}

function deserialize(value, column) {
  if (value && typeof value === 'object' && value.__type === 'buffer') return Buffer.from(value.base64, 'base64');
  if (value !== null && value !== undefined && ['date', 'datetime', 'datetime2', 'datetimeoffset', 'smalldatetime'].includes(column.dataType)) {
    return new Date(value);
  }
  return value;
}

function parameterType(column) {
  const type = column.dataType.toLowerCase();
  const length = Number(column.maxLength);
  const size = length < 0 ? sql.MAX : length;
  switch (type) {
    case 'bigint': return sql.BigInt;
    case 'binary': return sql.Binary(size);
    case 'bit': return sql.Bit;
    case 'char': return sql.Char(size);
    case 'date': return sql.Date;
    case 'datetime': return sql.DateTime;
    case 'datetime2': return sql.DateTime2(Number(column.scale) || 7);
    case 'datetimeoffset': return sql.DateTimeOffset(Number(column.scale) || 7);
    case 'decimal':
    case 'numeric': return sql.Decimal(Number(column.precision), Number(column.scale));
    case 'float': return sql.Float;
    case 'int': return sql.Int;
    case 'money': return sql.Money;
    case 'nchar': return sql.NChar(size < 0 ? sql.MAX : Math.max(1, Math.floor(size / 2)));
    case 'nvarchar': return sql.NVarChar(size < 0 ? sql.MAX : Math.max(1, Math.floor(size / 2)));
    case 'real': return sql.Real;
    case 'smalldatetime': return sql.SmallDateTime;
    case 'smallint': return sql.SmallInt;
    case 'smallmoney': return sql.SmallMoney;
    case 'time': return sql.Time(Number(column.scale) || 7);
    case 'tinyint': return sql.TinyInt;
    case 'uniqueidentifier': return sql.UniqueIdentifier;
    case 'varbinary': return sql.VarBinary(size);
    case 'varchar': return sql.VarChar(size);
    case 'xml': return sql.Xml;
    default: throw new Error(`UNSUPPORTED_SQL_TYPE_${type}`);
  }
}

async function readTables(pool, transaction) {
  const request = transaction ? new sql.Request(transaction) : pool.request();
  const result = await request.query(`
    SELECT c.TABLE_NAME AS tableName, c.COLUMN_NAME AS columnName, c.DATA_TYPE AS dataType,
           c.CHARACTER_MAXIMUM_LENGTH AS maxLength, c.NUMERIC_PRECISION AS precision,
           c.NUMERIC_SCALE AS scale,
           CONVERT(BIT,ISNULL(COLUMNPROPERTY(OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA)+'.'+QUOTENAME(c.TABLE_NAME)),c.COLUMN_NAME,'IsIdentity'),0)) AS isIdentity,
           c.ORDINAL_POSITION AS ordinal
    FROM INFORMATION_SCHEMA.COLUMNS c
    WHERE c.TABLE_SCHEMA='dbo'
    ORDER BY c.TABLE_NAME,c.ORDINAL_POSITION
  `);
  const byTable = new Map();
  for (const row of result.recordset) {
    const tableName = assertIdentifier(row.tableName);
    if (!byTable.has(tableName)) byTable.set(tableName, []);
    byTable.get(tableName).push({
      name: assertIdentifier(row.columnName),
      dataType: row.dataType,
      maxLength: row.maxLength,
      precision: row.precision,
      scale: row.scale,
      identity: Boolean(row.isIdentity)
    });
  }
  return byTable;
}

async function exportDatabase() {
  const pool = await sql.connect(connectionConfig(''));
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const metadata = await readTables(pool, transaction);
    const names = [...metadata.keys()].sort((a, b) => {
      const ai = tableOrder.indexOf(a), bi = tableOrder.indexOf(b);
      return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi) || a.localeCompare(b);
    });
    const tables = {};
    const rowCounts = {};
    for (const name of names) {
      const result = await new sql.Request(transaction).query(`SELECT * FROM dbo.[${name}]`);
      const rows = result.recordset.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serialize(value)])));
      tables[name] = { columns: metadata.get(name), rows };
      rowCounts[name] = rows.length;
    }
    const snapshot = {
      format: 'quizmaster-sqlserver-snapshot-v1',
      createdAt: new Date().toISOString(),
      database: process.env.DB_NAME || 'QuizMasterDB',
      rowCounts,
      tables
    };
    await transaction.commit();

    await fs.mkdir(backupDirectory, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const filename = `${backupPrefix}${timestamp}.json`;
    const outputPath = path.join(backupDirectory, filename);
    await fs.writeFile(outputPath, JSON.stringify(snapshot), { flag: 'wx' });
    console.log(JSON.stringify({ backupFile: path.relative(projectRoot, outputPath), rowCounts }));
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    throw error;
  } finally {
    await pool.close();
  }
}

async function importDatabase(filename) {
  if (!filename) throw new Error('BACKUP_FILE_REQUIRED');
  const backupPath = path.resolve(filename);
  const snapshot = JSON.parse(await fs.readFile(backupPath, 'utf8'));
  if (snapshot.format !== 'quizmaster-sqlserver-snapshot-v1' || !snapshot.tables || !snapshot.rowCounts) {
    throw new Error('INVALID_BACKUP_FILE');
  }

  for (const [name, table] of Object.entries(snapshot.tables)) {
    assertIdentifier(name);
    for (const column of table.columns || []) assertIdentifier(column.name);
    if (!tableOrder.includes(name) && table.rows?.length) throw new Error('UNSUPPORTED_NONEMPTY_SOURCE_TABLE');
  }

  const pool = await sql.connect(connectionConfig('TARGET_'));
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const targetMetadata = await readTables(pool, transaction);
    const orderedNames = Object.keys(snapshot.tables).sort((a, b) => {
      const ai = tableOrder.indexOf(a), bi = tableOrder.indexOf(b);
      return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi) || a.localeCompare(b);
    });

    for (const name of orderedNames) {
      const table = snapshot.tables[name];
      const targetColumns = targetMetadata.get(name);
      if (!targetColumns) {
        if (table.rows?.length) throw new Error('TARGET_TABLE_MISSING');
        continue;
      }
      const sourceNames = table.columns.map(column => column.name);
      if (table.rows?.length && (
        sourceNames.length !== targetColumns.length ||
        table.columns.some((column, index) => {
          const target = targetColumns[index];
          return !target || column.name !== target.name || column.dataType !== target.dataType ||
            Number(column.maxLength ?? 0) !== Number(target.maxLength ?? 0) ||
            Number(column.precision ?? 0) !== Number(target.precision ?? 0) ||
            Number(column.scale ?? 0) !== Number(target.scale ?? 0) ||
            Boolean(column.identity) !== Boolean(target.identity);
        })
      )) {
        throw new Error('TARGET_SCHEMA_MISMATCH');
      }
      const count = await new sql.Request(transaction).query(`SELECT COUNT_BIG(*) AS n FROM dbo.[${name}] WITH (TABLOCKX,HOLDLOCK)`);
      if (Number(count.recordset[0].n) !== 0) throw new Error('TARGET_DATABASE_NOT_EMPTY');
    }

    for (const name of orderedNames) {
      const table = snapshot.tables[name];
      if (!table.rows?.length) continue;
      const columns = table.columns;
      const identity = columns.some(column => column.identity);
      const columnList = columns.map(column => `[${column.name}]`).join(',');
      const parameterList = columns.map((_, index) => `@p${index}`).join(',');
      const insertSql = `INSERT INTO dbo.[${name}](${columnList}) VALUES(${parameterList})`;
      const request = new sql.Request(transaction);
      if (identity) await request.query(`SET IDENTITY_INSERT dbo.[${name}] ON`);
      try {
        for (const row of table.rows) {
          const rowRequest = new sql.Request(transaction);
          columns.forEach((column, index) => {
            rowRequest.input(`p${index}`, parameterType(column), deserialize(row[column.name], column));
          });
          await rowRequest.query(insertSql);
        }
      } finally {
        if (identity) await new sql.Request(transaction).query(`SET IDENTITY_INSERT dbo.[${name}] OFF`);
      }
    }

    for (const name of orderedNames) {
      const expected = snapshot.rowCounts[name] || 0;
      if (!targetMetadata.has(name) && expected === 0) continue;
      if (!targetMetadata.has(name)) throw new Error('TARGET_TABLE_MISSING');
      const actualResult = await new sql.Request(transaction).query(`SELECT COUNT_BIG(*) AS n FROM dbo.[${name}]`);
      if (Number(actualResult.recordset[0].n) !== expected) throw new Error('TARGET_ROW_COUNT_MISMATCH');
    }
    await transaction.commit();
    console.log(JSON.stringify({ imported: true, rowCounts: snapshot.rowCounts }));
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    throw error;
  } finally {
    await pool.close();
  }
}

try {
  const [command, filename] = process.argv.slice(2);
  if (command === 'export') await exportDatabase();
  else if (command === 'import') await importDatabase(filename);
  else throw new Error('USAGE: node scripts/migrateDatabase.js export|import <snapshot-file>');
} catch (error) {
  console.error(JSON.stringify({ ok: false, code: error.code || error.message || 'MIGRATION_FAILED' }));
  process.exitCode = 1;
}
