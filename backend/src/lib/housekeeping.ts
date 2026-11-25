import { and, isNull, lt } from "drizzle-orm";
import { db } from "../db/index.js";
import { plan, wardrobeShare } from "../db/schema.js";
import { addDays, dateInShanghai } from "../services/insights.js";
export { purgeExpiredSessions } from "./token-session.js";

/**
 * 清掉过期数据：没人用且已过期的邀请码、已经过去一个月的日程。
 * 穿着记录不清：体感校准和「没穿过的衣物」统计要用。
 */
export function purgeExpired(now: number = Date.now()): { invites: number; plans: number } {
  const invites = db.delete(wardrobeShare).where(and(isNull(wardrobeShare.viewerId), lt(wardrobeShare.expiresAt, now))).returning({ id: wardrobeShare.id }).all().length;
  const plans = db.delete(plan).where(lt(plan.planDate, addDays(dateInShanghai(now), -30))).returning({ id: plan.id }).all().length;
  return { invites, plans };
}
