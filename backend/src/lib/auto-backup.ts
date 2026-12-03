import { copyFile, mkdir, readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import Database from "better-sqlite3";

// 每天一次自动备份：数据库（保留最近 N 份）+ 图片目录镜像。
// 数据库用 SQLite 自带的在线备份，后端运行中也安全。
// 图片按文件名是不会变的（UUID），所以只复制还没有的；缩略图能重新生成，不备份。
// 镜像里只删「备份数据库里已经没有记录」的文件：这样账号删除会同步到镜像，而图片目录意外丢失时镜像不会被一起清空。

export const AUTO_PREFIX = "auto-";
const autoName = (at: Date) => `${AUTO_PREFIX}${at.toISOString().replace(/[:.]/g, "-")}.db`;
const isAuto = (name: string) => name.startsWith(AUTO_PREFIX) && name.endsWith(".db");

export interface BackupOptions {
  databasePath: string;
  uploadDir: string;
  backupDir: string;
  keep?: number;
  now?: Date;
  /** 距离上一次自动备份不足这么久就不重复做（默认 20 小时）；传 0 强制执行 */
  minIntervalMs?: number;
}
export interface BackupResult {
  skipped: boolean;
  database?: string;
  removedOld: number;
  copied: number;
  removedFromMirror: number;
}

export async function listAutoBackups(backupDir: string): Promise<string[]> {
  try { return (await readdir(backupDir)).filter(isAuto).sort(); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
}

export async function runAutoBackup(options: BackupOptions): Promise<BackupResult> {
  const { databasePath, uploadDir, backupDir } = options;
  const keep = Math.max(1, options.keep ?? 7);
  const now = options.now ?? new Date();
  const minInterval = options.minIntervalMs ?? 20 * 3_600_000;
  await mkdir(backupDir, { recursive: true });

  const existing = await listAutoBackups(backupDir);
  const last = existing.at(-1);
  if (last && minInterval > 0) {
    const age = now.getTime() - (await stat(join(backupDir, last))).mtimeMs;
    if (age >= 0 && age < minInterval) return { skipped: true, removedOld: 0, copied: 0, removedFromMirror: 0 };
  }

  const target = join(backupDir, autoName(now));
  const source = new Database(databasePath, { readonly: true, fileMustExist: true });
  try { await source.backup(target); } finally { source.close(); }
  const snapshot = new Database(target, { readonly: true, fileMustExist: true });
  let knownFiles: Set<string>;
  try {
    knownFiles = new Set((snapshot.prepare("select file_name from upload_asset").all() as Array<{ file_name: string }>).map((row) => row.file_name));
  } finally { snapshot.close(); }

  const all = await listAutoBackups(backupDir);
  const stale = all.slice(0, Math.max(0, all.length - keep));
  for (const name of stale) await unlink(join(backupDir, name)).catch(() => undefined);

  const mirror = join(backupDir, "uploads");
  await mkdir(mirror, { recursive: true });
  let sourceFiles: string[] = [];
  try { sourceFiles = (await readdir(uploadDir)).filter((name) => name.endsWith(".jpg") && !name.endsWith(".thumb.jpg")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const mirrored = new Set((await readdir(mirror)).filter((name) => name.endsWith(".jpg")));
  let copied = 0;
  const copiedFiles = new Set<string>();
  for (const name of sourceFiles) {
    if (mirrored.has(name)) continue;
    await copyFile(join(uploadDir, name), join(mirror, name));
    mirrored.add(name);
    copiedFiles.add(name);
    copied++;
  }
  let removedFromMirror = 0;
  for (const name of mirrored) {
    if (knownFiles.has(name) || copiedFiles.has(name)) continue;
    await unlink(join(mirror, name)).catch(() => undefined);
    removedFromMirror++;
  }
  return { skipped: false, database: target, removedOld: stale.length, copied, removedFromMirror };
}
