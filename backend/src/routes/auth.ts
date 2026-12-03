import { createHash, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { auth, type Session } from "../auth.js";
import { db } from "../db/index.js";
import { account, user } from "../db/schema.js";
import { env, guestEnabled, isProd } from "../env.js";
import { asyncHandler } from "../lib/async-handler.js";
import { AppError, ErrorCode, badRequest } from "../lib/errors.js";
import { moveUserData } from "../lib/link-account.js";
import { ok } from "../lib/response.js";
import { bearerToken, issueToken, revokeToken } from "../lib/token-session.js";
import { requireAuth, resolveSession } from "../middleware/require-auth.js";
import { WechatError, code2Session } from "../services/wechat.js";

export const authRouter = Router();

const publicUser = (row: { id: string; name: string; email: string; image?: string | null; emailVerified: boolean; isAnonymous?: boolean | null }) => ({
  id: row.id, name: row.name, email: row.email, image: row.image ?? null, emailVerified: row.emailVerified, isAnonymous: row.isAnonymous ?? false,
});

// 游客模式（文档 10.2 /auth/guest）：转发 better-auth 匿名登录，原样带回 Set-Cookie。
// 邮箱密码注册/登录直接用 better-auth 原生端点：
//   POST /api/auth/sign-up/email  { name, email, password }
//   POST /api/auth/sign-in/email  { email, password }
authRouter.post(
  "/guest",
  asyncHandler(async (req, res) => {
    if (!guestEnabled) throw new AppError(ErrorCode.FORBIDDEN, "当前不开放游客体验，请用微信登录", 403);
    const r = await auth.api.signInAnonymous({ headers: req.headers, asResponse: true });
    res.status(r.status);
    const cookies = r.headers.getSetCookie();
    if (cookies.length) res.setHeader("Set-Cookie", cookies);
    res.setHeader("Content-Type", r.headers.get("content-type") ?? "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.send(await r.text());
  }),
);

// 微信登录：小程序 wx.login 拿到 code，这里换 openid，找到或建立账号，返回一个令牌（之后放在 Authorization: Bearer 里）。
// 请求时如果当前是游客，游客的衣橱、搭配等会一起并入这个微信账号。
const wechatInput = z.object({
  code: z.string().trim().min(1).max(128),
  // 本地调试时用来区分设备；正式环境不使用
  deviceId: z.string().regex(/^[\w-]{8,64}$/).optional(),
}).strict();

async function resolveOpenid(code: string, deviceId: string | undefined): Promise<string> {
  if (env.WECHAT_APPID && env.WECHAT_APPSECRET) {
    try { return (await code2Session({ appid: env.WECHAT_APPID, secret: env.WECHAT_APPSECRET }, code)).openid; }
    catch (error) {
      if (error instanceof WechatError) throw new AppError(ErrorCode.BAD_REQUEST, "微信登录失败，请重试", 400);
      throw error;
    }
  }
  if (isProd) throw new AppError(ErrorCode.INTERNAL, "微信登录尚未配置", 503);
  if (!deviceId) throw badRequest("本地调试需要提供 deviceId");
  return `dev-${deviceId}`;
}

authRouter.post(
  "/wechat",
  asyncHandler(async (req, res) => {
    const { code, deviceId } = wechatInput.parse(req.body);
    const openid = await resolveOpenid(code, deviceId);

    const identity = db.select().from(account).where(and(eq(account.providerId, "wechat"), eq(account.accountId, openid))).get();
    let owner = identity ? db.select().from(user).where(eq(user.id, identity.userId)).get() : undefined;
    const isNew = !owner;
    if (!owner) {
      const id = randomUUID();
      const now = new Date();
      // 邮箱是必填且唯一的：用 openid 的摘要造一个不会真的送达的占位地址
      const email = `${createHash("sha256").update(openid).digest("hex").slice(0, 24)}@wechat.invalid`;
      owner = db.transaction((tx) => {
        const created = tx.insert(user).values({ id, name: "微信用户", email, emailVerified: false, isAnonymous: false }).returning().get();
        tx.insert(account).values({ id: randomUUID(), accountId: openid, providerId: "wechat", userId: id, createdAt: now, updatedAt: now }).run();
        return created;
      });
    }

    // 当前如果是游客：把游客的数据并过来，再删掉游客账号
    const current = await resolveSession(req.headers).catch(() => null);
    if (current?.user.isAnonymous && current.user.id !== owner.id) {
      moveUserData(current.user.id, owner.id);
      db.delete(user).where(eq(user.id, current.user.id)).run();
    }

    ok(res, { token: issueToken(owner.id), isNew, user: publicUser(owner) });
  }),
);

// 退出：作废令牌（Cookie 登录的退出走 better-auth 自己的 /api/auth/sign-out）
authRouter.delete(
  "/token",
  asyncHandler(async (req, res) => {
    const token = bearerToken(req.headers.authorization);
    ok(res, { revoked: token ? revokeToken(token) : false });
  }),
);

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const session = res.locals.session as Session;
    ok(res, publicUser(session.user));
  }),
);
