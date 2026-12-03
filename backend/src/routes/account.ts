import { Router } from "express";
import { z } from "zod";
import type { Session } from "../auth.js";
import { asyncHandler } from "../lib/async-handler.js";
import { deleteUserAccount, exportUserData } from "../lib/account.js";
import { ok } from "../lib/response.js";
import { requireAuth } from "../middleware/require-auth.js";
import { revokeOtherSessions } from "../lib/token-session.js";
import { requireTrustedOrigin } from "../middleware/security.js";

// 账号数据：导出和注销。注销不可恢复，所以必须带确认文字。
export const accountRouter = Router();
accountRouter.use(requireAuth);
accountRouter.delete("*", requireTrustedOrigin);

export const DELETE_CONFIRM = "删除账号";

accountRouter.get("/export", asyncHandler(async (_req, res) => {
  ok(res, exportUserData((res.locals.session as Session).user.id));
}));

accountRouter.delete("/", asyncHandler(async (req, res) => {
  const { confirm } = z.object({ confirm: z.literal(DELETE_CONFIRM, { errorMap: () => ({ message: `请输入“${DELETE_CONFIRM}”确认` }) }) }).strict().parse(req.body);
  void confirm;
  const result = await deleteUserAccount((res.locals.session as Session).user.id);
  ok(res, result);
}));

// 退出其他设备：只留下当前这个登录，别的设备（令牌和 Cookie 会话）全部作废
accountRouter.delete("/sessions/others", asyncHandler(async (_req, res) => {
  const current = res.locals.session as Session;
  ok(res, { revoked: revokeOtherSessions(current.user.id, current.session.id) });
}));
