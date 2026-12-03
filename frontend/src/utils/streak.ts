// 连续记录了几天。后端的日历接口一次只给一个月，所以跨月时要把上个月的日期也并进来再数。纯函数，方便测试。
const DAY = 86_400_000;
const parse = (value: string) => Date.parse(`${value}T00:00:00Z`);
export const shiftDate = (date: string, days: number) => new Date(parse(date) + days * DAY).toISOString().slice(0, 10);

/** 上个月的 YYYY-MM。 */
export function previousMonth(today: string): string {
  const [year, month] = today.split("-").map(Number) as [number, number];
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

/** 到今天为止连续记录了几天；今天还没记不算断，从昨天往前数。 */
export function streakOf(dates: ReadonlySet<string>, today: string): number {
  let cursor = dates.has(today) ? today : shiftDate(today, -1);
  let count = 0;
  while (dates.has(cursor)) { count++; cursor = shiftDate(cursor, -1); }
  return count;
}

/** 日历接口里有记录的日子。 */
export const loggedDates = (days: ReadonlyArray<{ date: string; logs: readonly unknown[] }>): string[] => days.filter((day) => day.logs.length > 0).map((day) => day.date);

/** 只有连着 2 天以上才显示，1 天不算“连续”。 */
export const streakLabel = (days: number): string => (days >= 2 ? `已连续记录 ${days} 天` : "");
