import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export function trace(req: Request, res: Response, next: NextFunction): void {
  const traceId = (req.headers["x-trace-id"] as string) || `tr_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  res.locals.traceId = traceId;
  res.setHeader("X-Trace-Id", traceId);
  next();
}