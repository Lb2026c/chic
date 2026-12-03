-- 屏蔽、举报；登录令牌改存哈希后，清掉旧的明文令牌（用户会自动重新登录）。
-- clothing_item 的 share_hidden / wears_since_wash 两列由 migrate.ts 先判断再 ALTER，这里不重复。
CREATE TABLE IF NOT EXISTS user_block (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  blocker_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_block ON user_block(blocker_id, blocked_id);
CREATE INDEX IF NOT EXISTS idx_user_block_blocked ON user_block(blocked_id);

CREATE TABLE IF NOT EXISTS report (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  reporter_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  target_user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref_id INTEGER,
  reason TEXT NOT NULL,
  detail TEXT,
  snapshot TEXT,
  status INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_report_created ON report(created_at);
CREATE INDEX IF NOT EXISTS idx_report_reporter ON report(reporter_id, created_at);

DELETE FROM session WHERE token LIKE 'wx\_%' ESCAPE '\';
