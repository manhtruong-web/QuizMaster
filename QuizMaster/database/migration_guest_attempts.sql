USE QuizMasterDB;
GO

IF COL_LENGTH('dbo.ExamAttempts','StudentId') IS NOT NULL
  ALTER TABLE dbo.ExamAttempts ALTER COLUMN StudentId INT NULL;
GO

IF COL_LENGTH('dbo.ExamAttempts','GuestName') IS NULL
  ALTER TABLE dbo.ExamAttempts ADD GuestName NVARCHAR(120) NULL;
GO

IF COL_LENGTH('dbo.ExamAttempts','GuestTokenHash') IS NULL
  ALTER TABLE dbo.ExamAttempts ADD GuestTokenHash CHAR(64) NULL;
GO

IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.ExamAttempts') AND name=N'UX_ExamAttempts_GuestTokenHash')
  CREATE UNIQUE INDEX UX_ExamAttempts_GuestTokenHash ON dbo.ExamAttempts(GuestTokenHash) WHERE GuestTokenHash IS NOT NULL;
GO
