import type { NextFunction, Request, Response } from "express";
import { env } from "../env.js";
import { AppError, ErrorCode } from "../lib/errors.js";

export function requireTrustedOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.get("origin");
  const allowed = new Set([env.FRONTEND_ORIGIN, new URL(env.BETTER_AUTH_URL).origin]);
  if (!origin || !allowed.has(origin)) {
    next(new AppError(ErrorCode.FORBIDDEN, "请求来源不受信任", 403));
    return;
  }
  next();
}
