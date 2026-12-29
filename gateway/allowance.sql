CREATE TABLE draft_allowance (
  month TEXT PRIMARY KEY,
  valid_until INTEGER NOT NULL,
  remaining INTEGER NOT NULL CHECK (remaining BETWEEN 0 AND 400),
  last_call INTEGER NOT NULL DEFAULT 0,
  suspended INTEGER NOT NULL DEFAULT 0 CHECK (suspended IN (0, 1))
);
