import assert from "node:assert/strict";
import { test } from "node:test";
import { loggedDates, previousMonth, shiftDate, streakLabel, streakOf } from "../src/utils/streak";
import { wearLabel } from "../src/utils/wearLabel";
import { DISMISS_DAYS, shouldAskGender } from "../src/utils/askGender";

test("连续记录：今天记了从今天数，今天还没记从昨天数，断了就归零；能跨月、跨年", () => {
  assert.equal(streakOf(new Set(["2026-12-03", "2026-12-02", "2026-12-01"]), "2026-12-03"), 3);
  assert.equal(streakOf(new Set(["2026-12-02", "2026-12-01"]), "2026-12-03"), 2, "今天还没记不算断");
  assert.equal(streakOf(new Set(["2026-12-01"]), "2026-12-03"), 0, "昨天也没记就断了");
  assert.equal(streakOf(new Set(), "2026-12-03"), 0);
  assert.equal(streakOf(new Set(["2026-12-02", "2026-12-01", "2026-11-30", "2026-11-29"]), "2026-12-02"), 4, "跨月");
  assert.equal(streakOf(new Set(["2027-01-01", "2026-12-31"]), "2027-01-01"), 2, "跨年");
});

test("连续记录：日期运算、上个月、只取有记录的日子、什么时候才显示", () => {
  assert.equal(shiftDate("2026-03-01", -1), "2026-02-28");
  assert.equal(shiftDate("2028-03-01", -1), "2028-02-29");
  assert.equal(previousMonth("2026-12-03"), "2026-11");
  assert.equal(previousMonth("2027-01-15"), "2026-12");
  assert.deepEqual(loggedDates([{ date: "2026-12-01", logs: [{}] }, { date: "2026-12-02", logs: [] }, { date: "2026-12-03", logs: [{}, {}] }]), ["2026-12-01", "2026-12-03"]);
  assert.equal(streakLabel(0), "");
  assert.equal(streakLabel(1), "");
  assert.equal(streakLabel(2), "已连续记录 2 天");
  assert.equal(streakLabel(30), "已连续记录 30 天");
});

test("衣橱卡片：穿过几次——0 次要说“还没穿过”，没有数据就不显示", () => {
  assert.equal(wearLabel(0), "还没穿过");
  assert.equal(wearLabel(1), "穿过 1 次");
  assert.equal(wearLabel(12), "穿过 12 次");
  assert.equal(wearLabel(3.9), "穿过 3 次");
  assert.equal(wearLabel(undefined), "");
  assert.equal(wearLabel(null), "");
  assert.equal(wearLabel(-1), "");
  assert.equal(wearLabel(Number.NaN), "");
});

test("首页问穿搭类型：登录了、没设置过偏好、没点过“先不用”才问；点过的两周后再问", () => {
  const now = 1_700_000_000_000;
  const ask = (signedIn: boolean, prefsSet: boolean | null, dismissedAt = 0) => shouldAskGender({ signedIn, prefsSet, dismissedAt, now });
  assert.equal(ask(true, false), true);
  assert.equal(ask(false, false), false, "没登录不问");
  assert.equal(ask(true, true), false, "设置过了不问");
  assert.equal(ask(true, null), false, "没读到偏好就不问，免得问了又重复");
  assert.equal(ask(true, false, now - 86_400_000), false, "昨天点过先不用");
  assert.equal(ask(true, false, now - DISMISS_DAYS * 86_400_000), true, "两周后再问");
});
