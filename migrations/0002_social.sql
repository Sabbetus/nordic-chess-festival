-- Daily social media posts (see docs/social-setup.md). Apply once:  npx wrangler d1 migrations apply DB --remote
-- or paste into the D1 console in the Cloudflare dashboard.

-- Long-lived access tokens that the Worker obtained itself (Facebook page, Threads) and their details.
CREATE TABLE social_tokens (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at TEXT,
  updated_at TEXT NOT NULL
);

-- Settings and progress: mode (off / dry / live), channels, next_index, last_run_date.
CREATE TABLE social_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- One row per attempt, per channel.
CREATE TABLE social_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  slug TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT
);
