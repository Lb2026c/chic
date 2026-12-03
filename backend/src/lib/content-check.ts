import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../db/index.js";
import { account } from "../db/schema.js";
import { env } from "../env.js";
import { AppError, ErrorCode } from "./errors.js";
import { createContentChecker, type ContentChecker } from "../services/content-safety.js";
import { createTokenProvider } from "../services/wechat.js";

// 内容安全检测：配了微信密钥才启用；开发环境没配就直接放行。
// 检测服务出错时放行（只记日志），明确判定有风险才拦截。
let checker: ContentChecker | null | undefined;
function active(): ContentChecker | null {
  if (checker !== undefined) return checker;
  checker = env.WECHAT_CONTENT_CHECK && env.WECHAT_APPID && env.WECHAT_APPSECRET && env.NODE_ENV !== "test"
    ? createContentChecker(createTokenProvider({ appid: env.WECHAT_APPID, secret: env.WECHAT_APPSECRET }))
    : null;
  return checker;
}
/** 测试里换成假的检测器；传 null 表示关闭，传 undefined 恢复按环境变量决定 */
export function useContentChecker(next: ContentChecker | null | undefined): void { checker = next; }

const RISKY_MESSAGE = "内容可能包含不适合展示的信息，请修改后重试";
const risky = () => new AppError(ErrorCode.BAD_REQUEST, RISKY_MESSAGE, 400);
let warnedAt = 0;
function warn(what: string) {
  // 检测服务出错时每分钟最多记一条，避免日志被刷
  if (Date.now() - warnedAt > 60_000) { warnedAt = Date.now(); console.warn(`内容安全检测暂时不可用（${what}），本次放行`); }
}

/** scene：1 资料，2 评论，3 论坛，4 社交日志。没有 openid（没用微信登录过）的账号无法做文字检测，跳过。 */
export async function assertTextSafe(userId: string, texts: ReadonlyArray<string | null | undefined>, scene: 1 | 2 | 3 | 4 = 1): Promise<void> {
  const service = active();
  if (!service) return;
  const content = texts.map((value) => value?.trim()).filter(Boolean).join("\n");
  if (!content) return;
  const identity = db.select({ openid: account.accountId }).from(account).where(and(eq(account.userId, userId), eq(account.providerId, "wechat"))).get();
  if (!identity) return;
  const verdict = await service.text({ openid: identity.openid, scene, content });
  if (verdict === "risky") throw risky();
  if (verdict === "error") warn("文字");
}

/** 检测图片：先缩到 750x850 以内、1MB 以内再上传检测 */
export async function assertImageSafe(source: Buffer): Promise<void> {
  const service = active();
  if (!service) return;
  let small: Buffer;
  try { small = await sharp(source).resize({ width: 750, height: 850, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer(); }
  catch { return; }
  if (small.length > 1_000_000) return;
  const verdict = await service.image(small);
  if (verdict === "risky") throw risky();
  if (verdict === "error") warn("图片");
}
