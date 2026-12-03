import { and, eq, inArray } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, outfitItem } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { badRequest, notFound } from "../lib/errors.js";
import { assertRoom } from "../lib/quota.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { findStarter, SAMPLE_TAG, samplePicks, STARTER } from "../services/starter.js";
import { normalizeColor } from "../services/wardrobe.js";

// 勾选式建衣橱：不用拍照，点选常见单品就算「我有」。创建出来的衣物没有照片，之后随时可以补。
export const starterRouter = Router();
starterRouter.use(requireAuth);

starterRouter.get("/", asyncHandler(async (_req, res) => { ok(res, { items: STARTER }); }));

const input = z.object({
  picks: z.array(z.object({ key: z.string().trim().min(1).max(32), colorName: z.string().trim().min(1).max(16).optional() }).strict()).min(1).max(30),
}).strict();

type PickInput = { key: string; colorName?: string | undefined };

// 按清单建衣物：已经有的（同类别、名称、颜色）跳过，没有的一次建好。
function createPicks(owner: string, picks: PickInput[], styleTags: string[] = []) {
  const unique = new Map(picks.map((pick) => [pick.key + "|" + (pick.colorName ?? ""), pick]));
  const planned = [...unique.values()].map((pick) => {
    const entry = findStarter(pick.key);
    if (!entry) throw notFound(`没有这个常见单品：${pick.key}`);
    const colorName = pick.colorName ?? (entry.colors[0] as string);
    if (!entry.colors.includes(colorName)) throw badRequest(`${entry.name}没有「${colorName}」这个选项`);
    return { entry, colorName };
  });
  const signature = (category: string, name: string | null, color: string | null) => `${category}|${(name ?? "").toLowerCase()}|${normalizeColor(color)}`;
  const have = new Set(db.select({ category: clothingItem.category, name: clothingItem.subCategory, color: clothingItem.colorName })
    .from(clothingItem).where(and(eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).all()
    .map((row) => signature(row.category, row.name, row.color)));
  const created: number[] = [];
  // 先算清楚哪些是新的、哪些已经有了，再检查有没有地方放
  const fresh: typeof planned = [];
  let skipped = 0;
  for (const planItem of planned) {
    const key = signature(planItem.entry.category, planItem.entry.name, planItem.colorName);
    if (have.has(key)) { skipped++; continue; }
    have.add(key);
    fresh.push(planItem);
  }
  assertRoom("items", owner, fresh.length);
  db.transaction((tx) => {
    for (const { entry, colorName } of fresh) {
      const row = tx.insert(clothingItem).values({ userId: owner, category: entry.category, subCategory: entry.name, colorName, seasons: [...entry.seasons], styleTags })
        .returning({ id: clothingItem.id }).get();
      created.push(row.id);
    }
  });
  return { created, skipped };
}

starterRouter.post("/", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const { picks } = input.parse(req.body);
  const owner = (res.locals.session as Session).user.id;
  const result = createPicks(owner, picks);
  res.status(201);
  ok(res, result);
}));

// 一键导入示例衣橱（没有照片，带“示例”标签）。性别只决定要不要裙装。
const sampleInput = z.object({ gender: z.enum(["female", "male", "any"]).default("any") }).strict();
starterRouter.post("/sample", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const { gender } = sampleInput.parse(req.body ?? {});
  const owner = (res.locals.session as Session).user.id;
  const result = createPicks(owner, samplePicks(gender), [SAMPLE_TAG]);
  res.status(201);
  ok(res, result);
}));

// 清除示例衣物：被搭配用到的先归档（不破坏已保存的搭配），其余直接删除。用户补过照片的当作自己的衣服，保留。
starterRouter.delete("/sample", requireTrustedOrigin, asyncHandler(async (_req, res) => {
  const owner = (res.locals.session as Session).user.id;
  const rows = db.select({ id: clothingItem.id, styleTags: clothingItem.styleTags, imageUrl: clothingItem.imageUrl, thumbUrl: clothingItem.thumbUrl })
    .from(clothingItem).where(eq(clothingItem.userId, owner)).all()
    .filter((row) => (row.styleTags ?? []).includes(SAMPLE_TAG) && !row.imageUrl && !row.thumbUrl);
  const ids = rows.map((row) => row.id);
  if (!ids.length) { ok(res, { removed: 0, archived: 0 }); return; }
  const used = new Set(db.select({ id: outfitItem.itemId }).from(outfitItem).where(inArray(outfitItem.itemId, ids)).all().map((row) => row.id));
  const removable = ids.filter((id) => !used.has(id));
  const archivable = ids.filter((id) => used.has(id));
  db.transaction((tx) => {
    if (removable.length) tx.delete(clothingItem).where(and(eq(clothingItem.userId, owner), inArray(clothingItem.id, removable))).run();
    if (archivable.length) tx.update(clothingItem).set({ status: 0 }).where(and(eq(clothingItem.userId, owner), inArray(clothingItem.id, archivable))).run();
  });
  ok(res, { removed: removable.length, archived: archivable.length });
}));
