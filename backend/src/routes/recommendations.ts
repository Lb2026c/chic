import { and, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, scene } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { badRequest, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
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
  const items = db.select().from(clothingItem).where(and(eq(clothingItem.userId, userId), eq(clothingItem.status, 1))).all();
  const { replacement } = data;
  if (replacement && replacement.baseItemIds.some((id) => !items.some((item) => item.id === id))) {
    throw notFound("衣物不存在或已归档");
  }
  ok(res, buildRecommendations({ scene: target, items, temperature: data.temperature, answers: data.answers, replacement }));
}));
