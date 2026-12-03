import { and, asc, desc, eq, getTableColumns, inArray, sql, type SQL } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfit, outfitItem } from "../db/schema.js";
import { assertOwnedImage, releaseAssetIfUnused } from "../lib/assets.js";
import { asyncHandler } from "../lib/async-handler.js";
import { AppError, badRequest, ErrorCode, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { assertTextSafe } from "../lib/content-check.js";
import { assertRoom } from "../lib/quota.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import {
  aliasCategories, aliasSeasons, categories, findDuplicates, groupCategories, groupKeys, groupOf, normalizeColor, searchTerms, seasons, topCounts,
} from "../services/wardrobe.js";

export const wardrobeRouter = Router();
wardrobeRouter.use(requireAuth);
wardrobeRouter.post(["/items", "/items/batch", "/items/state", "/items/:id/restore"], requireTrustedOrigin);
wardrobeRouter.patch("/items/:id", requireTrustedOrigin);
wardrobeRouter.delete("/items/:id", requireTrustedOrigin);

const itemInput = z.object({
  category: z.enum(categories), subCategory: z.string().trim().max(48).optional(),
  colorName: z.string().trim().max(32).optional(), colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  material: z.string().trim().max(64).optional(), seasons: z.array(z.enum(seasons)).max(4).default([]),
  styleTags: z.array(z.string().trim().min(1).max(32)).max(12).default([]), brand: z.string().trim().max(64).optional(),
  purchasePrice: z.number().nonnegative().max(1_000_000).optional(), purchaseDate: z.string().date().optional(),
  imageUrl: z.string().max(64).optional(), thumbUrl: z.string().max(64).optional(),
  laundry: z.boolean().optional(), stored: z.boolean().optional(),
  shareHidden: z.boolean().optional(),
}).strict();
const patchInput = itemInput.partial().strict();
const idParam = z.object({ id: z.coerce.number().int().positive() });
const userId = (res: import("express").Response) => (res.locals.session as Session).user.id;

