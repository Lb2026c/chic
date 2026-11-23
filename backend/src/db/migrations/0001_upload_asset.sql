CREATE TABLE IF NOT EXISTS `upload_asset` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `file_name` text NOT NULL UNIQUE,
  `mime_type` text NOT NULL,
  `byte_size` integer NOT NULL,
  `width` integer NOT NULL,
  `height` integer NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS `idx_asset_user_created` ON `upload_asset` (`user_id`,`created_at`);
