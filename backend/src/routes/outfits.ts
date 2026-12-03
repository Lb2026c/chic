import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfit, outfitItem, outfitScore, scene } from "../db/schema.js";
import { assertOwnedImage } from "../lib/assets.js";
import { asyncHandler } from "../lib/async-handler.js";
import { AppError, ErrorCode, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { assertTextSafe } from "../lib/content-check.js";
import { assertRoom } from "../lib/quota.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { buildSnapshot, snapshotChanged } from "../services/outfits.js";

export const outfitsRouter = Router();
outfitsRouter.use(requireAuth);
const input = z.object({ name: z.string().trim().min(1).max(80).optional(), sceneId: z.number().int().positive().nullable().optional(), itemIds: z.array(z.number().int().positive()).min(1).max(20), coverUrl: z.string().max(64).nullable().optional(), visibility: z.literal(1).default(1) }).strict();
const params = z.object({ id: z.coerce.number().int().positive() });
const ownerId = (res: import("express").Response) => (res.locals.session as Session).user.id;

type ClothingRow = typeof clothingItem.$inferSelect;
type OutfitRow = typeof outfit.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** 校验单品都存在、属于本人且在用，返回按 id 索引的完整行（用来生成快照）。 */
function loadOwnedItems(owner: string, ids: number[]): Map<number, ClothingRow> {
  if (new Set(ids).size !== ids.length) throw new AppError(ErrorCode.BAD_REQUEST, "单品 ID 不能重复", 400);
  const rows = db.select().from(clothingItem).where(and(inArray(clothingItem.id, ids), eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).all();
  if (rows.length !== ids.length) throw new AppError(ErrorCode.NOT_FOUND, "衣物不存在", 404);
  return new Map(rows.map((row) => [row.id, row]));
}
function assertScene(id: number | null | undefined) {
  if (id != null && !db.select({ id: scene.id }).from(scene).where(and(eq(scene.id, id), eq(scene.status, 1))).get()) throw notFound("场景不存在");
}

/**
 * 让 outfit_item 与新的单品列表一致：不在新列表里的删除；仍在的保留原快照、只更新位置；新加入的记录当前快照。
 * 必须在事务里调用。
 */
function syncItems(tx: Tx, outfitId: number, ids: number[], owned: Map<number, ClothingRow>) {
  const existing = tx.select({ itemId: outfitItem.itemId }).from(outfitItem).where(eq(outfitItem.outfitId, outfitId)).all();
  const keep = new Set(ids);
  const old = new Set(existing.map((row) => row.itemId));
  const removed = existing.map((row) => row.itemId).filter((id) => !keep.has(id));
  if (removed.length) tx.delete(outfitItem).where(and(eq(outfitItem.outfitId, outfitId), inArray(outfitItem.itemId, removed))).run();
  ids.forEach((itemId, position) => {
    if (old.has(itemId)) tx.update(outfitItem).set({ position }).where(and(eq(outfitItem.outfitId, outfitId), eq(outfitItem.itemId, itemId))).run();
    else tx.insert(outfitItem).values({ outfitId, itemId, position, snapshot: buildSnapshot(owned.get(itemId)!) }).run();
  });
}

/** 给搭配附上单品明细：位置、保存时的快照、是否已被修改/归档。一次查询取完，不逐个搭配查。 */
function withItems(rows: OutfitRow[]) {
  if (!rows.length) return [];
  const relation = db.select({ outfitId: outfitItem.outfitId, itemId: outfitItem.itemId, position: outfitItem.position, snapshot: outfitItem.snapshot, current: clothingItem })
    .from(outfitItem).leftJoin(clothingItem, eq(clothingItem.id, outfitItem.itemId))
    .where(inArray(outfitItem.outfitId, rows.map((row) => row.id))).orderBy(asc(outfitItem.outfitId), asc(outfitItem.position)).all();
  const grouped = new Map<number, { itemId: number; position: number; snapshot: typeof relation[number]["snapshot"]; changed: boolean; archived: boolean }[]>();
  for (const entry of relation) {
    const list = grouped.get(entry.outfitId) ?? [];
    list.push({ itemId: entry.itemId, position: entry.position, snapshot: entry.snapshot, changed: entry.current ? snapshotChanged(entry.snapshot, entry.current) : true, archived: entry.current ? entry.current.status === 0 : true });
    grouped.set(entry.outfitId, list);
  }
  return rows.map((row) => ({ ...row, items: grouped.get(row.id) ?? [] }));
}

outfitsRouter.post("/", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const data = input.parse(req.body);
  const owner = ownerId(res);
  await assertTextSafe(owner, [data.name]);
  assertRoom("outfits", owner);
  const owned = loadOwnedItems(owner, data.itemIds);
  assertScene(data.sceneId);
  if (data.coverUrl) assertOwnedImage(owner, data.coverUrl);
  const row = db.transaction((tx) => {
    const created = tx.insert(outfit).values({ ...data, userId: owner, source: 1 }).returning().get();
    syncItems(tx, created.id, data.itemIds, owned);
    return created;
  });
  res.status(201);
  ok(res, withItems([row])[0]);
}));