const listQuery = z.object({
  category: z.enum(categories).optional(),
  group: z.enum(groupKeys).optional(),
  season: z.enum(seasons).optional(),
  color: z.string().trim().min(1).max(32).optional(),
  style: z.string().trim().min(1).max(32).optional(),
  brand: z.string().trim().min(1).max(64).optional(),
  unused: z.enum(["true", "false"]).optional(),
  state: z.enum(["laundry", "stored"]).optional(),
  q: z.string().trim().max(64).optional(),
  status: z.enum(["active", "archived"]).default("active"),
  sort: z.enum(["newest", "oldest", "name", "least"]).default("newest"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict();

// 与 services/wardrobe.ts 的 normalizeColor 保持同一规则：小写、去空格、去「纯」和「色」。
const colorKey = sql`replace(replace(replace(lower(coalesce(${clothingItem.colorName}, '')), ' ', ''), '纯', ''), '色', '')`;
const brandKey = sql`replace(lower(coalesce(${clothingItem.brand}, '')), ' ', '')`;
// 这件衣物出现在几套搭配里。表名/列名写成固定文本：相关子查询里让 drizzle 自动加前缀容易和外层冲突。
const outfitCount = sql<number>`(select count(*) from outfit_item oi where oi.item_id = clothing_item.id)`;
const jsonHas = (column: unknown, clause: SQL) => sql`exists (select 1 from json_each(coalesce(${column}, '[]')) where ${clause})`;

wardrobeRouter.post("/items", asyncHandler(async (req, res) => {
  const data = itemInput.parse(req.body);
  const owner = userId(res);
  await assertTextSafe(owner, [data.subCategory, data.colorName, data.brand, data.material, ...data.styleTags]);
  assertRoom("items", owner);
  for (const url of [data.imageUrl, data.thumbUrl]) if (url) assertOwnedImage(owner, url);
  const row = db.insert(clothingItem).values({ ...data, userId: owner }).returning().get();
  res.status(201);
  ok(res, row);
}));

wardrobeRouter.get("/items", asyncHandler(async (req, res) => {
  const query = listQuery.parse(req.query);
  const owner = userId(res);
  const archived = query.status === "archived";
  const conditions: SQL[] = [eq(clothingItem.userId, owner), eq(clothingItem.status, archived ? 0 : 1)];
  if (query.category) conditions.push(eq(clothingItem.category, query.category));
  if (query.group) conditions.push(inArray(clothingItem.category, [...groupCategories[query.group]]));
  if (query.season) conditions.push(jsonHas(clothingItem.seasons, sql`value = ${query.season}`));
  if (query.color) {
    const key = normalizeColor(query.color);
    if (key) conditions.push(sql`${colorKey} = ${key}`);
  }
  if (query.style) conditions.push(jsonHas(clothingItem.styleTags, sql`value = ${query.style}`));
  if (query.brand) conditions.push(sql`${brandKey} = ${query.brand.toLowerCase().replace(/\s+/g, "")}`);
  // 还没搭配过：不出现在任何搭配里
  if (query.state === "laundry") conditions.push(eq(clothingItem.laundry, true));
  if (query.state === "stored") conditions.push(eq(clothingItem.stored, true));
  if (query.unused === "true") conditions.push(sql`not exists (select 1 from outfit_item oi where oi.item_id = clothing_item.id)`);
  // 多个关键词用空格分隔，彼此是「并且」关系；每个关键词可命中名称/颜色/面料/品牌/风格，也可直接写类别名（鞋、上衣）或季节名（春、冬）。
  for (const term of searchTerms(query.q)) {
    const parts: SQL[] = [
      sql`instr(lower(coalesce(${clothingItem.subCategory}, '')), ${term}) > 0`,
      sql`instr(lower(coalesce(${clothingItem.colorName}, '')), ${term}) > 0`,
      sql`instr(lower(coalesce(${clothingItem.material}, '')), ${term}) > 0`,
      sql`instr(lower(coalesce(${clothingItem.brand}, '')), ${term}) > 0`,
      jsonHas(clothingItem.styleTags, sql`instr(lower(value), ${term}) > 0`),
    ];
    const matchedCategories = aliasCategories(term);
    if (matchedCategories.length) parts.push(inArray(clothingItem.category, matchedCategories));
    const matchedSeasons = aliasSeasons(term);
    if (matchedSeasons.length) parts.push(jsonHas(clothingItem.seasons, sql`value in (${sql.join(matchedSeasons.map((value) => sql`${value}`), sql`, `)})`));
    conditions.push(sql`(${sql.join(parts, sql` or `)})`);
  }
  const where = and(...conditions)!;
  const order = query.sort === "oldest" ? [asc(clothingItem.createdAt), asc(clothingItem.id)]
    : query.sort === "name" ? [asc(sql`lower(coalesce(${clothingItem.subCategory}, ''))`), asc(clothingItem.id)]
      // 穿得最少的在前（从没穿过的最前），同样多的先买的在前
      : query.sort === "least" ? [asc(clothingItem.wearCount), asc(clothingItem.createdAt), asc(clothingItem.id)]
      // 已归档列表里「最新」按归档时间，刚归档的排最前
      : [desc(archived ? clothingItem.updatedAt : clothingItem.createdAt), desc(clothingItem.id)];
  const rows = db.select({ ...getTableColumns(clothingItem), outfitCount }).from(clothingItem).where(where).orderBy(...order).limit(query.pageSize).offset((query.page - 1) * query.pageSize).all();
  const total = db.select({ count: sql<number>`count(*)` }).from(clothingItem).where(where).get()?.count ?? 0;
  ok(res, { items: rows, page: query.page, pageSize: query.pageSize, total });
}));

// 筛选面板用：各类别/部位/季节件数，以及最常见的颜色、风格、品牌。只统计在用衣物。
wardrobeRouter.get("/items/facets", asyncHandler(async (_req, res) => {
  const owner = userId(res);
  const rows = db.select({
    category: clothingItem.category, seasons: clothingItem.seasons, colorName: clothingItem.colorName,
    brand: clothingItem.brand, styleTags: clothingItem.styleTags, status: clothingItem.status,
  }).from(clothingItem).where(eq(clothingItem.userId, owner)).all();
  const active = rows.filter((row) => row.status === 1);
  const categoryCounts = Object.fromEntries(categories.map((value) => [value, 0])) as Record<string, number>;
  const groupCounts = Object.fromEntries(groupKeys.map((value) => [value, 0])) as Record<string, number>;
  const seasonCounts = Object.fromEntries(seasons.map((value) => [value, 0])) as Record<string, number>;
  const colorLabels = new Map<string, string>();
  const brandLabels = new Map<string, string>();
  const colorKeys: string[] = [];
  const brandKeys: string[] = [];
  for (const row of active) {
    if (row.category in categoryCounts) categoryCounts[row.category]++;
    const group = groupOf(row.category);
    if (group) groupCounts[group]++;
    for (const value of new Set(row.seasons ?? [])) if (value in seasonCounts) seasonCounts[value]++;
    const color = normalizeColor(row.colorName);
    if (color) { colorKeys.push(color); if (!colorLabels.has(color)) colorLabels.set(color, row.colorName!.trim()); }
    const brand = (row.brand ?? "").toLowerCase().replace(/\s+/g, "");
    if (brand) { brandKeys.push(brand); if (!brandLabels.has(brand)) brandLabels.set(brand, row.brand!.trim()); }
  }
  const unused = db.get<{ n: number } | undefined>(sql`select count(*) as n from clothing_item c where c.user_id = ${owner} and c.status = 1 and not exists (select 1 from outfit_item oi where oi.item_id = c.id)`)?.n ?? 0;
  ok(res, {
    total: active.length,
    archived: rows.length - active.length,
    unused,
    categories: categoryCounts,
    groups: groupCounts,
    seasons: seasonCounts,
    colors: topCounts(colorKeys).map(({ name, count }) => ({ name: colorLabels.get(name) ?? name, count })),
    styles: topCounts(active.flatMap((row) => row.styleTags ?? [])),
    brands: topCounts(brandKeys).map(({ name, count }) => ({ name: brandLabels.get(name) ?? name, count })),
  });
}));

// 录入前的重复提示：只给出相似衣物，不阻止保存。
const duplicateQuery = z.object({
  category: z.enum(categories),
  subCategory: z.string().trim().max(48).optional(),
  colorName: z.string().trim().max(32).optional(),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  brand: z.string().trim().max(64).optional(),
  imageUrl: z.string().max(64).optional(),
  excludeId: z.coerce.number().int().positive().optional(),
}).strict();
wardrobeRouter.get("/items/duplicates", asyncHandler(async (req, res) => {
  const probe = duplicateQuery.parse(req.query);
  const candidates = db.select({
    id: clothingItem.id, category: clothingItem.category, subCategory: clothingItem.subCategory, colorName: clothingItem.colorName,
    colorHex: clothingItem.colorHex, brand: clothingItem.brand, imageUrl: clothingItem.imageUrl, thumbUrl: clothingItem.thumbUrl,
  }).from(clothingItem).where(and(eq(clothingItem.userId, userId(res)), eq(clothingItem.status, 1))).all();
  ok(res, { duplicates: findDuplicates(probe, candidates) });
}));

// 这件衣物出现在哪些搭配里（一件多搭）。已归档的衣物也能查。
wardrobeRouter.get("/items/:id/outfits", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const owner = userId(res);
  const found = db.select({ id: clothingItem.id }).from(clothingItem).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner))).get();
  if (!found) throw notFound("衣物不存在");
  const rows = db.select({ id: outfit.id, name: outfit.name, sceneId: outfit.sceneId, coverUrl: outfit.coverUrl, createdAt: outfit.createdAt })
    .from(outfitItem).innerJoin(outfit, eq(outfit.id, outfitItem.outfitId))
    .where(and(eq(outfitItem.itemId, id), eq(outfit.userId, owner))).orderBy(desc(outfit.id)).all();
  ok(res, { outfits: rows, total: rows.length });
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
  await assertTextSafe(owner, [patch.subCategory, patch.colorName, patch.brand, patch.material, ...(patch.styleTags ?? [])]);
  for (const url of [patch.imageUrl, patch.thumbUrl]) if (url) assertOwnedImage(owner, url);
  // 从“待洗”改回“洗好了”：穿着次数重新数（和批量改状态一致）；本来就不在待洗里的，次数不动
  const resetWash = patch.laundry === false ? { wearsSinceWash: sql`case when ${clothingItem.laundry} = 1 then 0 else ${clothingItem.wearsSinceWash} end` } : {};
  const row = db.update(clothingItem).set({ ...patch, ...resetWash, updatedAt: new Date() }).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).returning().get();
  if (!row) throw notFound("衣物不存在");
  ok(res, row);
}));

