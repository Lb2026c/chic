import { and, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { clothingItem } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { badRequest, notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { findStarter, STARTER } from "../services/starter.js";
import { normalizeColor } from "../services/wardrobe.js";

// 勾选式建衣橱：不用拍照，点选常见单品就算「我有」。创建出来的衣物没有照片，之后随时可以补。
export const starterRouter = Router();
starterRouter.use(requireAuth);

starterRouter.get("/", asyncHandler(async (_req, res) => { ok(res, { items: STARTER }); }));

const input = z.object({
  picks: z.array(z.object({ key: z.string().trim().min(1).max(32), colorName: z.string().trim().min(1).max(16).optional() }).strict()).min(1).max(30),
}).strict();

starterRouter.post("/", requireTrustedOrigin, asyncHandler(async (req, res) => {
  const { picks } = input.parse(req.body);
  const owner = (res.locals.session as Session).user.id;
  const unique = new Map(picks.map((pick) => [pick.key, pick]));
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
  let skipped = 0;
  db.transaction((tx) => {
    for (const { entry, colorName } of planned) {
      const key = signature(entry.category, entry.name, colorName);
      if (have.has(key)) { skipped++; continue; }
      const row = tx.insert(clothingItem).values({ userId: owner, category: entry.category, subCategory: entry.name, colorName, seasons: [...entry.seasons] })
        .returning({ id: clothingItem.id }).get();
      created.push(row.id);
      have.add(key);
    }
  });
  res.status(201);
  ok(res, { created, skipped });
}));
