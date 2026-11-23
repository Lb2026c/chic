import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { and, eq } from "drizzle-orm";
import express, { Router } from "express";
import sharp, { type OutputInfo } from "sharp";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfit, uploadAsset } from "../db/schema.js";
import { env } from "../env.js";
import { assetUrl } from "../lib/assets.js";
import { asyncHandler } from "../lib/async-handler.js";
import { AppError, badRequest, ErrorCode, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";

export const assetsRouter = Router();
assetsRouter.use(requireAuth);
const idSchema = z.string().uuid();
const directory = resolve(env.UPLOAD_DIR);
let processing = 0;

function requireOwnedAsset(id: string, userId: string) {
  const asset = db.select().from(uploadAsset).where(and(eq(uploadAsset.id, id), eq(uploadAsset.userId, userId))).get();
  if (!asset) throw notFound("图片不存在");
  return asset;
}

assetsRouter.post("/", requireTrustedOrigin, express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "5mb" }), asyncHandler(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest("请上传 JPEG、PNG 或 WebP 原始图片数据");
  if (processing >= 2) throw new AppError(ErrorCode.RATE_LIMITED, "图片处理繁忙，请稍后再试", 429);
  const userId = (res.locals.session as Session).user.id;
  processing++;
  try {
    let converted: { data: Buffer; info: OutputInfo };
    try {
      const image = sharp(req.body, { limitInputPixels: 20_000_000, failOn: "warning", animated: false });
      const metadata = await image.metadata();
      if (!["jpeg", "png", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1) throw new Error("format");
      converted = await image.rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true });
    } catch { throw badRequest("图片无效、格式不支持或超过2000万像素"); }
    const id = randomUUID();
    const fileName = `${id}.jpg`;
    await mkdir(directory, { recursive: true });
    const filePath = resolve(directory, fileName);
    await writeFile(filePath, converted.data, { flag: "wx" });
    try { db.insert(uploadAsset).values({ id, userId, fileName, mimeType: "image/jpeg", byteSize: converted.data.length, width: converted.info.width, height: converted.info.height }).run(); }
    catch (error) { await unlink(filePath).catch(() => undefined); throw error; }
    res.status(201);
    ok(res, { id, url: assetUrl(id), mimeType: "image/jpeg", byteSize: converted.data.length, width: converted.info.width, height: converted.info.height });
  } finally { processing--; }
}));

assetsRouter.get("/:id", asyncHandler(async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const asset = requireOwnedAsset(id, (res.locals.session as Session).user.id);
  let data: Buffer;
  try { data = await readFile(resolve(directory, asset.fileName)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") throw notFound("图片文件不存在"); throw error; }
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.type(asset.mimeType).send(data);
}));

assetsRouter.delete("/:id", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const id = idSchema.parse(req.params.id);
  const userId = (res.locals.session as Session).user.id;
  const asset = requireOwnedAsset(id, userId);
  const url = assetUrl(id);
  const clothes = db.select().from(clothingItem).where(eq(clothingItem.userId, userId)).all();
  const outfits = db.select().from(outfit).where(eq(outfit.userId, userId)).all();
  if (clothes.some((item) => [item.imageUrl, item.thumbUrl, item.cutoutUrl, item.maskUrl].includes(url)) || outfits.some((item) => item.coverUrl === url)) {
    throw new AppError(ErrorCode.STATE_CONFLICT, "图片仍被衣物或搭配使用，请先解除引用", 409);
  }
  await unlink(resolve(directory, asset.fileName)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
  db.delete(uploadAsset).where(and(eq(uploadAsset.id, id), eq(uploadAsset.userId, userId))).run();
  ok(res, { id, deleted: true });
}));
