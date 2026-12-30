USE QuizMasterDB;
GO

IF COL_LENGTH('dbo.Questions', 'QuestionType') IS NULL
BEGIN
  ALTER TABLE dbo.Questions
  ADD QuestionType NVARCHAR(20) NOT NULL
    CONSTRAINT DF_Questions_QuestionType DEFAULT 'single';

  ALTER TABLE dbo.Questions
  ADD CONSTRAINT CK_Questions_QuestionType
  CHECK(QuestionType IN ('single','multiple','true_false','essay'));
END;
GO

IF OBJECT_ID('dbo.Topics','U') IS NULL
BEGIN
  CREATE TABLE Topics(
    Id INT IDENTITY PRIMARY KEY,
    SubjectId INT NOT NULL REFERENCES Subjects(Id) ON DELETE CASCADE,
    Name NVARCHAR(150) NOT NULL,
    CreatedBy INT NOT NULL REFERENCES Users(Id),
    CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT UQ_Topics_Subject_Name UNIQUE(SubjectId,Name)
  );
END;
GO

IF COL_LENGTH('dbo.Questions','TopicId') IS NULL
BEGIN
  ALTER TABLE dbo.Questions
  ADD TopicId INT NULL REFERENCES Topics(Id);
END;
GO
