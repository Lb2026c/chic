import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfit, plan, scene, wearLog } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { AppError, ErrorCode, notFound } from "../lib/errors.js";
import { userComfort } from "../lib/comfort.js";
import { ok } from "../lib/response.js";
import { assertTextSafe } from "../lib/content-check.js";
import { assertRoom } from "../lib/quota.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { addDays, dateInShanghai } from "../services/insights.js";
import { computeStreak, daysBetween, daysInMonth, firstWeekday, monthStats } from "../services/calendar.js";
import { categoryLabels } from "../services/wardrobe.js";

const userId = (res: import("express").Response) => (res.locals.session as Session).user.id;
const idParam = z.object({ id: z.coerce.number().int().positive() });
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "日期无效");

// ---------- 穿着记录与体感 ----------
export const wearRouter = Router();
wearRouter.use(requireAuth);
wearRouter.post("*", requireTrustedOrigin);
wearRouter.patch("*", requireTrustedOrigin);
wearRouter.delete("*", requireTrustedOrigin);

const wearInput = z.object({
  itemIds: z.array(z.number().int().positive()).min(1).max(20),
  outfitId: z.number().int().positive().optional(),
  sceneCode: z.string().trim().min(1).max(48).optional(),
  temperature: z.number().min(-50).max(60).optional(),
  date: calendarDate.optional(),
}).strict();

wearRouter.post("/", asyncHandler(async (req, res) => {
  const data = wearInput.parse(req.body);
  const owner = userId(res);
  const ids = [...new Set(data.itemIds)];
  const owned = db.select({ id: clothingItem.id }).from(clothingItem).where(and(inArray(clothingItem.id, ids), eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).all();
  if (owned.length !== ids.length) throw notFound("衣物不存在");
  if (data.outfitId && !db.select({ id: outfit.id }).from(outfit).where(and(eq(outfit.id, data.outfitId), eq(outfit.userId, owner))).get()) throw notFound("搭配不存在");
  const today = dateInShanghai();
  const date = data.date ?? today;
  if (date > today) throw new AppError(ErrorCode.BAD_REQUEST, "不能记录未来的日期", 400);
  // 同一天同一套已经记录过：直接返回已有记录，不重复计数（手滑连点、重复提交都安全）
  const sameSet = (left: number[], right: number[]) => left.length === right.length && left.every((value) => right.includes(value));
  const duplicate = db.select().from(wearLog).where(and(eq(wearLog.userId, owner), eq(wearLog.wearDate, date))).all().find((entry) => sameSet(entry.itemIds ?? [], ids));
  if (duplicate) {
    const merged = duplicate.temperature == null && data.temperature !== undefined
      ? db.update(wearLog).set({ temperature: data.temperature }).where(eq(wearLog.id, duplicate.id)).returning().get() ?? duplicate
      : duplicate;
    ok(res, { ...merged, duplicate: true });
    return;
  }
  assertRoom("wear", owner);
  const row = db.transaction((tx) => {
    const created = tx.insert(wearLog).values({ userId: owner, wearDate: date, itemIds: ids, outfitId: data.outfitId ?? null, sceneCode: data.sceneCode ?? null, temperature: data.temperature ?? null }).returning().get();
    tx.update(clothingItem).set({ wearCount: sql`${clothingItem.wearCount} + 1`, wearsSinceWash: sql`${clothingItem.wearsSinceWash} + 1` }).where(inArray(clothingItem.id, ids)).run();
    return created;
  });
  res.status(201);
  ok(res, row);
}));

wearRouter.get("/", asyncHandler(async (req, res) => {
  const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }).parse(req.query);
  ok(res, db.select().from(wearLog).where(eq(wearLog.userId, userId(res))).orderBy(desc(wearLog.wearDate), desc(wearLog.id)).limit(limit).all());
}));

// ---------- 穿搭日历 ----------
const itemName = (row: { subCategory: string | null; colorName: string | null; category: string }) =>
  row.subCategory || [row.colorName, categoryLabels[row.category as keyof typeof categoryLabels] ?? row.category].filter(Boolean).join(" ");

