CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room TEXT NOT NULL CHECK (room IN ('lobby','gaming','art','music','questions','off-topic')),
  username TEXT NOT NULL CHECK (length(trim(username)) BETWEEN 2 AND 20),
  session_id TEXT NOT NULL,
  message TEXT NOT NULL CHECK (length(trim(message)) BETWEEN 1 AND 320),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0,1))
);

CREATE INDEX IF NOT EXISTS idx_messages_room_id ON messages(room, id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER NOT NULL REFERENCES messages(id),
  reason TEXT NOT NULL CHECK (reason IN (
    'Bullying or harassment',
    'Personal information',
    'Spam or suspicious content',
    'Inappropriate content',
    'Something else'
  )),
  reporter_session TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0,1))
);
CREATE INDEX IF NOT EXISTS idx_reports_resolved_created ON reports(resolved, created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  session_id TEXT PRIMARY KEY,
  last_at INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS banned_sessions (
  session_id TEXT PRIMARY KEY,
  banned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
