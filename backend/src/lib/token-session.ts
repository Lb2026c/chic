import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, asc, eq, gt, like, lt, ne } from "drizzle-orm";
import { db } from "../db/index.js";
import { session, user } from "../db/schema.js";

// 小程序登录用的令牌：放在 Authorization: Bearer 里，不依赖 Cookie（真机上 Cookie 并不可靠）。
// 令牌存在 better-auth 的 session 表里，但库里只存它的哈希（wxh_ 开头）：备份或数据库泄露时，拿不到能直接用的令牌。
// 别的登录方式的会话令牌不能当 Bearer 用。
export const TOKEN_PREFIX = "wx_";
export const HASH_PREFIX = "wxh_";
export const TOKEN_TTL_MS = 30 * 24 * 3_600_000;
/** 从签发起最多 90 天，常用也不会无限续期；到期后小程序会自动重新登录 */
export const TOKEN_MAX_AGE_MS = 90 * 24 * 3_600_000;
/** 每个账号同时最多 10 个登录（也就是 10 台设备），再登录就挤掉最旧的 */
export const MAX_TOKENS_PER_USER = 10;
const RENEW_AFTER_MS = 24 * 3_600_000;

export const hashToken = (raw: string) => `${HASH_PREFIX}${createHash("sha256").update(raw).digest("hex")}`;

export function issueToken(userId: string, now: number = Date.now()): string {
  const raw = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  db.transaction((tx) => {
    const mine = tx.select({ id: session.id }).from(session).where(and(eq(session.userId, userId), like(session.token, `${HASH_PREFIX}%`))).orderBy(asc(session.createdAt)).all();
    const excess = mine.length - (MAX_TOKENS_PER_USER - 1);
    for (const row of mine.slice(0, Math.max(0, excess))) tx.delete(session).where(eq(session.id, row.id)).run();
    tx.insert(session).values({
      id: randomUUID(), token: hashToken(raw), userId, expiresAt: new Date(now + TOKEN_TTL_MS), createdAt: new Date(now), updatedAt: new Date(now),
    }).run();
  });
  return raw;
}

export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(wx_[A-Za-z0-9_-]{20,80})$/.exec(header ?? "");
  return match ? (match[1] as string) : null;
}

export function sessionFromToken(raw: string, now: number = Date.now()) {
  const row = db.select().from(session).where(and(eq(session.token, hashToken(raw)), gt(session.expiresAt, new Date(now)))).get();
  if (!row) return null;
  // 绝对寿命：不管用得多勤，超过 90 天就作废
  if (now - row.createdAt.getTime() > TOKEN_MAX_AGE_MS) {
    db.delete(session).where(eq(session.id, row.id)).run();
    return null;
  }
  const owner = db.select().from(user).where(eq(user.id, row.userId)).get();
  if (!owner) return null;
  // 用得多就一直有效（直到绝对寿命）：超过一天没续期就把到期时间往后推
  if (row.expiresAt.getTime() - now < TOKEN_TTL_MS - RENEW_AFTER_MS) {
    const next = Math.min(now + TOKEN_TTL_MS, row.createdAt.getTime() + TOKEN_MAX_AGE_MS);
    db.update(session).set({ expiresAt: new Date(next), updatedAt: new Date(now) }).where(eq(session.id, row.id)).run();
  }
  return { session: row, user: owner };
}

export function revokeToken(raw: string): boolean {
  return db.delete(session).where(eq(session.token, hashToken(raw))).returning({ id: session.id }).all().length > 0;
}

/** 退出其他设备：删掉这个账号除当前会话以外的全部登录（令牌和 Cookie 会话都算），返回删了几个 */
export function revokeOtherSessions(userId: string, keepSessionId: string): number {
  return db.delete(session).where(and(eq(session.userId, userId), ne(session.id, keepSessionId))).returning({ id: session.id }).all().length;
}

export function purgeExpiredSessions(now: number = Date.now()): number {
  return db.delete(session).where(lt(session.expiresAt, new Date(now))).returning({ id: session.id }).all().length;
}
