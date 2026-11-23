import { mkdir } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import Database from "better-sqlite3";
import { env } from "../env.js";

const sourcePath = resolve(env.DATABASE_URL);
const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
try {
  const backupDirectory = resolve(dirname(sourcePath), "backups");
  await mkdir(backupDirectory, { recursive: true });
  const target = join(backupDirectory, `app-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
  await source.backup(target);
  console.log(`SQLite 在线备份完成: ${target}`);
} finally { source.close(); }
