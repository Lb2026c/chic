import assert from "node:assert/strict";
import { test } from "node:test";
import { localDate, upsertEntry, weekSummary, type DiaryEntry } from "../src/utils/diary";

const entry = (date: string, score: number): DiaryEntry => ({ date, score, headline: "配色：很协调", scene: "日常通勤", pieces: [{ category: "top", colorName: "白色" }] });

test("日记：同一天只留最新一条，新的在前", () => {
  let list = upsertEntry([], entry("2026-12-01", 70));
  list = upsertEntry(list, entry("2026-11-30", 80));
  list = upsertEntry(list, entry("2026-12-01", 88));
  assert.deepEqual(list.map((item) => [item.date, item.score]), [["2026-12-01", 88], ["2026-11-30", 80]]);
});

test("日记：最多保留指定条数，丢掉最旧的", () => {
  let list: DiaryEntry[] = [];
  for (let day = 1; day <= 5; day++) list = upsertEntry(list, entry(`2026-11-0${day}`, 60 + day), 3);
  assert.deepEqual(list.map((item) => item.date), ["2026-11-05", "2026-11-04", "2026-11-03"]);
});

test("本周：只算最近 7 天（含今天），平均分四舍五入，找出最高的一天", () => {
  const list = [entry("2026-12-01", 90), entry("2026-11-29", 81), entry("2026-11-25", 70), entry("2026-11-24", 40), entry("2026-12-02", 99)];
  const week = weekSummary(list, "2026-12-01");
  // 11-25 到 12-01 是 7 天；11-24 和未来的 12-02 都不算
  assert.equal(week.days, 3);
  assert.equal(week.average, 80);
  assert.equal(week.best?.date, "2026-12-01");
});

test("本周：一条都没有时是 0 天，不给平均分", () => {
  assert.deepEqual(weekSummary([], "2026-12-01"), { days: 0, average: 0, best: null });
});

test("本地日期：按本地的年月日，跨月跨年也对", () => {
  assert.equal(localDate(0, new Date(2026, 11, 1, 23, 59)), "2026-12-01");
  assert.equal(localDate(-1, new Date(2026, 11, 1)), "2026-11-30");
  assert.equal(localDate(1, new Date(2026, 11, 31)), "2027-01-01");
});
