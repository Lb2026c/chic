export const ErrorCode = {
  OK: 0,
  BAD_REQUEST: 40001,
  UNAUTHORIZED: 40101,
  FORBIDDEN: 40301,
  NOT_FOUND: 40401,
  DUPLICATE: 40901,
  STATE_CONFLICT: 40902,
  RATE_LIMITED: 42901,
  QUEUE_FULL: 42902,
  QUOTA_EXHAUSTED: 40201,
  INTERNAL: 50001,
  AI_BUSY: 50010,
  AUDIT_REJECTED: 50020,
  TRYON_FAILED: 50030,
  PHOTO_INVALID: 50031,
  TRYON_EXPIRED: 50032,
} as const;

export class AppError extends Error {
  constructor(
    public code: number,
    message: string,
    public httpStatus = 400,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const badRequest = (msg = "参数错误") => new AppError(ErrorCode.BAD_REQUEST, msg, 400);
export const unauthorized = (msg = "未登录或登录已失效") =>
  new AppError(ErrorCode.UNAUTHORIZED, msg, 401);
export const notFound = (msg = "资源不存在") => new AppError(ErrorCode.NOT_FOUND, msg, 404);