USE QuizMasterDB;
GO

IF OBJECT_ID('dbo.StudentAnswerSelections','U') IS NULL
BEGIN
  CREATE TABLE StudentAnswerSelections(
    AttemptId INT NOT NULL REFERENCES ExamAttempts(Id) ON DELETE CASCADE,
    QuestionId INT NOT NULL REFERENCES Questions(Id),
    AnswerId INT NOT NULL REFERENCES Answers(Id),
    UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    PRIMARY KEY(AttemptId,QuestionId,AnswerId)
  );
END;
GO
