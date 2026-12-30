USE QuizMasterDB;
GO

IF COL_LENGTH('dbo.Questions','IsDeleted') IS NULL
BEGIN
  ALTER TABLE dbo.Questions
  ADD IsDeleted BIT NOT NULL
    CONSTRAINT DF_Questions_IsDeleted DEFAULT 0;
END;
GO
