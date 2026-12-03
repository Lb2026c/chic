import { and, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { db } from "../db/index.js";
import { account, reminder } from "../db/schema.js";
import { env } from "../env.js";
import { asyncHandler } from "../lib/async-handler.js";
import { badRequest } from "../lib/errors.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { requireTrustedOrigin } from "../middleware/security.js";
import { REMIND_TIME } from "../services/reminder.js";

// 早晨提醒：订阅消息。微信规定每授权一次只能发一条，所以要记「还剩几条」，用完请用户再点一下。
export const reminderRouter = Router();
reminderRouter.use(requireAuth);
reminderRouter.put("*", requireTrustedOrigin);
reminderRouter.post("*", requireTrustedOrigin);

const MAX_QUOTA = 10;
const owner = (res: import("express").Response) => (res.locals.session as Session).user.id;
const configured = () => Boolean(env.WECHAT_APPID && env.WECHAT_APPSECRET && env.WECHAT_REMINDER_TEMPLATE_ID);
const isBound = (id: string) => !!db.select({ id: account.id }).from(account).where(and(eq(account.userId, id), eq(account.providerId, "wechat"))).get();

function state(id: string) {
  const row = db.select().from(reminder).where(eq(reminder.userId, id)).get();
  const ready = configured();
  return {
    configured: ready, templateId: ready ? env.WECHAT_REMINDER_TEMPLATE_ID : "", bound: isBound(id),
    // 提醒里的天气是服务端统一按这个城市查的，不是用户所在的位置
    city: env.DEFAULT_CITY,
    enabled: row?.enabled ?? false, time: row?.remindAt ?? "07:30", quota: row?.quota ?? 0, lastSent: row?.lastSent ?? null,
  };
}
function requireReady(id: string) {
  if (!isBound(id)) throw badRequest("请先用微信登录，才能收到提醒");
  if (!configured()) throw badRequest("提醒服务还没有配置");
}

reminderRouter.get("/", asyncHandler(async (_req, res) => { ok(res, state(owner(res))); }));

reminderRouter.put("/", asyncHandler(async (req, res) => {
  const data = z.object({ enabled: z.boolean(), time: z.string().regex(REMIND_TIME, "提醒时间请选 05:00 到 11:59").optional() }).strict().parse(req.body);
  const id = owner(res);
  requireReady(id);
  const values = { enabled: data.enabled, ...(data.time ? { remindAt: data.time } : {}) };
  db.insert(reminder).values({ userId: id, ...values })
    .onConflictDoUpdate({ target: reminder.userId, set: { ...values, updatedAt: new Date() } }).run();
  ok(res, state(id));
}));

// 用户在微信弹窗里点了「允许」：多一条可用额度
reminderRouter.post("/granted", asyncHandler(async (_req, res) => {
  const id = owner(res);
  requireReady(id);
  db.insert(reminder).values({ userId: id, quota: 1 })
    .onConflictDoUpdate({ target: reminder.userId, set: { quota: sql`min(${reminder.quota} + 1, ${MAX_QUOTA})`, updatedAt: new Date() } }).run();
  ok(res, state(id));
}));
