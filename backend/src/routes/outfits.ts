import { and, asc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfit, scene, outfitScore } from "../db/schema.js";
import { assertOwnedImage } from "../lib/assets.js";
import { asyncHandler } from "../lib/async-handler.js";
import { AppError, ErrorCode, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";

export const outfitsRouter = Router();
outfitsRouter.use(requireAuth);
const input = z.object({ name: z.string().trim().min(1).max(80).optional(), sceneId: z.number().int().positive().nullable().optional(), itemIds: z.array(z.number().int().positive()).min(1).max(20), coverUrl: z.string().max(64).nullable().optional(), visibility: z.literal(1).default(1) }).strict();
const params = z.object({ id: z.coerce.number().int().positive() });
const ownerId = (res: import("express").Response) => (res.locals.session as Session).user.id;

function assertItems(owner: string, ids: number[]) {
  if (new Set(ids).size !== ids.length) throw new AppError(ErrorCode.BAD_REQUEST, "单品 ID 不能重复", 400);
  const rows = db.select({ id: clothingItem.id }).from(clothingItem).where(and(eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).all();
  const available = new Set(rows.map((row) => row.id));
  if (ids.some((id) => !available.has(id))) throw new AppError(ErrorCode.NOT_FOUND, "衣物不存在", 404);
}
function assertScene(id: number | null | undefined) {
  if (id != null && !db.select({ id: scene.id }).from(scene).where(and(eq(scene.id, id), eq(scene.status, 1))).get()) throw notFound("场景不存在");
}

outfitsRouter.post("/", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const data = input.parse(req.body);
  const owner = ownerId(res);
  assertItems(owner, data.itemIds);
  assertScene(data.sceneId);
  if (data.coverUrl) assertOwnedImage(owner, data.coverUrl);
  const row = db.insert(outfit).values({ ...data, userId: owner, source: 1 }).returning().get();
  res.status(201);
  ok(res, row);
}));

outfitsRouter.get("/", asyncHandler(async (req, res) => {
  const query = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).strict().parse(req.query);
  const owner = ownerId(res);
  const rows = db.select().from(outfit).where(eq(outfit.userId, owner)).orderBy(asc(outfit.id)).limit(query.pageSize).offset((query.page - 1) * query.pageSize).all();
  const total = db.select({ count: sql<number>`count(*)` }).from(outfit).where(eq(outfit.userId, owner)).get()?.count ?? 0;
  ok(res, { items: rows, page: query.page, pageSize: query.pageSize, total });
}));

outfitsRouter.get("/:id", asyncHandler(async (req, res) => {
  const { id } = params.parse(req.params);
  const row = db.select().from(outfit).where(and(eq(outfit.id, id), eq(outfit.userId, ownerId(res)))).get();
  if (!row) throw notFound("搭配不存在");
  ok(res, row);
}));

outfitsRouter.patch("/:id", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const { id } = params.parse(req.params);
  const patch = input.partial().strict().parse(req.body);
  if (!Object.keys(patch).length) throw new AppError(ErrorCode.BAD_REQUEST, "至少提供一个可修改字段", 400);
  const owner = ownerId(res);
  const current = db.select().from(outfit).where(and(eq(outfit.id, id), eq(outfit.userId, owner))).get();
  if (!current) throw notFound("搭配不存在");
  const ids = patch.itemIds ?? current.itemIds ?? [];
  const sceneId = patch.sceneId ?? current.sceneId;
  assertItems(owner, ids);
  assertScene(sceneId);
  if (patch.coverUrl) assertOwnedImage(owner, patch.coverUrl);
  const row = db.update(outfit).set({ ...patch, updatedAt: new Date() }).where(and(eq(outfit.id, id), eq(outfit.userId, owner))).returning().get();
  ok(res, row);
}));

outfitsRouter.delete("/:id", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const { id } = params.parse(req.params);
  const owner = ownerId(res);
  const current = db.select({ id: outfit.id }).from(outfit).where(and(eq(outfit.id, id), eq(outfit.userId, owner))).get();
  if (!current) throw notFound("搭配不存在");
  db.transaction((tx) => {
    tx.delete(outfitScore).where(and(eq(outfitScore.outfitId, id), eq(outfitScore.userId, owner))).run();
    tx.delete(outfit).where(and(eq(outfit.id, id), eq(outfit.userId, owner))).run();
  });
  ok(res, { id, deleted: true });
}));
