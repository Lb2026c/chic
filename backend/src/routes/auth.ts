import { Router } from "express";
import { auth } from "../auth.js";
import { asyncHandler } from "../lib/async-handler.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import type { Session } from "../auth.js";

export const authRouter = Router();

// 游客模式（文档 10.2 /auth/guest）：转发 better-auth 匿名登录，原样带回 Set-Cookie。
// 邮箱密码注册/登录直接用 better-auth 原生端点：
//   POST /api/auth/sign-up/email  { name, email, password }
//   POST /api/auth/sign-in/email  { email, password }
authRouter.post(
  "/guest",
  asyncHandler(async (req, res) => {
    const r = await auth.api.signInAnonymous({ headers: req.headers, asResponse: true });
    res.status(r.status);
    const cookies = r.headers.getSetCookie();
    if (cookies.length) res.setHeader("Set-Cookie", cookies);
    res.setHeader("Content-Type", r.headers.get("content-type") ?? "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.send(await r.text());
  }),
);

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (_req, res) => {
    const session = res.locals.session as Session;
    ok(res, {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      image: session.user.image,
      emailVerified: session.user.emailVerified,
      isAnonymous: session.user.isAnonymous ?? false,
    });
  }),
);