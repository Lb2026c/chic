import assert from "node:assert/strict";
import { test } from "node:test";
import type { GuideFormula } from "../src/services/guide";
import { dailyHeadline, dailyIndex, dailyPick, dailyTitle, daySeed, entryFromFormula, entryFromSuggestion, estimateNote, lookOfSuggestion, pickWardrobeFormulas, pieceName, seasonTemperature } from "../src/utils/dailyLook";

test("今日一搭：同一天选的是同一套，第二天通常换一套，换一套往后翻并回到开头", () => {
  assert.equal(dailyIndex(5, "2026-12-02"), dailyIndex(5, "2026-12-02"));
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"];
  assert.ok(new Set(days.map((day) => dailyIndex(5, day))).size >= 3, "一周里不该总是同一套");
  const first = dailyIndex(4, "2026-12-02");
  assert.equal(dailyIndex(4, "2026-12-02", 1), (first + 1) % 4);
  assert.equal(dailyIndex(4, "2026-12-02", 4), first, "翻一圈回到原来那套");
  assert.equal(dailyIndex(4, "2026-12-02", -3), first, "负数当作没点过");
});

test("今日一搭：没有候选时返回 -1，只有一套时永远是第 0 套", () => {
  assert.equal(dailyIndex(0, "2026-12-02"), -1);
  assert.equal(dailyIndex(1, "2026-12-02", 9), 0);
  assert.equal(daySeed("2026-12-02"), daySeed("2026-12-02"));
  assert.notEqual(daySeed("2026-12-02"), daySeed("2026-12-03"));
});

test("今日一搭：标题按天气写，读不到气温就不写度数", () => {
  assert.equal(dailyTitle(18.4, "today"), "今天 18°，可以这样穿");
  assert.equal(dailyTitle(-1, "tomorrow"), "明天 -1°，可以这样穿");
  assert.equal(dailyTitle(null, "today"), "今天可以这样穿");
});

test("今日一搭：套装转成人台的搭配；亮点去掉维度名，没有亮点也不编夸奖", () => {
  const entry = { pieces: [{ category: "top" as const, subCategory: "衬衫", colorName: "白色", added: true }, { category: "shoes" as const, colorName: "黑色", added: true }] };
  assert.deepEqual(lookOfSuggestion(entry), { top: { type: "衬衫", color: "白色" }, shoes: { type: "", color: "黑色" } });
  assert.equal(pieceName({ subCategory: "衬衫", colorName: "白色" }), "白色衬衫");
  assert.equal(pieceName({ colorName: "黑色" }), "黑色");
  const rated = (strengths: string[]) => ({ rating: { strengths } }) as Parameters<typeof dailyHeadline>[0];
  assert.equal(dailyHeadline(rated(["配色：黑白灰很利落"])), "黑白灰很利落");
  assert.equal(dailyHeadline(rated([])), "搭配稳妥，先穿上试试");
});

const ASSET = "/api/v1/assets/11111111-2222-3333-4444-555555555555";
const slot = (category: GuideFormula["slots"][number]["category"], status: "owned" | "suggest", extra: Partial<GuideFormula["slots"][number]> = {}): GuideFormula["slots"][number] => ({
  category, label: category, status, anchor: false,
  item: status === "owned" ? { id: 7, name: "牛津纺衬衫", colorName: "浅蓝", thumbUrl: null, imageUrl: ASSET } : null,
  colors: ["黑色", "灰色"], types: ["西 裤", "休闲裤"], ...extra,
});
const formula = (id: string, slots: GuideFormula["slots"]): GuideFormula => {
  const filled = slots.filter((entry) => entry.status !== "suggest").length;
  return { id, title: id, note: null, slots, filled, total: slots.length, complete: filled === slots.length, usesAnchor: false };
};

test("今日一搭（衣橱）：你有的衣服带着颜色、款式和照片，缺的用建议色顶上并标明；只有你的衣服记进穿着", () => {
  const entry = entryFromFormula(formula("f1", [slot("top", "owned"), slot("bottom", "suggest"), slot("shoes", "suggest", { colors: ["白色"], types: [] , label: "鞋" })]));
  assert.equal(entry.source, "wardrobe");
  assert.deepEqual(entry.look.top, { type: "牛津纺衬衫", color: "浅蓝", imageUrl: ASSET });
  assert.deepEqual(entry.look.bottom, { type: "西裤", color: "黑色" }, "建议的位置没有照片，款式名去掉空格");
  assert.deepEqual(entry.look.shoes, { type: "鞋", color: "白色" }, "没有建议款式时用位置名");
  assert.deepEqual(entry.names.map((name) => name.owned), [true, false, false]);
  assert.deepEqual(entry.itemIds, [7]);
  assert.equal(entry.ownedCount, 1);
  assert.equal(entry.total, 3);
  assert.equal(entry.score, null);
  assert.match(entry.headline, /1\/3/);
  assert.deepEqual(entry.pieces[1], { category: "bottom", subCategory: "西裤", colorName: "黑色" });
});

