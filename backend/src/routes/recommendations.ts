import { and, eq, gte } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, scene, wearLog } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { badRequest, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { userComfort } from "../lib/comfort.js";
import { rankByFreshness } from "../services/calendar.js";
import { addDays, dateInShanghai } from "../services/insights.js";
import { buildRecommendations } from "../services/recommendations.js";

export const recommendationsRouter = Router();
recommendationsRouter.use(requireAuth, requireTrustedOrigin);
const replacementInput = z.object({
  baseItemIds: z.array(z.number().int().positive().safe()).min(1).max(20),
  targetItemId: z.number().int().positive().safe(),
}).strict().superRefine(({ baseItemIds, targetItemId }, ctx) => {
  if (new Set(baseItemIds).size !== baseItemIds.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["baseItemIds"], message: "当前搭配不能包含重复衣物" });
  }
  if (!baseItemIds.includes(targetItemId)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["targetItemId"], message: "待替换衣物必须在当前搭配中" });
  }
});
const input = z.object({
  sceneCode: z.string().trim().min(1).max(48),
  temperature: z.number().min(-50).max(60).optional(),
  answers: z.record(z.string(), z.string()).default({}),
  replacement: replacementInput.optional(),
}).strict();
recommendationsRouter.post("/", asyncHandler(async (req, res) => {
  const data = input.parse(req.body);
  const target = db.select().from(scene).where(and(eq(scene.code, data.sceneCode), eq(scene.status, 1))).get();
  if (!target) throw notFound("场景不存在");
  const questions = Array.isArray(target.questions) ? target.questions as Array<{ key?: unknown; options?: unknown }> : [];
  const allowed = new Map(questions.filter((q) => typeof q.key === "string" && Array.isArray(q.options)).map((q) => [q.key as string, q.options as unknown[]]));
  for (const [key, answer] of Object.entries(data.answers)) {
    if (!allowed.has(key) || !allowed.get(key)!.includes(answer)) throw badRequest(`问卷答案无效: ${key}`);
  }
  const userId = (res.locals.session as Session).user.id;
  const items = db.select().from(clothingItem).where(and(eq(clothingItem.userId, userId), eq(clothingItem.status, 1), eq(clothingItem.laundry, false), eq(clothingItem.stored, false))).all();
  const { replacement } = data;
  if (replacement && replacement.baseItemIds.some((id) => !items.some((item) => item.id === id))) {
    throw notFound("衣物不存在，或已归档、待洗、收纳中");
  }
  // 按个人体感校准温度：总觉得冷的人，同样的天气给更厚的搭配。没有足够反馈时偏移为 0。
  const comfort = userComfort(userId);
  const effective = data.temperature === undefined ? undefined : data.temperature + comfort.offset;
  const result = buildRecommendations({ scene: target, items, temperature: effective, answers: data.answers, replacement, limit: replacement ? 3 : 12 });
  // 别天天重样：多取一些候选，把最近 7 天穿过的整套、昨天今天刚穿过的单品往后排，再取前 3 套
  let ranked = result.recommendations;
  let repeated = 0;
  if (!replacement) {
    const today = dateInShanghai();
    const recent = db.select({ date: wearLog.wearDate, itemIds: wearLog.itemIds }).from(wearLog)
      .where(and(eq(wearLog.userId, userId), gte(wearLog.wearDate, addDays(today, -6)))).all()
      .map((row) => ({ date: row.date, itemIds: row.itemIds ?? [] }));
    const fresh = rankByFreshness(result.recommendations, recent, today, 3);
    ranked = fresh.list.map((item, index) => ({ ...item, id: `${target.code}-${index + 1}` }));
    repeated = fresh.repeated;
  }
  const note = comfort.offset !== 0 && effective !== undefined ? `按你的冷热感觉，温度按 ${effective}°C 参考` : "";
  const recommendations = note ? ranked.map((item) => ({ ...item, reasons: [...item.reasons, note] })) : ranked;
  ok(res, { ...result, recommendations, temperature: data.temperature ?? null, comfortOffset: comfort.offset, repeatedCount: repeated });
}));
