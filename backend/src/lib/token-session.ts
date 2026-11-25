import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import { db } from "../db/index.js";
import { session, user } from "../db/schema.js";

// 小程序登录用的令牌：放在 Authorization: Bearer 里，不依赖 Cookie（真机上 Cookie 并不可靠）。
// 令牌存在 better-auth 的 session 表里，用 wx_ 前缀和别的登录方式区分；别的登录方式的会话令牌不能当 Bearer 用。
export const TOKEN_PREFIX = "wx_";
export const TOKEN_TTL_MS = 30 * 24 * 3_600_000;
const RENEW_AFTER_MS = 24 * 3_600_000;

export function issueToken(userId: string, now: number = Date.now()): string {
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  db.insert(session).values({
    id: randomUUID(), token, userId, expiresAt: new Date(now + TOKEN_TTL_MS), createdAt: new Date(now), updatedAt: new Date(now),
  }).run();
  return token;
}

export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(wx_[A-Za-z0-9_-]{20,80})$/.exec(header ?? "");
  return match ? (match[1] as string) : null;
}

export function sessionFromToken(token: string, now: number = Date.now()) {
  const row = db.select().from(session).where(and(eq(session.token, token), gt(session.expiresAt, new Date(now)))).get();
  if (!row) return null;
  const owner = db.select().from(user).where(eq(user.id, row.userId)).get();
  if (!owner) return null;
  // 用得多就一直有效：超过一天没续期就把到期时间往后推
  if (row.expiresAt.getTime() - now < TOKEN_TTL_MS - RENEW_AFTER_MS) {
    db.update(session).set({ expiresAt: new Date(now + TOKEN_TTL_MS), updatedAt: new Date(now) }).where(eq(session.id, row.id)).run();
  }
  return { session: row, user: owner };
}

export function revokeToken(token: string): boolean {
  return db.delete(session).where(eq(session.token, token)).returning({ id: session.id }).all().length > 0;
}

export function purgeExpiredSessions(now: number = Date.now()): number {
  return db.delete(session).where(lt(session.expiresAt, new Date(now))).returning({ id: session.id }).all().length;
}
