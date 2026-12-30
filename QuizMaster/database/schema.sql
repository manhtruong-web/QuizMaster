-- Run this script while connected to the intended QuizMaster database.
GO
IF OBJECT_ID(N'dbo.Users',N'U') IS NULL
BEGIN
CREATE TABLE dbo.Users(
  Id INT IDENTITY PRIMARY KEY,
  FullName NVARCHAR(120) NOT NULL,
  Email NVARCHAR(180) NOT NULL UNIQUE,
  PasswordHash NVARCHAR(255) NOT NULL,
  Role VARCHAR(20) NOT NULL CHECK(Role IN ('teacher','student')),
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
END;
IF OBJECT_ID(N'dbo.Subjects',N'U') IS NULL
BEGIN
CREATE TABLE dbo.Subjects(
  Id INT IDENTITY PRIMARY KEY,
  Name NVARCHAR(150) NOT NULL UNIQUE,
  Description NVARCHAR(500) NULL,
  CreatedBy INT NOT NULL REFERENCES Users(Id),
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
END;
IF OBJECT_ID(N'dbo.QuestionImportBatches',N'U') IS NULL
BEGIN
CREATE TABLE dbo.QuestionImportBatches(
  Id INT IDENTITY PRIMARY KEY,
  FileName NVARCHAR(260) NOT NULL,
  SubjectId INT NOT NULL REFERENCES Subjects(Id),
  ImportedBy INT NOT NULL REFERENCES Users(Id),
  ImportedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
END;
IF OBJECT_ID(N'dbo.Topics',N'U') IS NULL
BEGIN
CREATE TABLE dbo.Topics(
  Id INT IDENTITY PRIMARY KEY,
  SubjectId INT NOT NULL REFERENCES Subjects(Id) ON DELETE CASCADE,
  Name NVARCHAR(150) NOT NULL,
  CreatedBy INT NOT NULL REFERENCES Users(Id),
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UQ_Topics_Subject_Name UNIQUE(SubjectId,Name)
);
END;
IF OBJECT_ID(N'dbo.Questions',N'U') IS NULL
BEGIN
CREATE TABLE dbo.Questions(
  Id INT IDENTITY PRIMARY KEY,
  SubjectId INT NOT NULL REFERENCES Subjects(Id),
  TopicId INT NULL REFERENCES Topics(Id),
  ImportBatchId INT NULL REFERENCES QuestionImportBatches(Id),
  Content NVARCHAR(MAX) NOT NULL,
  ImagePath NVARCHAR(500) NULL,
  Explanation NVARCHAR(MAX) NULL,
  IsDeleted BIT NOT NULL DEFAULT 0,
  QuestionType NVARCHAR(20) NOT NULL DEFAULT 'single'
    CHECK(QuestionType IN ('single','multiple','true_false','essay')),
  CreatedBy INT NOT NULL REFERENCES Users(Id),
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
END;
IF OBJECT_ID(N'dbo.Answers',N'U') IS NULL
BEGIN
CREATE TABLE dbo.Answers(
  Id INT IDENTITY PRIMARY KEY,
  QuestionId INT NOT NULL REFERENCES Questions(Id) ON DELETE CASCADE,
  Content NVARCHAR(1000) NOT NULL,
  IsCorrect BIT NOT NULL DEFAULT 0
);
END;
IF OBJECT_ID(N'dbo.Exams',N'U') IS NULL
BEGIN
CREATE TABLE dbo.Exams(
  Id INT IDENTITY PRIMARY KEY,
  Title NVARCHAR(200) NOT NULL,
  SubjectId INT NOT NULL REFERENCES Subjects(Id),
  AccessCode VARCHAR(12) NOT NULL UNIQUE,
  DurationMinutes INT NOT NULL CHECK(DurationMinutes BETWEEN 1 AND 300),
  IsPublished BIT NOT NULL DEFAULT 0,
  IsDeleted BIT NOT NULL DEFAULT 0,
  ShuffleQuestions BIT NOT NULL DEFAULT 1,
  ShuffleAnswers BIT NOT NULL DEFAULT 1,
  ExamMode VARCHAR(20) NOT NULL DEFAULT 'test'
    CHECK(ExamMode IN ('practice','test')),
  RevealAnswers BIT NOT NULL DEFAULT 0,
  CreatedBy INT NOT NULL REFERENCES Users(Id),
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
END;
IF OBJECT_ID(N'dbo.ExamQuestions',N'U') IS NULL
BEGIN
CREATE TABLE dbo.ExamQuestions(
  ExamId INT NOT NULL REFERENCES Exams(Id) ON DELETE CASCADE,
  QuestionId INT NOT NULL REFERENCES Questions(Id),
  SortOrder INT NOT NULL,
  PointValue DECIMAL(6,2) NOT NULL DEFAULT 1,
  PRIMARY KEY(ExamId, QuestionId)
);
END;
IF OBJECT_ID(N'dbo.ExamAttempts',N'U') IS NULL
BEGIN
CREATE TABLE dbo.ExamAttempts(
  Id INT IDENTITY PRIMARY KEY,
  ExamId INT NOT NULL REFERENCES Exams(Id),
  StudentId INT NULL REFERENCES Users(Id),
  GuestName NVARCHAR(120) NULL,
  GuestTokenHash CHAR(64) NULL,
  StartedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  SubmittedAt DATETIME2 NULL,
  Score DECIMAL(6,2) NULL,
  CorrectCount INT NULL,
  WrongCount INT NULL,
  UnansweredCount INT NULL,
  Status VARCHAR(20) NOT NULL DEFAULT 'in_progress'
    CHECK(Status IN ('in_progress','submitted','expired'))
);
END;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.ExamAttempts') AND name=N'UX_ExamAttempts_GuestTokenHash')
  CREATE UNIQUE INDEX UX_ExamAttempts_GuestTokenHash ON dbo.ExamAttempts(GuestTokenHash) WHERE GuestTokenHash IS NOT NULL;
IF OBJECT_ID(N'dbo.StudentAnswers',N'U') IS NULL
BEGIN
CREATE TABLE dbo.StudentAnswers(
  AttemptId INT NOT NULL REFERENCES ExamAttempts(Id) ON DELETE CASCADE,
  QuestionId INT NOT NULL REFERENCES Questions(Id),
  AnswerId INT NULL REFERENCES Answers(Id),
  UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  PRIMARY KEY(AttemptId, QuestionId)
);
END;
IF OBJECT_ID(N'dbo.StudentAnswerSelections',N'U') IS NULL
BEGIN
CREATE TABLE dbo.StudentAnswerSelections(
  AttemptId INT NOT NULL REFERENCES ExamAttempts(Id) ON DELETE CASCADE,
  QuestionId INT NOT NULL REFERENCES Questions(Id),
  AnswerId INT NOT NULL REFERENCES Answers(Id),
  UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  PRIMARY KEY(AttemptId,QuestionId,AnswerId)
);
END;
IF OBJECT_ID(N'dbo.AttemptQuestions',N'U') IS NULL
BEGIN
CREATE TABLE dbo.AttemptQuestions(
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
IF OBJECT_ID(N'dbo.AttemptAnswers',N'U') IS NULL
BEGIN
CREATE TABLE dbo.AttemptAnswers(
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
IF OBJECT_ID(N'dbo.StoredFiles',N'U') IS NULL
BEGIN
CREATE TABLE dbo.StoredFiles(
  FilePath NVARCHAR(500) NOT NULL PRIMARY KEY,
  MimeType VARCHAR(100) NOT NULL,
  Content VARBINARY(MAX) NOT NULL,
  CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
END;
GO
