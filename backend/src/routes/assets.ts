import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { and, eq, or } from "drizzle-orm";
import express, { Router } from "express";
import sharp, { type OutputInfo } from "sharp";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfit, uploadAsset, wardrobeShare } from "../db/schema.js";
import { env } from "../env.js";
import { assetUrl, ensureCutout, ensureThumbnail, makeThumbnail, removeAssetFiles, removeAssetFilesSync, thumbFileName } from "../lib/assets.js";
import { asyncHandler } from "../lib/async-handler.js";
import { AppError, badRequest, ErrorCode, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { assertImageSafe } from "../lib/content-check.js";
import { assertAssetBytes, assertRoom } from "../lib/quota.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { dominantColor, type DominantColor } from "../services/palette.js";

export const assetsRouter = Router();
assetsRouter.use(requireAuth);
const idSchema = z.string().uuid();
const directory = resolve(env.UPLOAD_DIR);

// 图片处理最多同时 2 张，其余排队（最多等 8 张），队列满才返回 429。
const MAX_PARALLEL = 2;
const MAX_WAITING = 8;
let active = 0;
const waiting: Array<() => void> = [];
async function acquireSlot(): Promise<void> {
  if (active < MAX_PARALLEL) { active++; return; }
  if (waiting.length >= MAX_WAITING) throw new AppError(ErrorCode.RATE_LIMITED, "图片处理繁忙，请稍后再试", 429);
  await new Promise<void>((resolveSlot) => waiting.push(resolveSlot));
}
function releaseSlot(): void {
  const next = waiting.shift();
  if (next) next(); // 名额直接交给下一个等待者，active 不变
  else active--;
}

// 读取：本人的图片，或共享衣橱里对方（owner）的图片。写入/删除仍只认本人。
// 共享的查看者要更严：只能看缩略图（原图可能拍到家里的背景），而且只能是对方“没设为不共享”的在用衣物的照片。
function requireReadableAsset(id: string, userId: string, size: "thumb" | "original" | "cutout") {
  const asset = db.select().from(uploadAsset).where(eq(uploadAsset.id, id)).get();
  if (!asset) throw notFound("图片不存在");
  if (asset.userId === userId) return asset;
  const shared = db.select({ id: wardrobeShare.id }).from(wardrobeShare).where(and(eq(wardrobeShare.ownerId, asset.userId), eq(wardrobeShare.viewerId, userId))).get();
  if (!shared || size !== "thumb") throw notFound("图片不存在");
  const url = assetUrl(id);
  const visible = db.select({ id: clothingItem.id }).from(clothingItem).where(and(
    eq(clothingItem.userId, asset.userId), eq(clothingItem.status, 1), eq(clothingItem.shareHidden, false),
    or(eq(clothingItem.imageUrl, url), eq(clothingItem.thumbUrl, url)),
  )).get();
  if (!visible) throw notFound("图片不存在");
  return asset;
}

function requireOwnedAsset(id: string, userId: string) {
  const asset = db.select().from(uploadAsset).where(and(eq(uploadAsset.id, id), eq(uploadAsset.userId, userId))).get();
  if (!asset) throw notFound("图片不存在");
  return asset;
}

assetsRouter.post("/", requireTrustedOrigin, express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "5mb" }), asyncHandler(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest("请上传 JPEG、PNG 或 WebP 原始图片数据");
  const userId = (res.locals.session as Session).user.id;
  assertRoom("assets", userId);
  await acquireSlot();
  try {
    let converted: { data: Buffer; info: OutputInfo };
    try {
      const image = sharp(req.body, { limitInputPixels: 20_000_000, failOn: "warning", animated: false });
      const metadata = await image.metadata();
      if (!["jpeg", "png", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1) throw new Error("format");
      converted = await image.rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true });
    } catch { throw badRequest("图片无效、格式不支持或超过2000万像素"); }
    assertAssetBytes(userId, converted.data.length);
    // 先过内容安全检测，有风险就拒绝，不落盘
    await assertImageSafe(converted.data);
    const thumbnail = await makeThumbnail(converted.data);
    // 顺带猜一下主色，只是建议，猜不出来不影响上传
    let color: DominantColor | null = null;
    try {
      const sample = await sharp(converted.data).resize({ width: 48, height: 48, fit: "inside" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      color = dominantColor(sample.data, sample.info.width, sample.info.height, sample.info.channels);
    } catch { color = null; }
    const id = randomUUID();
    const fileName = `${id}.jpg`;
    await mkdir(directory, { recursive: true });
    try {
      await writeFile(resolve(directory, fileName), converted.data, { flag: "wx" });
      await writeFile(resolve(directory, thumbFileName(fileName)), thumbnail, { flag: "wx" });
      db.insert(uploadAsset).values({ id, userId, fileName, mimeType: "image/jpeg", byteSize: converted.data.length, width: converted.info.width, height: converted.info.height }).run();
    } catch (error) { await removeAssetFiles(fileName).catch(() => undefined); throw error; }
    res.status(201);
    ok(res, { id, url: assetUrl(id), mimeType: "image/jpeg", byteSize: converted.data.length, width: converted.info.width, height: converted.info.height, colorName: color?.name ?? null, colorHex: color?.hex ?? null });
  } finally { releaseSlot(); }
}));