outfitsRouter.get("/", asyncHandler(async (req, res) => {
  const query = z.object({ page: z.coerce.number().int().min(1).max(10_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) }).strict().parse(req.query);
  const owner = ownerId(res);
  // 最新保存的搭配排在前面
  const rows = db.select().from(outfit).where(eq(outfit.userId, owner)).orderBy(desc(outfit.id)).limit(query.pageSize).offset((query.page - 1) * query.pageSize).all();
  const total = db.select({ count: sql<number>`count(*)` }).from(outfit).where(eq(outfit.userId, owner)).get()?.count ?? 0;
  ok(res, { items: withItems(rows), page: query.page, pageSize: query.pageSize, total });
}));

outfitsRouter.get("/:id", asyncHandler(async (req, res) => {
  const { id } = params.parse(req.params);
  const row = db.select().from(outfit).where(and(eq(outfit.id, id), eq(outfit.userId, ownerId(res)))).get();
  if (!row) throw notFound("搭配不存在");
  ok(res, withItems([row])[0]);
}));

outfitsRouter.patch("/:id", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const { id } = params.parse(req.params);
  const patch = input.partial().strict().parse(req.body);
  if (!Object.keys(patch).length) throw new AppError(ErrorCode.BAD_REQUEST, "至少提供一个可修改字段", 400);
  const owner = ownerId(res);
  await assertTextSafe(owner, [patch.name]);
  const current = db.select().from(outfit).where(and(eq(outfit.id, id), eq(outfit.userId, owner))).get();
  if (!current) throw notFound("搭配不存在");
  // 只校验这次真正修改的字段
  const owned = patch.itemIds ? loadOwnedItems(owner, patch.itemIds) : undefined;
  if (patch.sceneId !== undefined) assertScene(patch.sceneId);
  if (patch.coverUrl) assertOwnedImage(owner, patch.coverUrl);
  const row = db.transaction((tx) => {
    const updated = tx.update(outfit).set({ ...patch, updatedAt: new Date() }).where(and(eq(outfit.id, id), eq(outfit.userId, owner))).returning().get();
    if (patch.itemIds && owned) syncItems(tx, id, patch.itemIds, owned);
    return updated;
  });
  ok(res, withItems([row])[0]);
}));

outfitsRouter.delete("/:id", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const { id } = params.parse(req.params);
  const owner = ownerId(res);
  const current = db.select({ id: outfit.id }).from(outfit).where(and(eq(outfit.id, id), eq(outfit.userId, owner))).get();
  if (!current) throw notFound("搭配不存在");
  db.transaction((tx) => {
    tx.delete(outfitScore).where(and(eq(outfitScore.outfitId, id), eq(outfitScore.userId, owner))).run();
    tx.delete(outfit).where(and(eq(outfit.id, id), eq(outfit.userId, owner))).run(); // outfit_item 随之级联删除
  });
  ok(res, { id, deleted: true });
}));
