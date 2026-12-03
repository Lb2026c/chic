import { and, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { scene } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { badRequest, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { friendlyRating } from "../services/praise.js";
import { colorPartners, completeOutfit, rateOutfit, suggestImprovements, suggestOutfits, type RateScene } from "../services/rating.js";

// 试搭评分：不用登录、不用衣橱、不存任何东西——传进来几件（款式 + 颜色），算完就返回。
// 评分是写死的规则，不是人工智能；每一项都会说出理由。
export const studioRouter = Router();

const piece = z.object({
  category: z.enum(["top", "bottom", "dress", "outerwear", "shoes"]),
  subCategory: z.string().trim().min(1).max(24).optional(),
  colorName: z.string().trim().min(1).max(16).optional(),
}).strict();
const look = z.object({
  sceneCode: z.string().trim().min(1).max(48).optional(),
  temperature: z.number().min(-50).max(60).optional(),
  gender: z.enum(["female", "male", "any"]).default("any"),
  pieces: z.array(piece).min(1).max(5),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.pieces.map((entry) => entry.category)).size !== value.pieces.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["pieces"], message: "同一类只能选一件" });
  }
});

function loadScene(code: string | undefined): RateScene | null {
  if (!code) return null;
  const row = db.select().from(scene).where(and(eq(scene.code, code), eq(scene.status, 1))).get();
  if (!row) throw notFound("场景不存在");
  return { code: row.code, name: row.name, formality: row.formality, forbiddenItems: row.forbiddenItems ?? [], palette: row.palette ?? [] };
}
const sceneInfo = (target: RateScene | null) => (target ? { code: target.code, name: target.name } : null);

studioRouter.post("/rate", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const data = look.parse(req.body);
  const target = loadScene(data.sceneCode);
  const input = { pieces: data.pieces, scene: target, temperature: data.temperature };
  const rating = rateOutfit(input);
  const improvements = suggestImprovements(input, rating);
  ok(res, { ...rating, scene: sceneInfo(target), temperature: data.temperature ?? null, improvements, friendly: friendlyRating(input, rating, improvements) });
}));

// 缺哪类补哪类：每一类试遍常见款式和颜色，挑总分最高的
studioRouter.post("/complete", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const data = look.parse(req.body);
  const target = loadScene(data.sceneCode);
  const result = completeOutfit({ pieces: data.pieces, scene: target, temperature: data.temperature }, data.gender);
  ok(res, { pieces: result.pieces, rating: result.rating, scene: sceneInfo(target) });
}));

// 什么都不选也行：按场合和气温直接给几套。已经选了的件保持不动，其余变花样
const suggestInput = z.object({
  sceneCode: z.string().trim().min(1).max(48).optional(),
  temperature: z.number().min(-50).max(60).optional(),
  gender: z.enum(["female", "male", "any"]).default("any"),
  pieces: z.array(piece).max(4).default([]),
  // 要几套：默认 3 套；“今日一搭”要多备几套，好每天换着来
  count: z.number().int().min(1).max(6).default(3),
}).strict().superRefine((value, ctx) => {
  if (new Set(value.pieces.map((entry) => entry.category)).size !== value.pieces.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["pieces"], message: "同一类只能选一件" });
  }
});
const SUGGEST_TTL = 10 * 60_000;
const SUGGEST_CACHE_MAX = 200;
const suggestCache = new Map<string, { value: ReturnType<typeof suggestOutfits>; expires: number }>();
studioRouter.post("/suggest", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const data = suggestInput.parse(req.body);
  const target = loadScene(data.sceneCode);
  // 同样的条件十分钟内只算一次：这个接口要试几百种组合，连点几下不该每次都重算
  const key = JSON.stringify([target?.code ?? "", data.temperature ?? null, data.gender, data.count, data.pieces.map((entry) => [entry.category, entry.subCategory ?? "", entry.colorName ?? ""])]);
  const hit = suggestCache.get(key);
  if (hit && hit.expires > Date.now()) { ok(res, { scene: sceneInfo(target), suggestions: hit.value }); return; }
  const list = suggestOutfits({ pieces: data.pieces, scene: target, temperature: data.temperature }, data.gender, data.count);
  suggestCache.delete(key);
  suggestCache.set(key, { value: list, expires: Date.now() + SUGGEST_TTL });
  while (suggestCache.size > SUGGEST_CACHE_MAX) suggestCache.delete(suggestCache.keys().next().value as string);
  ok(res, { scene: sceneInfo(target), suggestions: list });
}));

// 选一个颜色，看它和哪些颜色搭
studioRouter.get("/colors", asyncHandler(async (req, res) => {
  const { color } = z.object({ color: z.string().trim().min(1).max(16) }).strict().parse(req.query);
  const result = colorPartners(color);
  if (!result) throw badRequest("没认出这个颜色，请换一个常见的颜色名，比如 藏青、米色、酒红");
  ok(res, result);
}));