wearRouter.get("/calendar", asyncHandler(async (req, res) => {
  const owner = userId(res);
  const today = dateInShanghai();
  const { month = today.slice(0, 7) } = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() }).strict().parse(req.query);
  const total = daysInMonth(month);
  const logs = db.select().from(wearLog)
    .where(and(eq(wearLog.userId, owner), gte(wearLog.wearDate, `${month}-01`), lte(wearLog.wearDate, `${month}-${String(total).padStart(2, "0")}`)))
    .orderBy(wearLog.wearDate, wearLog.id).all();

  const itemIds = [...new Set(logs.flatMap((log) => log.itemIds ?? []))];
  const outfitIds = [...new Set(logs.flatMap((log) => (log.outfitId == null ? [] : [log.outfitId])))];
  const itemRows = itemIds.length
    ? db.select({ id: clothingItem.id, category: clothingItem.category, subCategory: clothingItem.subCategory, colorName: clothingItem.colorName, thumbUrl: clothingItem.thumbUrl, imageUrl: clothingItem.imageUrl })
      .from(clothingItem).where(and(inArray(clothingItem.id, itemIds), eq(clothingItem.userId, owner))).all()
    : [];
  const outfitRows = outfitIds.length ? db.select({ id: outfit.id, name: outfit.name }).from(outfit).where(and(inArray(outfit.id, outfitIds), eq(outfit.userId, owner))).all() : [];
  const outfitNames = new Map(outfitRows.map((row) => [row.id, row.name]));
  const items = Object.fromEntries(itemRows.map((row) => [row.id, { id: row.id, name: itemName(row), colorName: row.colorName, thumbUrl: row.thumbUrl, imageUrl: row.imageUrl }]));

  const stats = monthStats(month, logs.map((log) => ({ wearDate: log.wearDate, itemIds: log.itemIds ?? [], outfitId: log.outfitId })), today);
  // 连续天数要看到上个月，单独查最近 120 天的日期
  const recentDates = new Set(db.selectDistinct({ date: wearLog.wearDate }).from(wearLog)
    .where(and(eq(wearLog.userId, owner), gte(wearLog.wearDate, addDays(today, -120)))).all().map((row) => row.date));
  const byDate = new Map<string, typeof logs>();
  for (const log of logs) byDate.set(log.wearDate, [...(byDate.get(log.wearDate) ?? []), log]);

  ok(res, {
    month, today, daysInMonth: total, firstWeekday: firstWeekday(month),
    days: [...byDate].map(([date, rows]) => ({
      date,
      logs: rows.map((log) => ({ id: log.id, itemIds: log.itemIds ?? [], outfitId: log.outfitId, outfitName: log.outfitId == null ? null : outfitNames.get(log.outfitId) ?? null, sceneCode: log.sceneCode, temperature: log.temperature, feel: log.feel })),
    })),
    items,
    stats: {
      ...stats, streak: computeStreak(recentDates, today),
      topItem: stats.topItem ? { ...stats.topItem, name: items[stats.topItem.id]?.name ?? "已归档的衣物" } : null,
      topOutfit: stats.topOutfit ? { ...stats.topOutfit, name: outfitNames.get(stats.topOutfit.id) ?? "已删除的搭配" } : null,
    },
  });
}));

// 一件衣物穿过几次、最近一次是哪天（衣物详情页用）
wearRouter.get("/item/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const owner = userId(res);
  if (!db.select({ id: clothingItem.id }).from(clothingItem).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner))).get()) throw notFound("衣物不存在");
  const row = db.select({ count: sql<number>`count(*)`, last: sql<string | null>`max(${wearLog.wearDate})` }).from(wearLog)
    .where(and(eq(wearLog.userId, owner), sql`exists (select 1 from json_each(${wearLog.itemIds}) where value = ${id})`)).get();
  const last = row?.last ?? null;
  ok(res, { count: row?.count ?? 0, lastDate: last, daysAgo: last ? Math.max(0, daysBetween(last, dateInShanghai())) : null });
}));