// 图片内容按 id 固定不变，所以可以缓存：浏览器 1 小时内不再请求，之后用 ETag 校验。
// Vary: Cookie 保证换账号后不会拿到上一个账号缓存的图片；private 禁止共享缓存/CDN 保存。
const CACHE_CONTROL = "private, max-age=3600";
const imageQuery = z.object({ size: z.enum(["thumb", "original", "cutout"]).default("original") }).strict();

assetsRouter.get("/:id", asyncHandler(async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const { size } = imageQuery.parse(req.query);
  const asset = requireReadableAsset(id, (res.locals.session as Session).user.id, size);
  const etag = `"${id}-${size}"`;
  res.setHeader("Cache-Control", CACHE_CONTROL);
  res.setHeader("ETag", etag);
  res.setHeader("Vary", "Cookie, Authorization");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const requested = (req.get("if-none-match") ?? "").split(",").map((value) => value.trim().replace(/^W\//, ""));
  if (requested.includes(etag)) { res.status(304).end(); return; }

  let path: string;
  let contentType = asset.mimeType;
  if (size === "cutout") {
    // 抠图要读原图再逐像素计算，占 CPU，和上传共用同一个并发名额
    await acquireSlot();
    let cut: string | null;
    try { cut = await ensureCutout(asset.fileName); } finally { releaseSlot(); }
    // 背景太复杂、或衣服和背景颜色太接近时抠不出来：返回 404，前端回退到原图
    if (!cut) { res.removeHeader("Cache-Control"); res.removeHeader("ETag"); throw notFound("这张照片没法自动抠图"); }
    path = cut; contentType = "image/png";
  } else path = size === "thumb" ? await ensureThumbnail(asset.fileName) : resolve(directory, asset.fileName);
  let bytes: number;
  try { bytes = (await stat(path)).size; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") throw notFound("图片文件不存在"); throw error; }
  res.type(contentType);
  res.setHeader("Content-Length", String(bytes));
  try { await pipeline(createReadStream(path), res); }
  catch (error) {
    // 响应头已发出后出错（多半是客户端中途断开）：不能再改状态码，直接断开
    if (!res.headersSent) throw error;
    res.destroy();
  }
}));

assetsRouter.delete("/:id", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const userId = (res.locals.session as Session).user.id;
  const asset = requireOwnedAsset(id, userId);
  const url = assetUrl(id);
  db.transaction(() => {
    const clothes = db.select().from(clothingItem).where(eq(clothingItem.userId, userId)).all();
    const outfits = db.select().from(outfit).where(eq(outfit.userId, userId)).all();
    if (clothes.some((item) => [item.imageUrl, item.thumbUrl, item.cutoutUrl, item.maskUrl].includes(url)) || outfits.some((item) => item.coverUrl === url)) {
      throw new AppError(ErrorCode.STATE_CONFLICT, "图片仍被衣物或搭配使用，请先解除引用", 409);
    }
    db.delete(uploadAsset).where(and(eq(uploadAsset.id, id), eq(uploadAsset.userId, userId))).run();
    removeAssetFilesSync(asset.fileName);
  });
  ok(res, { id, deleted: true });
}));
