-- Password storage & manual approval for EmDash admin users (isolated per NGO database)
CREATE TABLE IF NOT EXISTS admin_passwords (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  approved BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TEXT NOT NULL
);

-- Persistent login rate-limiting table
CREATE TABLE IF NOT EXISTS login_attempts (
  rate_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at BIGINT NOT NULL
);
