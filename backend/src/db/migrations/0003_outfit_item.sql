-- 搭配与单品的关联表，并把现有搭配里的 item_ids 回填进来（只回填本人名下确实存在的衣物）。
CREATE TABLE IF NOT EXISTS `outfit_item` (
  `outfit_id` integer NOT NULL REFERENCES `outfit`(`id`) ON DELETE CASCADE,
  `item_id` integer NOT NULL REFERENCES `clothing_item`(`id`),
  `position` integer NOT NULL DEFAULT 0,
  `snapshot` text NOT NULL,
  `created_at` integer NOT NULL,
  PRIMARY KEY (`outfit_id`, `item_id`)
);
CREATE INDEX IF NOT EXISTS `idx_outfit_item_item` ON `outfit_item` (`item_id`);
INSERT OR IGNORE INTO `outfit_item` (`outfit_id`, `item_id`, `position`, `snapshot`, `created_at`)
SELECT o.`id`, c.`id`, CAST(j.`key` AS INTEGER),
  json_object('category', c.`category`, 'subCategory', c.`sub_category`, 'colorName', c.`color_name`, 'colorHex', c.`color_hex`,
    'material', c.`material`, 'brand', c.`brand`, 'imageUrl', c.`image_url`, 'thumbUrl', c.`thumb_url`),
  o.`created_at`
FROM `outfit` o,
  json_each(CASE WHEN json_valid(o.`item_ids`) THEN o.`item_ids` ELSE '[]' END) j
JOIN `clothing_item` c ON c.`id` = j.`value` AND c.`user_id` = o.`user_id`;
