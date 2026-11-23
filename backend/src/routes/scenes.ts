import { asc, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../db/index.js";
import { scene } from "../db/schema.js";
import { asyncHandler } from "../lib/async-handler.js";
import { notFound } from "../lib/errors.js";
import { ok } from "../lib/response.js";

export const scenesRouter = Router();

scenesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(scene)
      .where(eq(scene.status, 1))
      .orderBy(asc(scene.sort), asc(scene.id));
    ok(res, rows);
  }),
);

const codeSchema = z.object({ code: z.string().min(1).max(48) });

scenesRouter.get(
  "/:code",
  asyncHandler(async (req, res) => {
    const { code } = codeSchema.parse(req.params);
    const row = await db.select().from(scene).where(eq(scene.code, code)).get();
    if (!row || row.status !== 1) throw notFound("场景不存在");
    ok(res, row);
  }),
);