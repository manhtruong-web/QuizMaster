USE QuizMasterDB;
GO

IF COL_LENGTH('dbo.Questions','Explanation') IS NULL
  ALTER TABLE dbo.Questions ADD Explanation NVARCHAR(MAX) NULL;
GO

IF COL_LENGTH('dbo.Exams','ExamMode') IS NULL
  ALTER TABLE dbo.Exams ADD ExamMode VARCHAR(20) NOT NULL
    CONSTRAINT DF_Exams_ExamMode DEFAULT 'test';
GO

IF NOT EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE name='CK_Exams_ExamMode'
) AND OBJECT_ID('dbo.Exams','U') IS NOT NULL
  ALTER TABLE dbo.Exams
  ADD CONSTRAINT CK_Exams_ExamMode CHECK(ExamMode IN ('practice','test'));
GO

IF COL_LENGTH('dbo.Exams','RevealAnswers') IS NULL
  ALTER TABLE dbo.Exams ADD RevealAnswers BIT NOT NULL
    CONSTRAINT DF_Exams_RevealAnswers DEFAULT 0;
GO

IF COL_LENGTH('dbo.ExamQuestions','PointValue') IS NULL
  ALTER TABLE dbo.ExamQuestions ADD PointValue DECIMAL(6,2) NOT NULL
    CONSTRAINT DF_ExamQuestions_PointValue DEFAULT 1;
GO
