import { unlinkSync } from "node:fs";
import { access, readFile, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { and, eq, inArray, lt, or } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../db/index.js";
import { clothingItem, outfit, uploadAsset } from "../db/schema.js";
import { env } from "../env.js";
import { makeCutout } from "../services/cutout.js";
import { badRequest, notFound } from "./errors.js";

export const assetUrl = (id: string) => `/api/v1/assets/${id}`;

/** 列表缩略图的最长边（像素）。2 列网格、3 倍屏下卡片约 510 像素宽，640 足够清晰。 */
export const THUMB_SIZE = 640;

export function assetIdFromUrl(url: string): string | undefined {
  const uuidOnly = /^\/api\/v1\/assets\/([0-9a-f-]{36})$/.exec(url);
  if (uuidOnly) return uuidOnly[1];
  const legacyOwnerPath = /^\/api\/v1\/assets\/[^/]+\/([0-9a-f-]{36})$/.exec(url);
  return legacyOwnerPath?.[1];
}

export function assertOwnedImage(userId: string, url: string): void {
  const id = assetIdFromUrl(url);
  if (!id) throw badRequest("图片必须使用本人上传后返回的资产地址");
  const asset = db.select().from(uploadAsset).where(and(eq(uploadAsset.id, id), eq(uploadAsset.userId, userId))).get();
  if (!asset) throw notFound("图片不存在");
}

// ---- 缩略图 ----

/** `<id>.jpg` 对应的缩略图文件名是 `<id>.thumb.jpg`，不需要额外的数据库字段。 */
export const thumbFileName = (fileName: string) => fileName.replace(/\.jpg$/, ".thumb.jpg");

export function makeThumbnail(source: Buffer): Promise<Buffer> {
  // 上传时原图已经去掉了 EXIF 并按方向旋转过，这里不需要再 rotate
  return sharp(source).resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
}

const thumbJobs = new Map<string, Promise<string>>();
/** 返回缩略图的磁盘路径；旧图片没有缩略图时按需生成并保存，同一张图并发请求只生成一次。 */
export function ensureThumbnail(fileName: string): Promise<string> {
  const target = resolve(env.UPLOAD_DIR, thumbFileName(fileName));
  const running = thumbJobs.get(target);
  if (running) return running;
  const job = (async () => {
    try { await access(target); return target; } catch { /* 还没有，继续生成 */ }
    let source: Buffer;
    try { source = await readFile(resolve(env.UPLOAD_DIR, fileName)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") throw notFound("图片文件不存在"); throw error; }
    await writeFile(target, await makeThumbnail(source));
    return target;
  })().finally(() => thumbJobs.delete(target));
  thumbJobs.set(target, job);
  return job;
}

// ---- 抠图 ----

/** 抠图 `<id>.cut.png`；抠不出来时留一个空的 `<id>.cut.none` 记号，下次不再重复计算。 */
export const cutoutFileName = (fileName: string) => fileName.replace(/\.jpg$/, ".cut.png");
const noCutoutFileName = (fileName: string) => fileName.replace(/\.jpg$/, ".cut.none");

const cutoutJobs = new Map<string, Promise<string | null>>();
/** 返回抠图的磁盘路径；这张图抠不出来返回 null。按需生成并缓存，同一张图并发请求只算一次。 */
export function ensureCutout(fileName: string): Promise<string | null> {
  const target = resolve(env.UPLOAD_DIR, cutoutFileName(fileName));
  const marker = resolve(env.UPLOAD_DIR, noCutoutFileName(fileName));
  const running = cutoutJobs.get(target);
  if (running) return running;
  const job = (async () => {
    try { await access(target); return target; } catch { /* 还没有 */ }
    try { await access(marker); return null; } catch { /* 也没算过 */ }
    let source: Buffer;
    try { source = await readFile(resolve(env.UPLOAD_DIR, fileName)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") throw notFound("图片文件不存在"); throw error; }
    const result = await makeCutout(source);
    if (!result) { await writeFile(marker, ""); return null; }
    await writeFile(target, result);
    return target;
  })().finally(() => cutoutJobs.delete(target));
  cutoutJobs.set(target, job);
  return job;
}

/** 删除原图和缩略图。缩略图删不掉不算错；原图文件已不存在也不算错，其他错误抛出。 */
export async function removeAssetFiles(fileName: string): Promise<void> {
  await unlink(resolve(env.UPLOAD_DIR, thumbFileName(fileName))).catch(() => undefined);
  await unlink(resolve(env.UPLOAD_DIR, cutoutFileName(fileName))).catch(() => undefined);
  await unlink(resolve(env.UPLOAD_DIR, noCutoutFileName(fileName))).catch(() => undefined);
  await unlink(resolve(env.UPLOAD_DIR, fileName)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
}

export function removeAssetFilesSync(fileName: string): void {
  try { unlinkSync(resolve(env.UPLOAD_DIR, thumbFileName(fileName))); } catch { /* 缩略图可以按需重建 */ }
  try { unlinkSync(resolve(env.UPLOAD_DIR, cutoutFileName(fileName))); } catch { /* 抠图可以按需重建 */ }
  try { unlinkSync(resolve(env.UPLOAD_DIR, noCutoutFileName(fileName))); } catch { /* 记号可以按需重建 */ }
  try { unlinkSync(resolve(env.UPLOAD_DIR, fileName)); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

// ---- 引用与回收 ----

/**
 * 衣物被永久删除后，若图片已不再被本人的任何衣物或搭配引用，就删除文件和资产记录。
 * 仍被引用、不是本系统资产、文件已丢失都视为正常情况，不抛错（删除衣物本身不应因清理图片而失败）。
 */
export function releaseAssetIfUnused(userId: string, url: string | null | undefined): void {
  if (!url) return;
  const id = assetIdFromUrl(url);
  if (!id) return;
  const urls = [...new Set([url, assetUrl(id)])];
  try {
    db.transaction(() => {
      const usedByClothing = db.select({ id: clothingItem.id }).from(clothingItem).where(and(
        eq(clothingItem.userId, userId),
        or(inArray(clothingItem.imageUrl, urls), inArray(clothingItem.thumbUrl, urls), inArray(clothingItem.cutoutUrl, urls), inArray(clothingItem.maskUrl, urls)),
      )).get();
      if (usedByClothing) return;
      const usedByOutfit = db.select({ id: outfit.id }).from(outfit).where(and(eq(outfit.userId, userId), inArray(outfit.coverUrl, urls))).get();
      if (usedByOutfit) return;
      const asset = db.select().from(uploadAsset).where(and(eq(uploadAsset.id, id), eq(uploadAsset.userId, userId))).get();
      if (!asset) return;
      db.delete(uploadAsset).where(and(eq(uploadAsset.id, id), eq(uploadAsset.userId, userId))).run();
      removeAssetFilesSync(asset.fileName);
    });
  } catch { /* 文件删不掉就保留记录，留给定时清理重试 */ }
}

export interface OrphanCleanupResult { checked: number; removed: string[]; failedFiles: string[]; dryRun: boolean }

/**
 * 清理「上传了但从未被引用」的图片：创建超过 olderThanMs、且没有任何衣物（含已归档）或搭配引用。
 * 判断引用和删除数据库记录在同一个同步块里完成，中间不会插入别的请求；之后再删文件。
 */
export async function cleanupOrphanAssets({ olderThanMs, dryRun = false }: { olderThanMs: number; dryRun?: boolean }): Promise<OrphanCleanupResult> {
  const cutoff = new Date(Date.now() - olderThanMs);
  const referenced = new Set<string>();
  const remember = (url: string | null) => { const id = url ? assetIdFromUrl(url) : undefined; if (id) referenced.add(id); };
  const orphans = (() => {
    const candidates = db.select().from(uploadAsset).where(lt(uploadAsset.createdAt, cutoff)).all();
    if (!candidates.length) return { checked: 0, rows: [] as typeof candidates };
    for (const row of db.select({ a: clothingItem.imageUrl, b: clothingItem.thumbUrl, c: clothingItem.cutoutUrl, d: clothingItem.maskUrl }).from(clothingItem).all()) {
      remember(row.a); remember(row.b); remember(row.c); remember(row.d);
    }
    for (const row of db.select({ cover: outfit.coverUrl }).from(outfit).all()) remember(row.cover);
    const rows = candidates.filter((asset) => !referenced.has(asset.id));
    if (!dryRun) for (const asset of rows) db.delete(uploadAsset).where(eq(uploadAsset.id, asset.id)).run();
    return { checked: candidates.length, rows };
  })();
  const failedFiles: string[] = [];
  if (!dryRun) {
    for (const asset of orphans.rows) {
      try { await removeAssetFiles(asset.fileName); } catch { failedFiles.push(asset.fileName); }
    }
  }
  return { checked: orphans.checked, removed: orphans.rows.map((asset) => asset.id), failedFiles, dryRun };
}
