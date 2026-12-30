import sql from 'mssql';
import 'dotenv/config';

const config = {
  server: process.env.DB_SERVER || 'localhost',
  port: Number(process.env.DB_PORT || 1433),
  database: process.env.DB_NAME || 'QuizMasterDB',
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  options: {
    encrypt: process.env.DB_ENCRYPT === 'true',
    trustServerCertificate: process.env.DB_TRUST_CERT !== 'false'
  },
  pool: { max: 10, min: 0, idleTimeoutMillis: 30000 }
};
let pool;
export async function db() {
  if (!pool) {
    pool = await sql.connect(config);
    await pool.request().query(`
      IF COL_LENGTH('dbo.Questions', 'QuestionType') IS NULL
        ALTER TABLE dbo.Questions
        ADD QuestionType NVARCHAR(20) NOT NULL
        CONSTRAINT DF_Questions_QuestionType DEFAULT 'single';

      IF OBJECT_ID('dbo.QuestionImportBatches','U') IS NULL
        CREATE TABLE dbo.QuestionImportBatches(
          Id INT IDENTITY PRIMARY KEY,
          FileName NVARCHAR(260) NOT NULL,
          SubjectId INT NOT NULL REFERENCES Subjects(Id),
          ImportedBy INT NOT NULL REFERENCES Users(Id),
          ImportedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
        );

      IF COL_LENGTH('dbo.Questions','ImportBatchId') IS NULL
        ALTER TABLE dbo.Questions ADD ImportBatchId INT NULL;

      IF NOT EXISTS(SELECT 1 FROM sys.foreign_keys WHERE name='FK_Questions_QuestionImportBatches')
        ALTER TABLE dbo.Questions ADD CONSTRAINT FK_Questions_QuestionImportBatches
          FOREIGN KEY(ImportBatchId) REFERENCES dbo.QuestionImportBatches(Id);

      IF OBJECT_ID('dbo.Topics','U') IS NULL
        CREATE TABLE Topics(
          Id INT IDENTITY PRIMARY KEY,
          SubjectId INT NOT NULL REFERENCES Subjects(Id) ON DELETE CASCADE,
          Name NVARCHAR(150) NOT NULL,
          CreatedBy INT NOT NULL REFERENCES Users(Id),
          CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
          CONSTRAINT UQ_Topics_Subject_Name UNIQUE(SubjectId,Name)
        );

      IF COL_LENGTH('dbo.Questions','TopicId') IS NULL
        ALTER TABLE dbo.Questions
        ADD TopicId INT NULL REFERENCES Topics(Id);

      IF COL_LENGTH('dbo.Questions','Explanation') IS NULL
        ALTER TABLE dbo.Questions ADD Explanation NVARCHAR(MAX) NULL;

      IF COL_LENGTH('dbo.Questions','IsDeleted') IS NULL
        ALTER TABLE dbo.Questions ADD IsDeleted BIT NOT NULL
        CONSTRAINT DF_Questions_IsDeleted DEFAULT 0;

      IF COL_LENGTH('dbo.Exams','ExamMode') IS NULL
        ALTER TABLE dbo.Exams ADD ExamMode VARCHAR(20) NOT NULL
        CONSTRAINT DF_Exams_ExamMode DEFAULT 'test';

      IF COL_LENGTH('dbo.Exams','RevealAnswers') IS NULL
        ALTER TABLE dbo.Exams ADD RevealAnswers BIT NOT NULL
        CONSTRAINT DF_Exams_RevealAnswers DEFAULT 0;

      IF COL_LENGTH('dbo.ExamQuestions','PointValue') IS NULL
        ALTER TABLE dbo.ExamQuestions ADD PointValue DECIMAL(6,2) NOT NULL
        CONSTRAINT DF_ExamQuestions_PointValue DEFAULT 1;

      IF OBJECT_ID('dbo.AttemptQuestions','U') IS NULL
        CREATE TABLE AttemptQuestions(
          AttemptId INT NOT NULL REFERENCES ExamAttempts(Id) ON DELETE CASCADE,
          SortOrder INT NOT NULL,
          QuestionId INT NOT NULL,
          Content NVARCHAR(MAX) NOT NULL,
          ImagePath NVARCHAR(500) NULL,
          Explanation NVARCHAR(MAX) NULL,
          PointValue DECIMAL(6,2) NOT NULL DEFAULT 1,
          PRIMARY KEY(AttemptId, SortOrder)
        );

      IF COL_LENGTH('dbo.AttemptQuestions','QuestionType') IS NULL
        ALTER TABLE dbo.AttemptQuestions ADD QuestionType NVARCHAR(20) NOT NULL
        CONSTRAINT DF_AttemptQuestions_QuestionType DEFAULT 'single';

      IF OBJECT_ID('dbo.AttemptAnswers','U') IS NULL
        CREATE TABLE AttemptAnswers(
          AttemptId INT NOT NULL REFERENCES ExamAttempts(Id) ON DELETE CASCADE,
          AttemptQuestionOrder INT NOT NULL,
          AnswerId INT NOT NULL,
          Content NVARCHAR(1000) NOT NULL,
          IsCorrect BIT NOT NULL DEFAULT 0,
          PRIMARY KEY(AttemptId, AttemptQuestionOrder, AnswerId),
          FOREIGN KEY(AttemptId, AttemptQuestionOrder)
            REFERENCES AttemptQuestions(AttemptId, SortOrder)
        );

      IF OBJECT_ID('dbo.StoredFiles','U') IS NULL
        CREATE TABLE dbo.StoredFiles(
          FilePath NVARCHAR(500) NOT NULL PRIMARY KEY,
          MimeType VARCHAR(100) NOT NULL,
          Content VARBINARY(MAX) NOT NULL,
          CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
        );

    `);
  }
  return pool;
}
export { sql };
