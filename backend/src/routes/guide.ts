import { and, eq, inArray } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem, scene, userPref } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { userComfort } from "../lib/comfort.js";
import { notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireAuth, resolveSession } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { buildGuide, type GuideItem, type GuidePrefs } from "../services/guide.js";

export const STYLE_OPTIONS = ["简约", "通勤", "休闲", "优雅", "运动", "复古"] as const;

export type Gender = "female" | "male" | "any";
export function readPrefs(owner: string): { scenes: string[]; styles: string[]; avoidColors: string[]; gender: Gender; set: boolean } {
  const row = db.select().from(userPref).where(eq(userPref.userId, owner)).get();
  return { scenes: row?.scenes ?? [], styles: row?.styles ?? [], avoidColors: row?.avoidColors ?? [], gender: (row?.gender as Gender | undefined) ?? "any", set: !!row };
}

// ---------- 穿搭指南：不登录也能用；登录后会用上衣橱和偏好 ----------
export const guideRouter = Router();
const category = z.enum(["top", "bottom", "dress", "outerwear", "shoes"]);
const input = z.object({
  sceneCode: z.string().trim().min(1).max(48),
  temperature: z.number().min(-50).max(60).optional(),
  // 临时说明「我有一件…」，只用于这一次，不保存
  pieces: z.array(z.object({
    category, subCategory: z.string().trim().min(1).max(24).optional(), colorName: z.string().trim().min(1).max(16).optional(),
  }).strict()).max(6).default([]),
  // 围绕衣橱里的某几件来搭（它们一定会被用上，即使正在待洗）
  anchorItemIds: z.array(z.number().int().positive()).max(3).default([]),
  useWardrobe: z.boolean().default(true),
}).strict();

guideRouter.post("/", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const data = input.parse(req.body);
  const target = db.select().from(scene).where(and(eq(scene.code, data.sceneCode), eq(scene.status, 1))).get();
  if (!target) throw notFound("场景不存在");
  const session = await resolveSession(req.headers).catch(() => null);
  const owner = session?.user.id;

  let wardrobe: GuideItem[] = [];
  let prefs: GuidePrefs | undefined;
  let offset = 0;
  const anchorIds = owner ? [...new Set(data.anchorItemIds)] : [];
  if (owner) {
    const toGuide = (row: typeof clothingItem.$inferSelect): GuideItem => ({
      id: row.id, category: row.category, subCategory: row.subCategory, colorName: row.colorName, colorHex: row.colorHex,
      styleTags: row.styleTags, thumbUrl: row.thumbUrl, imageUrl: row.imageUrl,
    });
    if (data.useWardrobe) {
      wardrobe = db.select().from(clothingItem)
        .where(and(eq(clothingItem.userId, owner), eq(clothingItem.status, 1), eq(clothingItem.laundry, false), eq(clothingItem.stored, false))).all().map(toGuide);
    }
    if (anchorIds.length) {
      const anchors = db.select().from(clothingItem).where(and(inArray(clothingItem.id, anchorIds), eq(clothingItem.userId, owner), eq(clothingItem.status, 1))).all();
      if (anchors.length !== anchorIds.length) throw notFound("衣物不存在");
      const have = new Set(wardrobe.map((item) => item.id));
      wardrobe = [...wardrobe, ...anchors.filter((row) => !have.has(row.id)).map(toGuide)];
    }
    const saved = readPrefs(owner);
    prefs = { styles: saved.styles, avoidColors: saved.avoidColors, gender: saved.gender };
    offset = userComfort(owner).offset;
  }
  const effective = data.temperature === undefined ? undefined : data.temperature + offset;
  const result = buildGuide({
    scene: target, temperature: effective, wardrobe, anchorIds,
    pieces: data.pieces, prefs,
  });
  ok(res, {
    ...result, temperature: data.temperature ?? null, comfortOffset: offset, signedIn: !!owner,
    prefsApplied: !!prefs && (prefs.styles.length > 0 || prefs.avoidColors.length > 0),
  });
}));

// ---------- 开局三问 ----------
export const prefsRouter = Router();
prefsRouter.use(requireAuth);
const prefInput = z.object({
  scenes: z.array(z.string().trim().min(1).max(48)).max(5),
  styles: z.array(z.enum(STYLE_OPTIONS)).max(4),
  avoidColors: z.array(z.string().trim().min(1).max(12)).max(6),
  // 不传就保持原来的
  gender: z.enum(["female", "male", "any"]).optional(),
}).strict();

prefsRouter.get("/", asyncHandler(async (_req, res) => {
  ok(res, readPrefs((res.locals.session as Session).user.id));
}));
prefsRouter.put("/", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const data = prefInput.parse(req.body);
  const owner = (res.locals.session as Session).user.id;
  const scenes = [...new Set(data.scenes)];
  if (scenes.length) {
    const found = db.select({ code: scene.code }).from(scene).where(and(inArray(scene.code, scenes), eq(scene.status, 1))).all();
    if (found.length !== scenes.length) throw notFound("场景不存在");
  }
  const values = { scenes, styles: [...new Set(data.styles)], avoidColors: [...new Set(data.avoidColors)], ...(data.gender ? { gender: data.gender } : {}) };
  db.insert(userPref).values({ userId: owner, ...values })
    .onConflictDoUpdate({ target: userPref.userId, set: { ...values, updatedAt: new Date() } }).run();
  ok(res, readPrefs(owner));
}));