// 批量标记「待洗 / 收纳中」：暂时不参与推荐，但不影响搭配和归档。
const stateInput = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(50),
  laundry: z.boolean().optional(), stored: z.boolean().optional(),
  // 一次改季节：整体替换，传 [] 表示清空
  seasons: z.array(z.enum(seasons)).max(4).optional(),
  shareHidden: z.boolean().optional(),
}).strict().refine((value) => value.laundry !== undefined || value.stored !== undefined || value.seasons !== undefined || value.shareHidden !== undefined, "至少提供 laundry、stored、seasons 或 shareHidden");
wardrobeRouter.post("/items/state", asyncHandler(async (req, res) => {
  const data = stateInput.parse(req.body);
  const owner = userId(res);
  const patch: { laundry?: boolean; stored?: boolean; seasons?: string[]; shareHidden?: boolean; wearsSinceWash?: SQL; updatedAt: Date } = { updatedAt: new Date() };
  if (data.seasons !== undefined) patch.seasons = [...new Set(data.seasons)];
  if (data.shareHidden !== undefined) patch.shareHidden = data.shareHidden;
  if (data.laundry !== undefined) {
    patch.laundry = data.laundry;
    // 从“待洗”变回“洗好了”：穿着次数重新数。本来就不在待洗里的，次数不动
    if (data.laundry === false) patch.wearsSinceWash = sql`case when ${clothingItem.laundry} = 1 then 0 else ${clothingItem.wearsSinceWash} end`;
  }
  if (data.stored !== undefined) patch.stored = data.stored;
  const rows = db.update(clothingItem).set(patch).where(and(inArray(clothingItem.id, [...new Set(data.ids)]), eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).returning({ id: clothingItem.id }).all();
  ok(res, { updated: rows.map((row) => row.id) });
}));

// ---- 归档 / 恢复 / 永久删除 ----
// 下面三个函数在检查与写入之间没有 await，better-sqlite3 是同步的，所以检查和写入之间不会插入别的请求。
type Skip = "not_found" | "referenced" | "not_archived";

function isReferencedByOutfit(owner: string, id: number): boolean {
  // 走 outfit_item 的 item_id 索引，不再把所有搭配的 JSON 逐个展开
  const hit = db.get<{ hit: number } | undefined>(sql`select 1 as hit from outfit_item oi join outfit o on o.id = oi.outfit_id where oi.item_id = ${id} and o.user_id = ${owner} limit 1`);
  return hit != null;
}
function archiveOne(owner: string, id: number): "ok" | Skip {
  const row = db.select({ id: clothingItem.id }).from(clothingItem).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).get();
  if (!row) return "not_found";
  if (isReferencedByOutfit(owner, id)) return "referenced";
  db.update(clothingItem).set({ status: 0, updatedAt: new Date() }).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner))).run();
  return "ok";
}
function restoreOne(owner: string, id: number) {
  return db.update(clothingItem).set({ status: 1, updatedAt: new Date() })
    .where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner), eq(clothingItem.status, 0))).returning().get();
}
async function deleteArchivedOne(owner: string, id: number): Promise<"ok" | Skip> {
  const row = db.select().from(clothingItem).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner))).get();
  if (!row) return "not_found";
  if (row.status !== 0) return "not_archived";
  if (isReferencedByOutfit(owner, id)) return "referenced";
  db.delete(clothingItem).where(and(eq(clothingItem.id, id), eq(clothingItem.userId, owner), eq(clothingItem.status, 0))).run();
  // 照片没有其他衣物或搭配在用时一并回收，避免磁盘上留下孤儿图片
  for (const url of new Set([row.imageUrl, row.thumbUrl, row.cutoutUrl, row.maskUrl])) releaseAssetIfUnused(owner, url);
  return "ok";
}
function raise(reason: Skip): never {
  if (reason === "referenced") throw new AppError(ErrorCode.STATE_CONFLICT, "衣物仍被搭配引用，请先修改或删除搭配", 409);
  if (reason === "not_archived") throw new AppError(ErrorCode.STATE_CONFLICT, "请先归档该衣物，再永久删除", 409);
  throw notFound("衣物不存在");
}

