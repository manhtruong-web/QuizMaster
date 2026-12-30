-- Add anonymous exam attempt identity without changing existing attempts.
ALTER TABLE examattempts ALTER COLUMN studentid DROP NOT NULL;
ALTER TABLE examattempts ADD COLUMN IF NOT EXISTS guestname varchar(120);
ALTER TABLE examattempts ADD COLUMN IF NOT EXISTS guesttokenhash char(64);
CREATE UNIQUE INDEX IF NOT EXISTS ux_examattempts_guesttokenhash
  ON examattempts(guesttokenhash) WHERE guesttokenhash IS NOT NULL;
