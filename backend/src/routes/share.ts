import { randomInt } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfit, outfitItem, report, shareSuggestion, user, userBlock, wardrobeShare } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { AppError, ErrorCode, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { assertTextSafe } from "../lib/content-check.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { MAX_BLOCKS, MAX_REPORTS_PER_DAY, REPORT_REASONS, createAttemptLimiter } from "../services/moderation.js";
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

// 邀请码只有 6 位：按用户记“填错”的次数，15 分钟内错 10 次就先拦住（换 IP 也没用）
const joinGuard = createAttemptLimiter(10, 15 * 60_000);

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
/** 我参与的某个共享（不管是邀请方还是查看方），以及对方是谁 */
function counterpart(shareId: number, self: string): { other: string } {
  const row = db.select().from(wardrobeShare).where(and(eq(wardrobeShare.id, shareId), or(eq(wardrobeShare.ownerId, self), eq(wardrobeShare.viewerId, self)))).get();
  if (!row || !row.viewerId) throw notFound("共享不存在");
  return { other: row.ownerId === self ? row.viewerId : row.ownerId };
}

// ---- 屏蔽 ----
/** 任何一方屏蔽了另一方，都算屏蔽 */
function isBlocked(a: string, b: string): boolean {
  return !!db.select({ id: userBlock.id }).from(userBlock)
    .where(or(and(eq(userBlock.blockerId, a), eq(userBlock.blockedId, b)), and(eq(userBlock.blockerId, b), eq(userBlock.blockedId, a)))).get();
}
/** 屏蔽对方：记下来，并立刻拆掉两人之间所有的共享和建议 */
function blockUser(blocker: string, target: string): void {
  if (blocker === target) throw conflict("不能屏蔽自己", 400);
  const count = db.select({ n: sql<number>`count(*)` }).from(userBlock).where(eq(userBlock.blockerId, blocker)).get()?.n ?? 0;
  if (count >= MAX_BLOCKS) throw conflict(`最多屏蔽 ${MAX_BLOCKS} 个人`);
  db.transaction((tx) => {
    tx.insert(userBlock).values({ blockerId: blocker, blockedId: target }).onConflictDoNothing().run();
    tx.delete(wardrobeShare).where(or(
      and(eq(wardrobeShare.ownerId, blocker), eq(wardrobeShare.viewerId, target)),
      and(eq(wardrobeShare.ownerId, target), eq(wardrobeShare.viewerId, blocker)),
    )).run();
    tx.delete(shareSuggestion).where(or(
      and(eq(shareSuggestion.fromUserId, blocker), eq(shareSuggestion.toUserId, target)),
      and(eq(shareSuggestion.fromUserId, target), eq(shareSuggestion.toUserId, blocker)),
    )).run();
  });
}

// ---- 举报 ----
const reportInput = z.object({
  reason: z.enum(REPORT_REASONS),
  detail: z.string().trim().max(200).optional(),
  // 举报的同时屏蔽对方
  block: z.boolean().default(false),
}).strict();

/** 同一个人对同一件事重复举报只算一次；一天最多举报 MAX_REPORTS_PER_DAY 次，防止被拿来骚扰别人 */
function fileReport(args: { reporter: string; target: string; kind: "share" | "suggestion"; refId: number; reason: string; detail?: string; snapshot?: Record<string, unknown> }): number {
  const again = db.select({ id: report.id }).from(report).where(and(eq(report.reporterId, args.reporter), eq(report.kind, args.kind), eq(report.refId, args.refId))).get();
  if (again) return again.id;
  const today = db.select({ n: sql<number>`count(*)` }).from(report).where(and(eq(report.reporterId, args.reporter), gte(report.createdAt, new Date(Date.now() - 86_400_000)))).get()?.n ?? 0;
  if (today >= MAX_REPORTS_PER_DAY) throw conflict("今天举报的次数太多了，请明天再试", 429);
  return db.insert(report).values({
    reporterId: args.reporter, targetUserId: args.target, kind: args.kind, refId: args.refId, reason: args.reason,
    detail: args.detail || null, snapshot: args.snapshot ?? null,
  }).returning({ id: report.id }).get().id;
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
  if (joinGuard.isBlocked(self)) {
    res.setHeader("Retry-After", String(joinGuard.retryAfterSeconds(self)));
    throw conflict("填错的次数太多了，请过一会儿再试", 429);
  }
  const row = db.select().from(wardrobeShare).where(eq(wardrobeShare.code, code.toUpperCase())).get();
  // 被屏蔽的情况也说“无效”，不告诉对方是被屏蔽了
  if (!row || row.viewerId !== null || row.expiresAt < Date.now() || isBlocked(self, row.ownerId)) {
    joinGuard.recordFailure(self);
    throw notFound("邀请码无效或已过期");
  }
  if (row.ownerId === self) throw conflict("不能加入自己的衣橱", 400);
  const already = db.select({ id: wardrobeShare.id }).from(wardrobeShare).where(and(eq(wardrobeShare.ownerId, row.ownerId), eq(wardrobeShare.viewerId, self))).get();
  if (already) throw conflict("你已经在查看这个衣橱了");
  // 条件里再确认一次还没人用过：两个人同时填同一个码，只有一个能成功
  const claimed = db.update(wardrobeShare).set({ viewerId: self }).where(and(eq(wardrobeShare.id, row.id), isNull(wardrobeShare.viewerId))).run().changes;
  if (!claimed) throw notFound("邀请码无效或已过期");
  joinGuard.clear(self);
  res.status(201);
  ok(res, { id: row.id, name: nameOf(row.ownerId) });
}));

