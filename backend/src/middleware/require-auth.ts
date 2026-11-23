import type { NextFunction, Request, Response } from "express";
import { auth, type Session } from "../auth.js";
import { asyncHandler } from "../lib/async-handler.js";
import { unauthorized } from "../lib/errors.js";

export const requireAuth = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) {
    throw unauthorized();
  }
  res.locals.session = session as Session;
  next();
});