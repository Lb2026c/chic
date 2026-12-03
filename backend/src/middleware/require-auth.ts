import type { IncomingHttpHeaders } from "node:http";
import type { NextFunction, Request, Response } from "express";
import { auth, type Session } from "../auth.js";
import { asyncHandler } from "../lib/async-handler.js";
import { unauthorized } from "../lib/errors.js";
import { bearerToken, sessionFromToken } from "../lib/token-session.js";

/**
 * 找出这次请求是谁：带了小程序令牌（Authorization: Bearer wx_…）就只认令牌，令牌无效就是未登录，
 * 不会再退回 Cookie；否则走 better-auth 的 Cookie 会话。
 */
export async function resolveSession(headers: IncomingHttpHeaders): Promise<Session | null> {
  const token = bearerToken(headers.authorization);
  if (token) return (sessionFromToken(token) as unknown as Session | null) ?? null;
  return (await auth.api.getSession({ headers })) as Session | null;
}

/**
 * 先把“这是谁”查出来放进 res.locals.session（没登录就不放，不报错）。
 * 放在限流前面，限流才能按用户而不是按 IP 计数；requireAuth 看到已经有了就不再重复查。
 */
export const attachSession = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  if (!res.locals.session) {
    const found = await resolveSession(req.headers).catch(() => null);
    if (found) res.locals.session = found;
  }
  next();
});

export const requireAuth = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  if (res.locals.session) { next(); return; }
  const session = await resolveSession(req.headers);
  if (!session) {
    throw unauthorized();
  }
  res.locals.session = session;
  next();
});
