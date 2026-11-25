import { randomInt } from "node:crypto";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfit, outfitItem, shareSuggestion, user, wardrobeShare } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { AppError, ErrorCode, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { buildSnapshot } from "../services/outfits.js";

export const shareRouter = Router();
shareRouter.use(requireAuth);
shareRouter.post("*", requireTrustedOrigin);
shareRouter.delete("*", requireTrustedOrigin);
const me = (res: import("express").Response) => (res.locals.session as Session).user.id;
const idParam = z.object({ id: z.coerce.number().int().positive() });
const INVITE_TTL = 7 * 86_400_000;
const MAX_VIEWERS = 5;
const MAX_PENDING_SUGGESTIONS = 20;
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const makeCode = () => Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join("");
const conflict = (message: string, status = 409) => new AppError(ErrorCode.STATE_CONFLICT, message, status);

// 游客账号的昵称是系统自动生成的 "Anonymous"，对别人显示成「游客」
function nameOf(id: string): string {
  const row = db.select({ name: user.name, anonymous: user.isAnonymous }).from(user).where(eq(user.id, id)).get();
  if (!row) return "好友";
  return row.anonymous ? "游客" : row.name || "好友";
}
function briefOf(row: typeof clothingItem.$inferSelect) {
  return { id: row.id, category: row.category, name: row.subCategory || row.category, subCategory: row.subCategory, colorName: row.colorName, colorHex: row.colorHex, seasons: row.seasons ?? [], thumbUrl: row.thumbUrl, imageUrl: row.imageUrl };
}
function viewerShare(shareId: number, viewer: string) {
  const row = db.select().from(wardrobeShare).where(and(eq(wardrobeShare.id, shareId), eq(wardrobeShare.viewerId, viewer))).get();
  if (!row) throw notFound("没有这个共享衣橱");
  return row;
}

// 概览：我生成的邀请码、正在看我衣橱的人、我正在看的衣橱
shareRouter.get("/", asyncHandler(async (_req, res) => {
  const self = me(res);
  const now = Date.now();
  const owned = db.select().from(wardrobeShare).where(eq(wardrobeShare.ownerId, self)).all();
  const pending = owned.find((row) => row.viewerId === null && row.expiresAt > now);
  const received = db.select({ n: sql<number>`count(*)` }).from(shareSuggestion).where(and(eq(shareSuggestion.toUserId, self), eq(shareSuggestion.status, 0))).get()?.n ?? 0;
  ok(res, {
    pending: pending ? { code: pending.code, expiresAt: pending.expiresAt } : null,
    viewers: owned.filter((row) => row.viewerId).map((row) => ({ id: row.id, name: nameOf(row.viewerId as string) })),
    following: db.select().from(wardrobeShare).where(eq(wardrobeShare.viewerId, self)).all().map((row) => ({ id: row.id, name: nameOf(row.ownerId) })),
    unreadSuggestions: received,
  });
}));

shareRouter.post("/invite", asyncHandler(async (_req, res) => {
  const self = me(res);
  const viewers = db.select({ n: sql<number>`count(*)` }).from(wardrobeShare).where(and(eq(wardrobeShare.ownerId, self), sql`${wardrobeShare.viewerId} is not null`)).get()?.n ?? 0;
  if (viewers >= MAX_VIEWERS) throw conflict(`最多邀请 ${MAX_VIEWERS} 位`);
  db.delete(wardrobeShare).where(and(eq(wardrobeShare.ownerId, self), isNull(wardrobeShare.viewerId))).run();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const row = db.insert(wardrobeShare).values({ ownerId: self, code: makeCode(), expiresAt: Date.now() + INVITE_TTL }).returning().get();
      res.status(201);
      ok(res, { code: row.code, expiresAt: row.expiresAt });
      return;
    } catch (error) { if (!(error instanceof Error && /UNIQUE/i.test(error.message))) throw error; }
  }
  throw conflict("邀请码生成失败，请重试", 500);
}));

shareRouter.post("/join", asyncHandler(async (req, res) => {
  const { code } = z.object({ code: z.string().trim().min(4).max(12) }).strict().parse(req.body);
  const self = me(res);
  const row = db.select().from(wardrobeShare).where(eq(wardrobeShare.code, code.toUpperCase())).get();
  if (!row || row.viewerId !== null || row.expiresAt < Date.now()) throw notFound("邀请码无效或已过期");
  if (row.ownerId === self) throw conflict("不能加入自己的衣橱", 400);
  const already = db.select({ id: wardrobeShare.id }).from(wardrobeShare).where(and(eq(wardrobeShare.ownerId, row.ownerId), eq(wardrobeShare.viewerId, self))).get();
  if (already) throw conflict("你已经在查看这个衣橱了");
  db.update(wardrobeShare).set({ viewerId: self }).where(and(eq(wardrobeShare.id, row.id), isNull(wardrobeShare.viewerId))).run();
  res.status(201);
  ok(res, { id: row.id, name: nameOf(row.ownerId) });
}));

