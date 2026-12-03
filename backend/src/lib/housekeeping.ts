import { and, isNull, lt, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { plan, report, wardrobeShare, wearLog } from "../db/schema.js";
import { env } from "../env.js";
import { addDays, dateInShanghai } from "../services/insights.js";
import { deleteUserAccount } from "./account.js";
export { purgeExpiredSessions } from "./token-session.js";

/**
 * 清掉过期数据：没人用且已过期的邀请码、已经过去一个月的日程。
 * 穿着记录和举报记录按保留期限另外清理，见 purgeByRetention。
 */
export function purgeExpired(now: number = Date.now()): { invites: number; plans: number } {
  const invites = db.delete(wardrobeShare).where(and(isNull(wardrobeShare.viewerId), lt(wardrobeShare.expiresAt, now))).returning({ id: wardrobeShare.id }).all().length;
  const plans = db.delete(plan).where(lt(plan.planDate, addDays(dateInShanghai(now), -30))).returning({ id: plan.id }).all().length;
  return { invites, plans };
}

/**
 * 清理久未使用的游客账号：最后一个登录会话过期已超过 30 天（也就是至少两个月没打开过），
 * 或者从来没有会话且创建超过 30 天。连同他们的图片文件一起删。每次最多处理 200 个。
 */
export async function purgeStaleGuests(now: number = Date.now()): Promise<number> {
  const cutoff = now - 30 * 86_400_000;
  const rows = db.all<{ id: string }>(sql`select u.id as id from "user" u
    where u.is_anonymous = 1
    and coalesce((select max(s.expires_at) from session s where s.user_id = u.id), u.created_at) < ${cutoff}
    limit 200`);
  let removed = 0;
  for (const row of rows) if ((await deleteUserAccount(row.id)).deleted) removed++;
  return removed;
}

/**
 * 按保留期限清理：穿着记录超过 WEAR_LOG_RETENTION_DAYS（默认 730 天，0 = 不删）、举报记录超过 REPORT_RETENTION_DAYS（默认 180 天）。
 * 衣物上累计的穿着次数不受影响。
 */
export function purgeByRetention(now: number = Date.now()): { wearLogs: number; reports: number } {
  const wearLogs = env.WEAR_LOG_RETENTION_DAYS > 0
    ? db.delete(wearLog).where(lt(wearLog.wearDate, addDays(dateInShanghai(now), -env.WEAR_LOG_RETENTION_DAYS))).returning({ id: wearLog.id }).all().length
    : 0;
  const reports = db.delete(report).where(lt(report.createdAt, new Date(now - env.REPORT_RETENTION_DAYS * 86_400_000))).returning({ id: report.id }).all().length;
  return { wearLogs, reports };
}
