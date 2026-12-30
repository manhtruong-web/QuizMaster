USE QuizMasterDB;
GO

IF COL_LENGTH('dbo.AttemptQuestions','QuestionType') IS NULL
  ALTER TABLE dbo.AttemptQuestions ADD QuestionType NVARCHAR(20) NOT NULL
    CONSTRAINT DF_AttemptQuestions_QuestionType DEFAULT 'single';
GO

IF OBJECT_ID('dbo.AttemptQuestions','U') IS NULL
BEGIN
  CREATE TABLE AttemptQuestions(
    AttemptId INT NOT NULL REFERENCES ExamAttempts(Id) ON DELETE CASCADE,
    SortOrder INT NOT NULL,
    QuestionId INT NOT NULL,
    Content NVARCHAR(MAX) NOT NULL,
    ImagePath NVARCHAR(500) NULL,
    Explanation NVARCHAR(MAX) NULL,
    QuestionType NVARCHAR(20) NOT NULL DEFAULT 'single',
    PointValue DECIMAL(6,2) NOT NULL DEFAULT 1,
    PRIMARY KEY(AttemptId, SortOrder)
  );
END;

IF OBJECT_ID('dbo.AttemptAnswers','U') IS NULL
BEGIN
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
END;
GO