// ---- 搭配建议（放在 /:id 之前，避免被当成 id）----
shareRouter.get("/suggestions", asyncHandler(async (req, res) => {
  const { box } = z.object({ box: z.enum(["inbox", "sent"]).default("inbox") }).strict().parse(req.query);
  const self = me(res);
  const rows = db.select().from(shareSuggestion).where(eq(box === "inbox" ? shareSuggestion.toUserId : shareSuggestion.fromUserId, self)).orderBy(desc(shareSuggestion.createdAt)).limit(50).all();
  const allIds = [...new Set(rows.flatMap((row) => row.itemIds ?? []))];
  const items = allIds.length ? new Map(db.select().from(clothingItem).where(inArray(clothingItem.id, allIds)).all().map((row) => [row.id, briefOf(row)])) : new Map<number, ReturnType<typeof briefOf>>();
  ok(res, rows.map((row) => ({
    id: row.id, message: row.message, status: row.status, createdAt: row.createdAt,
    fromName: nameOf(row.fromUserId), toName: nameOf(row.toUserId),
    items: (row.itemIds ?? []).map((id) => items.get(id)).filter((item): item is ReturnType<typeof briefOf> => !!item),
  })));
}));

shareRouter.post("/suggestions/:id/accept", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const self = me(res);
  const suggestion = db.select().from(shareSuggestion).where(and(eq(shareSuggestion.id, id), eq(shareSuggestion.toUserId, self))).get();
  if (!suggestion) throw notFound("建议不存在");
  if (suggestion.status === 1) throw conflict("这条建议已经收下了");
  const ids = suggestion.itemIds ?? [];
  const rows = ids.length ? db.select().from(clothingItem).where(and(inArray(clothingItem.id, ids), eq(clothingItem.userId, self), eq(clothingItem.status, 1))).all() : [];
  if (rows.length !== ids.length) throw conflict("建议里有衣物已经不在衣橱里了，没法收下");
  const byId = new Map(rows.map((row) => [row.id, row]));
  const created = db.transaction((tx) => {
    const name = `${nameOf(suggestion.fromUserId)}的搭配建议`.slice(0, 80);
    const row = tx.insert(outfit).values({ userId: self, name, itemIds: ids }).returning().get();
    ids.forEach((itemId, position) => tx.insert(outfitItem).values({ outfitId: row.id, itemId, position, snapshot: buildSnapshot(byId.get(itemId) as typeof clothingItem.$inferSelect) }).run());
    tx.update(shareSuggestion).set({ status: 1 }).where(eq(shareSuggestion.id, id)).run();
    return row;
  });
  res.status(201);
  ok(res, { outfitId: created.id });
}));

shareRouter.delete("/suggestions/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const self = me(res);
  const row = db.delete(shareSuggestion).where(and(eq(shareSuggestion.id, id), or(eq(shareSuggestion.toUserId, self), eq(shareSuggestion.fromUserId, self)))).returning({ id: shareSuggestion.id }).get();
  if (!row) throw notFound("建议不存在");
  ok(res, { id, deleted: true });
}));

// ---- 某个共享衣橱 ----
shareRouter.get("/:id/items", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const share = viewerShare(id, me(res));
  const rows = db.select().from(clothingItem).where(and(eq(clothingItem.userId, share.ownerId), eq(clothingItem.status, 1))).orderBy(desc(clothingItem.createdAt), desc(clothingItem.id)).limit(200).all();
  ok(res, { owner: nameOf(share.ownerId), items: rows.map(briefOf) });
}));

shareRouter.post("/:id/suggestions", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const data = z.object({ itemIds: z.array(z.number().int().positive()).min(1).max(8), message: z.string().trim().max(80).optional() }).strict().parse(req.body);
  const self = me(res);
  const share = viewerShare(id, self);
  const ids = [...new Set(data.itemIds)];
  const owned = db.select({ id: clothingItem.id }).from(clothingItem).where(and(inArray(clothingItem.id, ids), eq(clothingItem.userId, share.ownerId), eq(clothingItem.status, 1))).all();
  if (owned.length !== ids.length) throw notFound("衣物不存在");
  const pending = db.select({ n: sql<number>`count(*)` }).from(shareSuggestion).where(and(eq(shareSuggestion.shareId, id), eq(shareSuggestion.fromUserId, self), eq(shareSuggestion.status, 0))).get()?.n ?? 0;
  if (pending >= MAX_PENDING_SUGGESTIONS) throw conflict("对方还有很多建议没看，过会儿再发吧");
  const row = db.insert(shareSuggestion).values({ shareId: id, fromUserId: self, toUserId: share.ownerId, itemIds: ids, message: data.message || null }).returning().get();
  res.status(201);
  ok(res, { id: row.id });
}));

// owner 可以移除某个查看者，查看者可以退出；邀请码没人用时 owner 也可以直接撤销
shareRouter.delete("/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const self = me(res);
  const row = db.delete(wardrobeShare).where(and(eq(wardrobeShare.id, id), or(eq(wardrobeShare.ownerId, self), eq(wardrobeShare.viewerId, self)))).returning({ id: wardrobeShare.id }).get();
  if (!row) throw notFound("共享不存在");
  ok(res, { id, deleted: true });
}));
