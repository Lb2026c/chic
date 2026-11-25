-- 搭配列表按 user_id 过滤并按 id 倒序，之前没有索引，数据多了会全表扫描。
CREATE INDEX IF NOT EXISTS idx_outfit_user ON outfit(user_id, id);
