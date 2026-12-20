CREATE TABLE IF NOT EXISTS waitlist (
  email TEXT PRIMARY KEY,
  interests TEXT NOT NULL DEFAULT '',
  agent TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  page TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT
);
