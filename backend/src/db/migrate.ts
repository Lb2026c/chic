import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Database from "better-sqlite3";
import { env } from "../env.js";

const databasePath = resolve(env.DATABASE_URL);
const sqlite = new Database(databasePath);
sqlite.pragma("foreign_keys = ON");
sqlite.exec("CREATE TABLE IF NOT EXISTS app_migration (id TEXT PRIMARY KEY NOT NULL, applied_at INTEGER NOT NULL)");
const applied = sqlite.prepare("SELECT id FROM app_migration WHERE id = ?");
const exists = (name: string) => !!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
const transaction = sqlite.transaction(() => {
  if (!applied.get("0000_baseline")) {
    const hasUser = exists("user");
    const hasScene = exists("scene");
    if (!hasUser && !hasScene) {
      const baseline = readFileSync(resolve("drizzle/0000_baseline.sql"), "utf8").replace(/--> statement-breakpoint/g, "");
      sqlite.exec(baseline);
    } else {
      const hasBusiness = ["clothing_item", "outfit", "outfit_score"].every(exists);
      const hasAuth = ["session", "account", "verification"].every(exists);
      if (!hasUser || !hasScene || !hasBusiness || !hasAuth) {
        throw new Error("数据库包含不完整或未知的旧表结构；已停止，需先备份并人工核对后迁移");
      }
      // Existing installations already contain the pre-migration schema; never recreate their data.
    }
    sqlite.prepare("INSERT INTO app_migration(id, applied_at) VALUES (?, ?)").run("0000_baseline", Date.now());
  }
  if (!applied.get("0001_upload_asset")) {
    if (!exists("upload_asset")) sqlite.exec(readFileSync(resolve("src/db/migrations/0001_upload_asset.sql"), "utf8"));
    sqlite.prepare("INSERT INTO app_migration(id, applied_at) VALUES (?, ?)").run("0001_upload_asset", Date.now());
  }
  if (!applied.get("0002_clothing_indexes")) {
    sqlite.exec(readFileSync(resolve("src/db/migrations/0002_clothing_indexes.sql"), "utf8"));
    sqlite.prepare("INSERT INTO app_migration(id, applied_at) VALUES (?, ?)").run("0002_clothing_indexes", Date.now());
  }
  if (!applied.get("0003_outfit_item")) {
    sqlite.exec(readFileSync(resolve("src/db/migrations/0003_outfit_item.sql"), "utf8"));
    sqlite.prepare("INSERT INTO app_migration(id, applied_at) VALUES (?, ?)").run("0003_outfit_item", Date.now());
  }
  if (!applied.get("0004_features")) {
    const columns = sqlite.prepare("PRAGMA table_info(clothing_item)").all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === "laundry")) sqlite.exec("ALTER TABLE clothing_item ADD COLUMN laundry INTEGER NOT NULL DEFAULT 0");
    if (!columns.some((column) => column.name === "stored")) sqlite.exec("ALTER TABLE clothing_item ADD COLUMN stored INTEGER NOT NULL DEFAULT 0");
    sqlite.exec(readFileSync(resolve("src/db/migrations/0004_features.sql"), "utf8"));
    sqlite.prepare("INSERT INTO app_migration(id, applied_at) VALUES (?, ?)").run("0004_features", Date.now());
  }
  if (!applied.get("0005_outfit_user_index")) {
    sqlite.exec(readFileSync(resolve("src/db/migrations/0005_outfit_user_index.sql"), "utf8"));
    sqlite.prepare("INSERT INTO app_migration(id, applied_at) VALUES (?, ?)").run("0005_outfit_user_index", Date.now());
  }
  if (!applied.get("0006_user_pref")) {
    sqlite.exec(readFileSync(resolve("src/db/migrations/0006_user_pref.sql"), "utf8"));
    sqlite.prepare("INSERT INTO app_migration(id, applied_at) VALUES (?, ?)").run("0006_user_pref", Date.now());
  }
  if (!applied.get("0007_reminder")) {
    sqlite.exec(readFileSync(resolve("src/db/migrations/0007_reminder.sql"), "utf8"));
    sqlite.prepare("INSERT INTO app_migration(id, applied_at) VALUES (?, ?)").run("0007_reminder", Date.now());
  }
  if (!applied.get("0008_pref_gender")) {
    const prefColumns = sqlite.prepare("PRAGMA table_info(user_pref)").all() as Array<{ name: string }>;
    if (!prefColumns.some((column) => column.name === "gender")) sqlite.exec("ALTER TABLE user_pref ADD COLUMN gender TEXT NOT NULL DEFAULT 'any'");
    sqlite.prepare("INSERT INTO app_migration(id, applied_at) VALUES (?, ?)").run("0008_pref_gender", Date.now());
  }
  if (!applied.get("0009_safety")) {
    const itemColumns = sqlite.prepare("PRAGMA table_info(clothing_item)").all() as Array<{ name: string }>;
    if (!itemColumns.some((column) => column.name === "share_hidden")) sqlite.exec("ALTER TABLE clothing_item ADD COLUMN share_hidden INTEGER NOT NULL DEFAULT 0");
    if (!itemColumns.some((column) => column.name === "wears_since_wash")) sqlite.exec("ALTER TABLE clothing_item ADD COLUMN wears_since_wash INTEGER NOT NULL DEFAULT 0");
    sqlite.exec(readFileSync(resolve("src/db/migrations/0009_safety.sql"), "utf8"));
    sqlite.prepare("INSERT INTO app_migration(id, applied_at) VALUES (?, ?)").run("0009_safety", Date.now());
  }
});
try { transaction(); console.log("数据库迁移完成"); } finally { sqlite.close(); }
