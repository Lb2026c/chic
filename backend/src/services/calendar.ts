// 穿搭日历、连续记录、「别天天重样」的纯逻辑。不依赖 env / db，便于单元测试。
// 日期一律是上海时区的 YYYY-MM-DD 字符串。

const DAY = 86_400_000;
const parseDay = (value: string) => Date.parse(`${value}T00:00:00Z`);

export function daysBetween(from: string, to: string): number {
  return Math.round((parseDay(to) - parseDay(from)) / DAY);
}
export function addDaysTo(date: string, days: number): string {
  return new Date(parseDay(date) + days * DAY).toISOString().slice(0, 10);
}
export function daysInMonth(month: string): number {
  const [year, value] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, value, 0)).getUTCDate();
}
/** 这个月 1 号是星期几（0 = 周日） */
export function firstWeekday(month: string): number {
  return new Date(parseDay(`${month}-01`)).getUTCDay();
}

/** 到今天为止连续记录了几天。今天还没记录不算断：从昨天往前数。 */
export function computeStreak(dates: ReadonlySet<string>, today: string): number {
  let cursor = dates.has(today) ? today : addDaysTo(today, -1);
  let streak = 0;
  while (dates.has(cursor)) { streak++; cursor = addDaysTo(cursor, -1); }
  return streak;
}

export interface CalendarLog { wearDate: string; itemIds: number[]; outfitId: number | null }
export interface MonthStats {
  daysLogged: number; daysInMonth: number; elapsedDays: number;
  topItem: { id: number; count: number } | null;
  topOutfit: { id: number; count: number } | null;
}
function topOf(counts: Map<number, number>): { id: number; count: number } | null {
  let best: { id: number; count: number } | null = null;
  for (const [id, count] of counts) if (!best || count > best.count || (count === best.count && id < best.id)) best = { id, count };
  // 只穿过一次不算「穿得最多」
  return best && best.count >= 2 ? best : null;
}
export function monthStats(month: string, logs: readonly CalendarLog[], today: string): MonthStats {
  const total = daysInMonth(month);
  const last = `${month}-${String(total).padStart(2, "0")}`;
  const elapsedDays = today > last ? total : today < `${month}-01` ? 0 : Number(today.slice(8, 10));
  const items = new Map<number, number>();
  const outfits = new Map<number, number>();
  for (const log of logs) {
    for (const id of new Set(log.itemIds)) items.set(id, (items.get(id) ?? 0) + 1);
    if (log.outfitId != null) outfits.set(log.outfitId, (outfits.get(log.outfitId) ?? 0) + 1);
  }
  return { daysLogged: new Set(logs.map((log) => log.wearDate)).size, daysInMonth: total, elapsedDays, topItem: topOf(items), topOutfit: topOf(outfits) };
}

// ---------- 推荐别天天重样 ----------
export interface RecentWear { date: string; itemIds: number[] }
const keyOf = (ids: readonly number[]) => [...new Set(ids)].sort((a, b) => a - b).join(",");

/**
 * 给候选搭配按「新鲜程度」重新排序，再取前 limit 个：
 * - 最近 7 天穿过完全一样的一套 → 排最后；
 * - 里面有今天或昨天刚穿过的单品 → 排在没有重复的后面；
 * 没有重复的保持原来的先后顺序。给重复的加一句说明，用户知道为什么它排后面。
 */
export function rankByFreshness<T extends { itemIds: number[]; reasons: string[] }>(
  list: readonly T[], recent: readonly RecentWear[], today: string, limit: number,
): { list: T[]; repeated: number } {
  const penalized = list.map((entry, order) => {
    const key = keyOf(entry.itemIds);
    const sameSet = recent.filter((wear) => keyOf(wear.itemIds) === key).map((wear) => daysBetween(wear.date, today));
    const lastItem = new Map<number, number>();
    for (const wear of recent) {
      const ago = daysBetween(wear.date, today);
      for (const id of wear.itemIds) lastItem.set(id, Math.min(lastItem.get(id) ?? Infinity, ago));
    }
    const fresh = entry.itemIds.filter((id) => (lastItem.get(id) ?? Infinity) <= 1);
    const penalty = sameSet.length ? 2 : fresh.length ? 1 : 0;
    let note = "";
    if (sameSet.length) { const ago = Math.min(...sameSet); note = ago === 0 ? "这一套今天已经穿过了" : `这一套 ${ago} 天前穿过`; }
    else if (fresh.length) note = `里面有 ${fresh.length} 件昨天或今天刚穿过`;
    return { entry, order, penalty, note };
  });
  penalized.sort((a, b) => a.penalty - b.penalty || a.order - b.order);
  const picked = penalized.slice(0, limit).map(({ entry, note }) => (note ? { ...entry, reasons: [...entry.reasons, note] } : entry));
  return { list: picked, repeated: penalized.slice(0, limit).filter((value) => value.penalty > 0).length };
}
