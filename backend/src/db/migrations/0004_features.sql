-- 穿着记录（体感反馈来源）、日程、共享衣橱、搭配建议。
-- clothing_item 的 laundry / stored 两列由 migrate.ts 先判断再 ALTER，这里不重复。
CREATE TABLE IF NOT EXISTS wear_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  wear_date TEXT NOT NULL,
  item_ids TEXT NOT NULL DEFAULT '[]',
  outfit_id INTEGER REFERENCES outfit(id) ON DELETE SET NULL,
  scene_code TEXT,
  temperature REAL,
  feel INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wear_user_date ON wear_log(user_id, wear_date);

CREATE TABLE IF NOT EXISTS plan (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  plan_date TEXT NOT NULL,
  title TEXT NOT NULL,
  scene_code TEXT,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_user_date ON plan(user_id, plan_date);

CREATE TABLE IF NOT EXISTS wardrobe_share (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  viewer_id TEXT REFERENCES "user"(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_share_owner ON wardrobe_share(owner_id);
CREATE INDEX IF NOT EXISTS idx_share_viewer ON wardrobe_share(viewer_id);

CREATE TABLE IF NOT EXISTS share_suggestion (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  share_id INTEGER NOT NULL REFERENCES wardrobe_share(id) ON DELETE CASCADE,
  from_user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  to_user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  item_ids TEXT NOT NULL DEFAULT '[]',
  message TEXT,
  status INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_suggestion_to ON share_suggestion(to_user_id, status);
CREATE INDEX IF NOT EXISTS idx_suggestion_share ON share_suggestion(share_id);