const deleteQuery = z.object({ permanent: z.enum(["true", "false"]).default("false") }).strict();
wardrobeRouter.delete("/items/:id", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { permanent } = deleteQuery.parse(req.query);
  const owner = userId(res);
  if (permanent === "true") {
    const result = await deleteArchivedOne(owner, id);
    if (result !== "ok") raise(result);
    ok(res, { id, deleted: true });
    return;
  }
  const result = archiveOne(owner, id);
  if (result !== "ok") raise(result);
  ok(res, { id, archived: true });
}));

wardrobeRouter.post("/items/:id/restore", asyncHandler(async (req, res) => {
  const { id } = idParam.parse(req.params);
  const row = restoreOne(userId(res), id);
  if (!row) throw notFound("已归档的衣物不存在");
  ok(res, row);
}));

// 批量：单件失败不影响其他件，结果里逐件说明原因。
const batchInput = z.object({
  action: z.enum(["archive", "restore", "delete"]),
  ids: z.array(z.number().int().positive()).min(1).max(50),
}).strict();
wardrobeRouter.post("/items/batch", asyncHandler(async (req, res) => {
  const { action, ids } = batchInput.parse(req.body);
  const owner = userId(res);
  const succeeded: number[] = [];
  const skipped: { id: number; reason: Skip }[] = [];
  for (const id of new Set(ids)) {
    let result: "ok" | Skip;
    if (action === "archive") result = archiveOne(owner, id);
    else if (action === "restore") result = restoreOne(owner, id) ? "ok" : "not_found";
    else result = await deleteArchivedOne(owner, id);
    if (result === "ok") succeeded.push(id); else skipped.push({ id, reason: result });
  }
  ok(res, { action, succeeded, skipped });
}));
