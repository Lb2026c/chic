import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { isProd } from "../env.js";
import { AppError, ErrorCode } from "../lib/errors.js";
import { fail } from "../lib/response.js";

export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) { next(err); return; }
  if (err instanceof AppError) { fail(res, err.code, err.message, err.httpStatus); return; }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    fail(res, ErrorCode.BAD_REQUEST, first ? `${first.path.join(".") || "参数"}: ${first.message}` : "参数错误", 400);
    return;
  }
  const error = err as { type?: unknown; status?: unknown; name?: unknown } | null;
  if (error?.type === "entity.parse.failed") { fail(res, ErrorCode.BAD_REQUEST, "JSON 格式错误", 400); return; }
  if (error?.type === "entity.too.large") { fail(res, ErrorCode.BAD_REQUEST, "请求体超过限制", 413); return; }
  console.error(JSON.stringify({ traceId: res.locals.traceId ?? "", method: req.method, path: req.path, errorType: typeof error?.name === "string" ? error.name : "UnknownError" }));
  if (!isProd) console.error(err);
  fail(res, ErrorCode.INTERNAL, "服务内部错误", 500);
}
