import assert from "node:assert/strict";
import { test } from "node:test";
import { guestKeepLevel, guestKeepText, NUDGE_FROM, ownCount, snoozeFor, STRONG_FROM } from "../src/utils/guestKeep";

const now = 1_700_000_000_000;
const guest = (own: number | null, snoozedUntil = 0, isGuest = true) => guestKeepLevel({ isGuest, own, snoozedUntil, now });

test("游客保护：只数自己录的，带“示例”标签的不算；读不到就不算", () => {
  assert.equal(ownCount(24, [{ name: "示例", count: 19 }, { name: "通勤", count: 3 }]), 5);
  assert.equal(ownCount(19, [{ name: "示例", count: 19 }]), 0);
  assert.equal(ownCount(8, []), 8);
  assert.equal(ownCount(3, [{ name: "示例", count: 19 }]), 0, "不会出现负数");
  assert.equal(ownCount(null, []), null);
  assert.equal(ownCount(8, null), null, "没读到标签统计就不提醒，宁可晚一点");
  assert.equal(ownCount(undefined, []), null);
});

test("游客保护：5 件开始温和提醒，15 件起明确提醒，登录用户和件数不够的不提醒", () => {
  assert.equal(guest(NUDGE_FROM - 1), "none");
  assert.equal(guest(NUDGE_FROM), "gentle");
  assert.equal(guest(STRONG_FROM - 1), "gentle");
  assert.equal(guest(STRONG_FROM), "strong");
  assert.equal(guest(50), "strong");
  assert.equal(guest(20, 0, false), "none", "已经登录的不提醒");
  assert.equal(guest(null), "none");
});

test("游客保护：点了“先不用”之后，到点之前不再出现，到点又出现；温和的隔 3 天，明确的隔 1 天", () => {
  const until = now + snoozeFor("gentle");
  assert.equal(guest(8, until), "none");
  assert.equal(guestKeepLevel({ isGuest: true, own: 8, snoozedUntil: until, now: until }), "gentle", "到点就再提醒");
  assert.equal(snoozeFor("gentle"), 3 * 86_400_000);
  assert.equal(snoozeFor("strong"), 86_400_000);
  assert.equal(snoozeFor("none"), 0);
});

test("游客保护：文案说清楚件数和后果，不吓人", () => {
  const gentle = guestKeepText("gentle", 6);
  const strong = guestKeepText("strong", 18);
  assert.ok(gentle.title.includes("6 件") && gentle.body.includes("登录"));
  assert.ok(strong.title.includes("18 件") && strong.body.includes("两个月"));
  for (const text of [gentle, strong]) assert.ok(!/[!！]/.test(text.title + text.body), "不用感叹号");
});
