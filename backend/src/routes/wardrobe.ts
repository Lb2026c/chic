import { and, asc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfit } from "../db/schema.js";
import { assertOwnedImage } from "../lib/assets.js";
import { asyncHandler } from "../lib/async-handler.js";
import { AppError, badRequest, ErrorCode, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";

export const wardrobeRouter = Router();
wardrobeRouter.use(requireAuth);
wardrobeRouter.post("/items", requireTrustedOrigin);
wardrobeRouter.patch("/items/:id", requireTrustedOrigin);
wardrobeRouter.delete("/items/:id", requireTrustedOrigin);
const categories = ["top", "bottom", "dress", "outerwear", "shoes", "bag", "accessory"] as const;
const seasons = ["spring", "summer", "autumn", "winter"] as const;
const itemInput = z.object({
  category: z.enum(categories), subCategory: z.string().trim().max(48).optional(),
  colorName: z.string().trim().max(32).optional(), colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  material: z.string().trim().max(64).optional(), seasons: z.array(z.enum(seasons)).max(4).default([]),
  styleTags: z.array(z.string().trim().min(1).max(32)).max(12).default([]), brand: z.string().trim().max(64).optional(),
  purchasePrice: z.number().nonnegative().max(1_000_000).optional(), purchaseDate: z.string().date().optional(),
  imageUrl: z.string().max(64).optional(), thumbUrl: z.string().max(64).optional(),
}).strict();
const patchInput = itemInput.partial().strict();
const idParam = z.object({ id: z.coerce.number().int().positive() });
const userId = (res: import("express").Response) => (res.locals.session as Session).user.id;

wardrobeRouter.post("/items", asyncHandler(async (req, res) => {
  const data = itemInput.parse(req.body);
  const owner = userId(res);
  for (const url of [data.imageUrl, data.thumbUrl]) if (url) assertOwnedImage(owner, url);
  const row = db.insert(clothingItem).values({ ...data, userId: owner }).returning().get();
  res.status(201);
  ok(res, row);
}));

wardrobeRouter.get("/items", asyncHandler(async (req, res) => {
  const query = z.object({ category: z.enum(categories).optional(), season: z.enum(seasons).optional(), q: z.string().trim().max(64).optional(), page: z.coerce.number().int().min(1).max(10_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).strict().parse(req.query);
  const owner = userId(res);
  const conditions = [eq(clothingItem.userId, owner), eq(clothingItem.status, 1)];
  if (query.category) conditions.push(eq(clothingItem.category, query.category));
  if (query.season) conditions.push(sql`exists (select 1 from json_each(${clothingItem.seasons}) where value = ${query.season})` as never);
  if (query.q) {
    const term = query.q.toLowerCase();
    conditions.push(sql`(instr(lower(coalesce(${clothingItem.subCategory}, '')), ${term}) > 0
      or instr(lower(coalesce(${clothingItem.colorName}, '')), ${term}) > 0
      or instr(lower(coalesce(${clothingItem.material}, '')), ${term}) > 0
      or instr(lower(coalesce(${clothingItem.brand}, '')), ${term}) > 0
      or exists (select 1 from json_each(coalesce(${clothingItem.styleTags}, '[]')) where instr(lower(value), ${term}) > 0))`);
  }
  const where = and(...conditions)!;
  const rows = db.select().from(clothingItem).where(where).orderBy(asc(clothingItem.id)).limit(query.pageSize).offset((query.page - 1) * query.pageSize).all();
  const total = db.select({ count: sql<number>`count(*)` }).from(clothingItem).where(where).get()?.count ?? 0;
  ok(res, { items: rows, page: query.page, pageSize: query.pageSize, total });
}));

wardrobeRouter.get("/items/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const row = db.select().from(clothingItem).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, userId(res)), eq(clothingItem.status, 1))).get();
  if (!row) throw notFound("衣物不存在");
  ok(res, row);
}));

wardrobeRouter.patch("/items/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const patch = patchInput.parse(req.body);
  if (Object.keys(patch).length === 0) throw badRequest("至少提供一个可修改字段");
  const owner = userId(res);
  for (const url of [patch.imageUrl, patch.thumbUrl]) if (url) assertOwnedImage(owner, url);
  const row = db.update(clothingItem).set({ ...patch, updatedAt: new Date() }).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).returning().get();
  if (!row) throw notFound("衣物不存在");
  ok(res, row);
}));

wardrobeRouter.delete("/items/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const owner = userId(res);
  const row = db.select().from(clothingItem).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).get();
  if (!row) throw notFound("衣物不存在");
  const outfits = db.select().from(outfit).where(eq(outfit.userId, owner)).all();
  if (outfits.some((saved) => (saved.itemIds ?? []).includes(id))) throw new AppError(ErrorCode.STATE_CONFLICT, "衣物仍被搭配引用，请先修改或删除搭配", 409);
  db.update(clothingItem).set({ status: 0, updatedAt: new Date() }).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner))).run();
  ok(res, { id, archived: true });
}));
