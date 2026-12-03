// 穿搭日记：每天记一条“今天这身”和分数，存在手机本地，不需要登录、不需要衣橱。
// 换手机或清除小程序数据会丢，所以页面上不把它当成永久记录。纯函数部分（不碰存储）单独导出，方便测试。

export interface DiaryPiece { category: string; subCategory?: string; colorName?: string }
export interface DiaryEntry { date: string; score: number; headline: string; scene: string; pieces: DiaryPiece[] }
export interface WeekSummary { days: number; average: number; best: DiaryEntry | null }

export const MAX_ENTRIES = 60;
const key = (userId: string) => `chic.diary.v1.${userId || "local"}`;
const pad = (value: number) => String(value).padStart(2, "0");

/** 本地日期 YYYY-MM-DD；offset 是相对今天的天数。 */
export function localDate(offset = 0, now = new Date()): string {
  const value = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

/** 同一天只留最新的一条，按日期新的在前，最多留 MAX_ENTRIES 条。 */
export function upsertEntry(list: readonly DiaryEntry[], entry: DiaryEntry, max = MAX_ENTRIES): DiaryEntry[] {
  return [entry, ...list.filter((item) => item.date !== entry.date)].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, max);
}

/** 最近 7 天（含今天）记了几天、平均几分、哪天最高。 */
export function weekSummary(list: readonly DiaryEntry[], today = localDate()): WeekSummary {
  const since = shift(today, -6);
  const week = list.filter((item) => item.date >= since && item.date <= today);
  if (!week.length) return { days: 0, average: 0, best: null };
  const average = Math.round(week.reduce((sum, item) => sum + item.score, 0) / week.length);
  const best = week.reduce((top, item) => (item.score > top.score ? item : top));
  return { days: week.length, average, best };
}

function shift(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return localDate(days, new Date(year, month - 1, day));
}

function sane(value: unknown): value is DiaryEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<DiaryEntry>;
  return typeof entry.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.date) && typeof entry.score === "number" && Array.isArray(entry.pieces);
}

export function loadDiary(userId: string): DiaryEntry[] {
  try {
    const raw = uni.getStorageSync(key(userId));
    return Array.isArray(raw) ? raw.filter(sane) : [];
  } catch { return []; }
}
export function saveDiaryEntry(userId: string, entry: DiaryEntry): DiaryEntry[] {
  const next = upsertEntry(loadDiary(userId), entry);
  try { uni.setStorageSync(key(userId), next); } catch { /* 存储满了就算了，不影响打分 */ }
  return next;
}
