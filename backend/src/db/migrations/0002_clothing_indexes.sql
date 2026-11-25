-- 衣橱列表总是带 status 过滤，并按创建时间排序；补两个组合索引。
CREATE INDEX IF NOT EXISTS `idx_clothing_user_status_category` ON `clothing_item` (`user_id`,`status`,`category`);
CREATE INDEX IF NOT EXISTS `idx_clothing_user_status_created` ON `clothing_item` (`user_id`,`status`,`created_at`);