// ---- 屏蔽列表 ----
shareRouter.get("/blocks", asyncHandler(async (_req, res) => {
  const rows = db.select().from(userBlock).where(eq(userBlock.blockerId, me(res))).orderBy(desc(userBlock.createdAt)).limit(MAX_BLOCKS).all();
  ok(res, rows.map((row) => ({ id: row.id, name: nameOf(row.blockedId), createdAt: row.createdAt })));
}));
shareRouter.delete("/blocks/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const row = db.delete(userBlock).where(and(eq(userBlock.id, id), eq(userBlock.blockerId, me(res)))).returning({ id: userBlock.id }).get();
  if (!row) throw notFound("没有这条屏蔽记录");
  ok(res, { id, deleted: true });
}));

// ---- 搭配建议（放在 /:id 之前，避免被当成 id）----
shareRouter.get("/suggestions", asyncHandler(async (req, res) => {
  const { box } = z.object({ box: z.enum(["inbox", "sent"]).default("inbox") }).strict().parse(req.query);
  const self = me(res);
  const rows = db.select().from(shareSuggestion).where(eq(box === "inbox" ? shareSuggestion.toUserId : shareSuggestion.fromUserId, self)).orderBy(desc(shareSuggestion.createdAt)).limit(50).all();
  const allIds = [...new Set(rows.flatMap((row) => row.itemIds ?? []))];
  const found = allIds.length ? db.select().from(clothingItem).where(inArray(clothingItem.id, allIds)).all() : [];
  // 我发出去的建议里，对方后来设成“不共享”或已归档的衣物，我就看不到了
  const visible = box === "inbox" ? found : found.filter((row) => !row.shareHidden && row.status === 1);
  const items = new Map(visible.map((row) => [row.id, briefOf(row)]));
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

// 举报收到的某条建议：对方是谁由服务器查，不让客户端传用户 id；留言原文存下来作证据
shareRouter.post("/suggestions/:id/report", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const data = reportInput.parse(req.body);
  const self = me(res);
  const suggestion = db.select().from(shareSuggestion).where(and(eq(shareSuggestion.id, id), eq(shareSuggestion.toUserId, self))).get();
  if (!suggestion) throw notFound("建议不存在");
  fileReport({
    reporter: self, target: suggestion.fromUserId, kind: "suggestion", refId: id, reason: data.reason, detail: data.detail,
    snapshot: { message: suggestion.message, itemCount: (suggestion.itemIds ?? []).length },
  });
  if (data.block) blockUser(self, suggestion.fromUserId);
  ok(res, { reported: true, blocked: data.block });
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
  // 设成“不共享”的衣物对方看不到
  const rows = db.select().from(clothingItem).where(and(eq(clothingItem.userId, share.ownerId), eq(clothingItem.status, 1), eq(clothingItem.shareHidden, false))).orderBy(desc(clothingItem.createdAt), desc(clothingItem.id)).limit(200).all();
  ok(res, { owner: nameOf(share.ownerId), items: rows.map(briefOf) });
}));

shareRouter.post("/:id/suggestions", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const data = z.object({ itemIds: z.array(z.number().int().positive()).min(1).max(8), message: z.string().trim().max(80).optional() }).strict().parse(req.body);
  const self = me(res);
  const share = viewerShare(id, self);
  if (isBlocked(self, share.ownerId)) throw notFound("没有这个共享衣橱");
  // 这条留言会展示给对方看，所以按“评论”场景检测
  await assertTextSafe(self, [data.message], 2);
  const ids = [...new Set(data.itemIds)];
  const owned = db.select({ id: clothingItem.id }).from(clothingItem).where(and(inArray(clothingItem.id, ids), eq(clothingItem.userId, share.ownerId), eq(clothingItem.status, 1), eq(clothingItem.shareHidden, false))).all();
  if (owned.length !== ids.length) throw notFound("衣物不存在");
  const pending = db.select({ n: sql<number>`count(*)` }).from(shareSuggestion).where(and(eq(shareSuggestion.shareId, id), eq(shareSuggestion.fromUserId, self), eq(shareSuggestion.status, 0))).get()?.n ?? 0;
  if (pending >= MAX_PENDING_SUGGESTIONS) throw conflict("对方还有很多建议没看，过会儿再发吧");
  const row = db.insert(shareSuggestion).values({ shareId: id, fromUserId: self, toUserId: share.ownerId, itemIds: ids, message: data.message || null }).returning().get();
  res.status(201);
  ok(res, { id: row.id });
}));

// 屏蔽这个共享里的对方（我是邀请方或查看方都可以）
shareRouter.post("/:id/block", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const self = me(res);
  blockUser(self, counterpart(id, self).other);
  ok(res, { blocked: true });
}));

// 举报这个共享里的对方，可以同时屏蔽
shareRouter.post("/:id/report", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const data = reportInput.parse(req.body);
  const self = me(res);
  const { other } = counterpart(id, self);
  fileReport({ reporter: self, target: other, kind: "share", refId: id, reason: data.reason, detail: data.detail });
  if (data.block) blockUser(self, other);
  ok(res, { reported: true, blocked: data.block });
}));

// owner 可以移除某个查看者，查看者可以退出；邀请码没人用时 owner 也可以直接撤销
shareRouter.delete("/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const self = me(res);
  const row = db.delete(wardrobeShare).where(and(eq(wardrobeShare.id, id), or(eq(wardrobeShare.ownerId, self), eq(wardrobeShare.viewerId, self)))).returning({ id: wardrobeShare.id }).get();
  if (!row) throw notFound("共享不存在");
  ok(res, { id, deleted: true });
}));
