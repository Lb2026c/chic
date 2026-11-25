import type { NextFunction, Request, Response } from "express";
import { env, isProd } from "../env.js";
import { AppError, ErrorCode } from "../lib/errors.js";

// 纯 JSON/图片 API 的基础响应头（不引入额外依赖）。
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  // 前端与小程序跨源加载私有图片，默认 same-origin 会被浏览器拦截
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  // 生产环境强制 HTTPS（env 已校验），本地开发不发送，避免污染 localhost
  if (isProd) res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  next();
}

export function requireTrustedOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.get("origin");
  const allowed = new Set([env.FRONTEND_ORIGIN, new URL(env.BETTER_AUTH_URL).origin]);
  if (!origin || !allowed.has(origin)) {
    next(new AppError(ErrorCode.FORBIDDEN, "请求来源不受信任", 403));
    return;
  }
  next();
}