test("今日一搭（衣橱）：全是你的衣服时这么说；缩略图可以顶替原图；没有 id 的不算你的", () => {
  const full = entryFromFormula(formula("f2", [slot("top", "owned"), slot("bottom", "owned", { item: { id: 9, name: "牛仔裤", colorName: "蓝色", thumbUrl: ASSET, imageUrl: null } })]));
  assert.equal(full.headline, "全部是你衣橱里的衣服");
  assert.equal(full.look.bottom?.imageUrl, ASSET);
  assert.deepEqual(full.itemIds, [7, 9]);
  const temp = entryFromFormula(formula("f3", [slot("top", "owned", { status: "owned", item: { id: null, name: "临时衬衫", colorName: "白色", thumbUrl: null, imageUrl: ASSET } })]));
  assert.deepEqual(temp.itemIds, []);
  assert.equal(temp.look.top?.imageUrl, undefined, "不是衣橱里的衣物就不贴照片");
});

test("今日一搭（衣橱）：只留用到你衣服的公式，越齐越靠前，同样齐保持原顺序，最多 3 条", () => {
  const none = formula("none", [slot("top", "suggest"), slot("bottom", "suggest")]);
  const half = formula("half", [slot("top", "owned"), slot("bottom", "suggest")]);
  const whole = formula("whole", [slot("top", "owned"), slot("bottom", "owned")]);
  const half2 = formula("half2", [slot("top", "owned"), slot("bottom", "suggest")]);
  const small = formula("small", [slot("top", "owned"), slot("bottom", "suggest"), slot("shoes", "suggest")]);
  assert.deepEqual(pickWardrobeFormulas([none, half, whole, half2, small]).map((entry) => entry.id), ["whole", "half", "half2"]);
  assert.deepEqual(pickWardrobeFormulas([none]), []);
  assert.deepEqual(pickWardrobeFormulas([half, whole, half2, small], 2).map((entry) => entry.id), ["whole", "half"]);
});

test("今日一搭：有衣橱搭配时从最合适的那套开始，换一套往后翻；只有通用搭配时仍按日期轮换", () => {
  const mine = entryFromFormula(formula("m", [slot("top", "owned")]));
  const generic = [0, 1, 2].map((index) => entryFromSuggestion({ pieces: [{ category: "top", subCategory: "T恤", colorName: "白色", added: true }], rating: { score: 80 + index, strengths: [] } } as unknown as Parameters<typeof entryFromSuggestion>[0], index));
  assert.equal(dailyPick([mine, ...generic], "2026-12-02"), 0);
  assert.equal(dailyPick([mine, ...generic], "2026-12-05"), 0, "不同日期也从衣橱的开始");
  assert.equal(dailyPick([mine, ...generic], "2026-12-02", 2), 2);
  assert.equal(dailyPick([mine, ...generic], "2026-12-02", 4), 0, "翻一圈回来");
  assert.equal(dailyPick(generic, "2026-12-02"), dailyIndex(3, "2026-12-02"));
  assert.equal(dailyPick([], "2026-12-02"), -1);
  assert.equal(generic[0]?.source, "generic");
  assert.equal(generic[0]?.score, 80);
  assert.equal(generic[0]?.headline, "搭配稳妥，先穿上试试");
});

test("今日一搭：用衣橱的衣服时标题这么写", () => {
  assert.equal(dailyTitle(18.4, "today", "wardrobe"), "今天 18°，用你的衣服这样穿");
  assert.equal(dailyTitle(null, "tomorrow", "wardrobe"), "明天用你的衣服这样穿");
  assert.equal(dailyTitle(18.4, "today", "generic"), "今天 18°，可以这样穿");
});

test("今日一搭：天气没读到时按月份估气温——冬天低、夏天高，月份不对也不报错；估的不写度数，另有一句说明", () => {
  const temps = Array.from({ length: 12 }, (_, index) => seasonTemperature(index + 1));
  assert.ok(seasonTemperature(12) < 10 && seasonTemperature(1) < 10, "冬天要给外套，不能还是 20 度");
  assert.ok(seasonTemperature(7) >= 25 && seasonTemperature(8) >= 25);
  assert.ok(seasonTemperature(4) > seasonTemperature(2) && seasonTemperature(10) < seasonTemperature(8));
  assert.ok(temps.every((value) => Number.isFinite(value)));
  for (const month of [0, -3, 13, 99, Number.NaN]) assert.ok(Number.isFinite(seasonTemperature(month)), String(month));
  assert.equal(dailyTitle(5, "today", "generic", true), "今天可以这样穿", "估的气温不写度数，免得被当成实时天气");
  assert.equal(dailyTitle(5, "today", "generic", false), "今天 5°，可以这样穿");
  assert.equal(estimateNote(seasonTemperature(12), 12), "没读到天气，先按 12 月常见的 1° 来配");
});
