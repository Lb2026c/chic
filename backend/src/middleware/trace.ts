import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export function trace(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers["x-trace-id"];
  // 只接受常见的追踪 ID 格式，避免客户端塞入超长或奇怪的内容并原样回显
  const traceId = typeof incoming === "string" && /^[\w-]{1,64}$/.test(incoming) ? incoming : `tr_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  res.locals.traceId = traceId;
  res.setHeader("X-Trace-Id", traceId);
  next();
}