import { and, eq, gt, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfit, outfitItem, wearLog } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import {
  brief, buildPacking, dateInShanghai, healthReport, precheck, seasonPlan,
  type InsightItem, type WearStat,
} from "../services/insights.js";
import { dueForWash } from "../services/laundry.js";
import { buildShopping } from "../services/starter.js";
import { buildValueReport, type ValueItem } from "../services/value.js";
import { buildCombos, classify, combosFor, spread, type ComboResult } from "../services/style.js";
import { categories } from "../services/wardrobe.js";
import { readPrefs } from "./guide.js";

export const insightsRouter = Router();
insightsRouter.use(requireAuth);
insightsRouter.post("*", requireTrustedOrigin);
const userId = (res: import("express").Response) => (res.locals.session as Session).user.id;

function loadItems(owner: string): InsightItem[] {
  return db.select().from(clothingItem).where(and(eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).all().map((row) => ({
    id: row.id, category: row.category, subCategory: row.subCategory, colorName: row.colorName, colorHex: row.colorHex,
    seasons: row.seasons, styleTags: row.styleTags, material: row.material,
    createdAt: row.createdAt.getTime(), laundry: row.laundry, stored: row.stored, thumbUrl: row.thumbUrl, imageUrl: row.imageUrl,
  }));
}
function outfitCounts(owner: string): Map<number, number> {
  const rows = db.select({ id: outfitItem.itemId, n: sql<number>`count(*)` }).from(outfitItem)
    .innerJoin(outfit, eq(outfit.id, outfitItem.outfitId)).where(eq(outfit.userId, owner)).groupBy(outfitItem.itemId).all();
  return new Map(rows.map((row) => [row.id, Number(row.n)]));
}

// 体检页会同时请求「体检」和「万能单品」，两个都要先算一遍组合；衣橱没变化时 1 分钟内复用结果。
// 只缓存最近用过的 30 位用户，避免占太多内存。
const comboCache = new Map<string, { key: string; at: number; result: ComboResult }>();
function combosOf(owner: string, items: InsightItem[]): ComboResult {
  const key = items.map((item) => `${item.id}:${item.category}:${item.colorName ?? ""}:${item.colorHex ?? ""}`).join("|");
  const hit = comboCache.get(owner);
  if (hit && hit.key === key && Date.now() - hit.at < 60_000) return hit.result;
  const result = buildCombos(items);
  comboCache.delete(owner);
  comboCache.set(owner, { key, at: Date.now(), result });
  while (comboCache.size > 30) comboCache.delete(comboCache.keys().next().value!);
  return result;
}
function wearStats(owner: string): Map<number, WearStat> {
  const stats = new Map<number, WearStat>();
  for (const log of db.select({ itemIds: wearLog.itemIds, wearDate: wearLog.wearDate }).from(wearLog).where(eq(wearLog.userId, owner)).all()) {
    for (const id of log.itemIds ?? []) {
      const current = stats.get(id) ?? { count: 0, last: null };
      current.count += 1;
      if (!current.last || log.wearDate > current.last) current.last = log.wearDate;
      stats.set(id, current);
    }
  }
  return stats;
}

// 衣橱体检
insightsRouter.get("/health", asyncHandler(async (_req, res) => {
  const owner = userId(res);
  ok(res, healthReport(loadItems(owner), outfitCounts(owner), wearStats(owner)));
}));

// 该洗了：上次洗完之后穿的次数到了（按面料和类别的经验值）
insightsRouter.get("/laundry", asyncHandler(async (_req, res) => {
  const rows = db.select().from(clothingItem)
    .where(and(eq(clothingItem.userId, userId(res)), eq(clothingItem.status, 1), eq(clothingItem.laundry, false), eq(clothingItem.stored, false), gt(clothingItem.wearsSinceWash, 0))).all();
  ok(res, { items: dueForWash(rows.map((row) => ({
    id: row.id, category: row.category, subCategory: row.subCategory, colorName: row.colorName, material: row.material,
    wearsSinceWash: row.wearsSinceWash, thumbUrl: row.thumbUrl, imageUrl: row.imageUrl,
  }))) });
}));

// 价值：每次穿着成本、最划算和最不划算的、可以整理出去的闲置衣物
insightsRouter.get("/value", asyncHandler(async (_req, res) => {
  const owner = userId(res);
  const items: ValueItem[] = db.select().from(clothingItem).where(and(eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).all().map((row) => ({
    id: row.id, category: row.category, subCategory: row.subCategory, colorName: row.colorName, brand: row.brand, material: row.material,
    purchasePrice: row.purchasePrice, purchaseDate: row.purchaseDate, wearCount: row.wearCount, createdAt: row.createdAt.getTime(), stored: row.stored,
    thumbUrl: row.thumbUrl, imageUrl: row.imageUrl,
  }));
  // 最近一次穿的日期：从新到旧扫穿着记录，每件衣物只取第一次出现
  const lastWorn = new Map<number, string>();
  const logs = db.select({ date: wearLog.wearDate, itemIds: wearLog.itemIds }).from(wearLog).where(eq(wearLog.userId, owner)).orderBy(sql`${wearLog.wearDate} desc`).limit(3000).all();
  for (const log of logs) for (const id of log.itemIds ?? []) if (!lastWorn.has(id)) lastWorn.set(id, log.date);
  ok(res, buildValueReport(items, lastWorn, dateInShanghai()));
}));

// 补衣建议：再添哪三件基础款，能多搭出最多套。衣橱是空的也能给出建议。
insightsRouter.get("/shopping", asyncHandler(async (_req, res) => {
  const owner = userId(res);
  ok(res, { picks: buildShopping(loadItems(owner), readPrefs(owner).avoidColors) });
}));

// 一衣多搭：每件衣物能搭出几套，标出万能单品和孤岛单品
insightsRouter.get("/versatility", asyncHandler(async (_req, res) => {
  const owner = userId(res);
  const items = loadItems(owner);
  const result = combosOf(owner, items);
  const tags = classify(result.counts, items, result.considered);
  const rows = items.filter((item) => result.considered.has(item.id)).map((item) => ({ ...brief(item), combos: result.counts.get(item.id) ?? 0, tag: tags.get(item.id) ?? null }));
  ok(res, {
    universal: rows.filter((row) => row.tag === "universal").sort((a, b) => b.combos - a.combos).slice(0, 6),
    islands: rows.filter((row) => row.tag === "island").slice(0, 6),
    considered: rows.length, total: items.length, truncated: result.truncated,
  });
}));

// 某件衣物能搭出的组合，已经保存过的排后面
insightsRouter.get("/items/:id/combos", asyncHandler(async (req, res) => {
  const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
  const owner = userId(res);
  const items = loadItems(owner);
  const target = items.find((item) => item.id === id);
  if (!target) throw notFound("衣物不存在");
  if (!["top", "bottom", "dress", "outerwear", "shoes"].includes(target.category)) {
    ok(res, { total: 0, samples: [], supported: false, tag: null });
    return;
  }
  const result = combosOf(owner, items);
  const tag = classify(result.counts, items, result.considered).get(id) ?? null;
  const all = combosFor(result, target);
  const saved = db.select({ itemIds: outfit.itemIds }).from(outfit).where(eq(outfit.userId, owner)).all().map((row) => new Set(row.itemIds ?? []));
  const isSaved = (combo: number[]) => saved.some((set) => combo.every((value) => set.has(value)));
  const fresh = all.filter((combo) => !isSaved(combo));
  const picked = spread(fresh.length >= 4 ? fresh : [...fresh, ...all.filter(isSaved)], 4);
  const byId = new Map(items.map((item) => [item.id, item]));
  ok(res, {
    supported: true, tag, total: all.length, unsaved: fresh.length, truncated: result.truncated,
    samples: picked.map((combo) => ({ itemIds: combo, saved: isSaved(combo), items: combo.map((value) => byId.get(value)).filter((item): item is InsightItem => !!item).map(brief) })),
  });
}));

// 换季整理
insightsRouter.get("/season", asyncHandler(async (_req, res) => {
  ok(res, seasonPlan(loadItems(userId(res)), dateInShanghai()));
}));

// 买前参考
const checkInput = z.object({
  category: z.enum(categories), subCategory: z.string().trim().max(48).optional(),
  colorName: z.string().trim().max(32).optional(), colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
}).strict();
insightsRouter.post("/check", asyncHandler(async (req, res) => {
  const probe = checkInput.parse(req.body);
  const owner = userId(res);
  ok(res, precheck(loadItems(owner), probe, outfitCounts(owner), wearStats(owner)));
}));

// 出行打包
const packingInput = z.object({
  days: z.number().int().min(1).max(30), tempMin: z.number().min(-40).max(50), tempMax: z.number().min(-40).max(55),
  rain: z.boolean().default(false), purpose: z.enum(["trip", "business", "outdoor"]).default("trip"),
}).strict().refine((value) => value.tempMax >= value.tempMin, "最高温不能低于最低温");
insightsRouter.post("/packing", asyncHandler(async (req, res) => {
  const params = packingInput.parse(req.body);
  ok(res, buildPacking(loadItems(userId(res)), params));
}));