// 最近 3 天里还没给冷热反馈、且记录了温度的一次穿着（首页据此问「昨天穿着感觉怎么样」）
wearRouter.get("/pending", asyncHandler(async (_req, res) => {
  const since = addDays(dateInShanghai(), -3);
  const row = db.select().from(wearLog).where(and(eq(wearLog.userId, userId(res)), isNull(wearLog.feel), gte(wearLog.wearDate, since), sql`${wearLog.temperature} is not null`)).orderBy(desc(wearLog.wearDate), desc(wearLog.id)).limit(1).get();
  ok(res, row ?? null);
}));

wearRouter.get("/comfort", asyncHandler(async (_req, res) => {
  ok(res, { ...userComfort(userId(res)), needed: 3 });
}));

wearRouter.patch("/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const data = z.object({ feel: z.union([z.literal(-1), z.literal(0), z.literal(1)]).nullable() }).strict().parse(req.body);
  const row = db.update(wearLog).set({ feel: data.feel }).where(and(eq(wearLog.id, id), eq(wearLog.userId, userId(res)))).returning().get();
  if (!row) throw notFound("记录不存在");
  ok(res, row);
}));

wearRouter.delete("/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const owner = userId(res);
  const row = db.select().from(wearLog).where(and(eq(wearLog.id, id), eq(wearLog.userId, owner))).get();
  if (!row) throw notFound("记录不存在");
  db.transaction((tx) => {
    tx.delete(wearLog).where(eq(wearLog.id, id)).run();
    const ids = row.itemIds ?? [];
    if (ids.length) tx.update(clothingItem).set({ wearCount: sql`max(${clothingItem.wearCount} - 1, 0)`, wearsSinceWash: sql`max(${clothingItem.wearsSinceWash} - 1, 0)` }).where(and(inArray(clothingItem.id, ids), eq(clothingItem.userId, owner))).run();
  });
  ok(res, { id, deleted: true });
}));

// ---------- 日程 ----------
export const plansRouter = Router();
plansRouter.use(requireAuth);
plansRouter.post("*", requireTrustedOrigin);
plansRouter.delete("*", requireTrustedOrigin);
const MAX_PLANS = 200;

plansRouter.get("/", asyncHandler(async (req, res) => {
  const today = dateInShanghai();
  const query = z.object({ from: calendarDate.default(today), to: calendarDate.default(addDays(today, 30)) }).strict().parse(req.query);
  ok(res, db.select().from(plan).where(and(eq(plan.userId, userId(res)), gte(plan.planDate, query.from), sql`${plan.planDate} <= ${query.to}`)).orderBy(plan.planDate, plan.id).limit(MAX_PLANS).all());
}));

plansRouter.post("/", asyncHandler(async (req, res) => {
  const data = z.object({
    date: calendarDate, title: z.string().trim().min(1).max(40),
    sceneCode: z.string().trim().min(1).max(48).optional(), note: z.string().trim().max(120).optional(),
  }).strict().parse(req.body);
  const owner = userId(res);
  await assertTextSafe(owner, [data.title, data.note], 4);
  if (data.sceneCode && !db.select({ id: scene.id }).from(scene).where(and(eq(scene.code, data.sceneCode), eq(scene.status, 1))).get()) throw notFound("场景不存在");
  const existing = db.select({ n: sql<number>`count(*)` }).from(plan).where(eq(plan.userId, owner)).get()?.n ?? 0;
  if (existing >= MAX_PLANS) throw new AppError(ErrorCode.BAD_REQUEST, `日程最多保存 ${MAX_PLANS} 条，请先删除已过去的`, 400);
  const row = db.insert(plan).values({ userId: owner, planDate: data.date, title: data.title, sceneCode: data.sceneCode ?? null, note: data.note ?? null }).returning().get();
  res.status(201);
  ok(res, row);
}));

plansRouter.delete("/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const row = db.delete(plan).where(and(eq(plan.id, id), eq(plan.userId, userId(res)))).returning({ id: plan.id }).get();
  if (!row) throw notFound("日程不存在");
  ok(res, { id, deleted: true });
}));
