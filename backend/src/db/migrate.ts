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
});
try { transaction(); console.log("数据库迁移完成"); } finally { sqlite.close(); }
