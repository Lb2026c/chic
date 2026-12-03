import type { NextFunction, Request, Response } from "express";
import { AppError, ErrorCode } from "../lib/errors.js";

interface Entry { count: number; resetAt: number }
const MAX_CLIENTS = 10_000;

export function rateLimit({ windowMs, max, skip }: { windowMs: number; max: number; skip?: (req: Request) => boolean }) {
  const clients = new Map<string, Entry>();
  return (req: Request, res: Response, next: NextFunction): void => {
    if (skip?.(req)) {
      next();
      return;
    }
    const now = Date.now();
    // 已登录的按用户计数（同一个人换 IP 也躲不掉，同一个 WiFi 下的不同人也不会互相拖累）；没登录的按 IP
    const who = (res.locals.session as { user?: { id?: string } } | undefined)?.user?.id;
    const key = who ? `u:${who}` : req.ip || "unknown";
    let entry = clients.get(key);
    if (!entry || now >= entry.resetAt) {
      if (clients.size >= MAX_CLIENTS) {
        for (const [client, value] of clients) if (now >= value.resetAt) clients.delete(client);
        while (clients.size >= MAX_CLIENTS) clients.delete(clients.keys().next().value!);
      }
      entry = { count: 0, resetAt: now + windowMs };
      clients.set(key, entry);
    }
    if (entry.count >= max) {
      res.setHeader("Retry-After", String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000))));
      next(new AppError(ErrorCode.RATE_LIMITED, "请求过于频繁，请稍后重试", 429));
      return;
    }
    entry.count++;
    next();
  };
}
