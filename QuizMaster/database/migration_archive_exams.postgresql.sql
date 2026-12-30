-- Keep exam attempts and review history when a teacher removes an exam.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS isdeleted boolean NOT NULL DEFAULT false;
