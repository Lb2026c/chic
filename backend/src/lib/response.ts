import type { Response } from "express";

export interface Envelope<T> {
  code: number;
  message: string;
  data: T;
  traceId: string;
}

export function ok<T>(res: Response, data: T, message = "ok"): void {
  const body: Envelope<T> = {
    code: 0,
    message,
    data,
    traceId: res.locals.traceId ?? "",
  };
  res.json(body);
}

export function fail(res: Response, code: number, message: string, httpStatus = 400): void {
  const body: Envelope<null> = {
    code,
    message,
    data: null,
    traceId: res.locals.traceId ?? "",
  };
  res.status(httpStatus).json(body);
}