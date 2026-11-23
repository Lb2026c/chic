import { sql } from "drizzle-orm";
import { Router } from "express";
import { db } from "../db/index.js";
import { ok } from "../lib/response.js";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  ok(res, { status: "up", time: new Date().toISOString() });
});

healthRouter.get("/ready", (_req, res) => {
  try {
    db.get(sql`select 1`);
    ok(res, { status: "ready", time: new Date().toISOString() });
  } catch {
    res.status(503);
    ok(res, { status: "not_ready", time: new Date().toISOString() }, "数据库未就绪");
  }
});