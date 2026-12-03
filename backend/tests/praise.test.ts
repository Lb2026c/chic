import assert from "node:assert/strict";
import { test } from "node:test";
import { friendlyGrade, friendlyRating } from "../src/services/praise.js";
import { rateOutfit, suggestImprovements, type RateInput, type RateScene } from "../src/services/rating.js";

const commute: RateScene = { code: "daily_commute", name: "日常通勤", formality: 2, forbiddenItems: [], palette: [] };
const build = (pieces: RateInput["pieces"], temperature?: number): RateInput => ({ pieces, scene: commute, temperature });
const NEGATIVE = /扣分|不合适|有问题|很差|难看|失败|糟/;

function view(input: RateInput) {
  const rating = rateOutfit(input);
  const improvements = suggestInput(input, rating);
  return { rating, friendly: friendlyRating(input, rating, improvements), improvements };
}
const suggestInput = (input: RateInput, rating: ReturnType<typeof rateOutfit>) => suggestImprovements(input, rating);

test("好话版：一套搭得好的，先说亮点，档位用温和的说法", () => {
  const { rating, friendly } = view(build([
    { category: "top", subCategory: "衬衫", colorName: "白色" },
    { category: "bottom", subCategory: "休闲裤", colorName: "黑色" },
    { category: "shoes", subCategory: "板鞋", colorName: "白色" },
  ], 22));
  assert.ok(friendly.highlights.length >= 1 && friendly.highlights.length <= 3);
  assert.equal(friendly.headline, friendly.highlights[0]);
  assert.equal(friendly.grade, friendlyGrade(rating.score));
  assert.deepEqual(friendly.missing, []);
  for (const line of [friendly.grade, ...friendly.highlights]) assert.doesNotMatch(line, NEGATIVE);
});

test("好话版：分数不被抬高，低分也不用“建议调整”这类说法", () => {
  assert.equal(friendlyGrade(40), "已经有雏形");
  assert.equal(friendlyGrade(60), "挺有基础");
  assert.equal(friendlyGrade(75), "很不错");
  assert.equal(friendlyGrade(90), "很出色");
  const input = build([{ category: "top", subCategory: "T恤", colorName: "红色" }, { category: "bottom", subCategory: "牛仔裤", colorName: "绿色" }]);
  const { rating, friendly } = view(input);
  assert.ok(rating.score < 100, "分数仍按规则算");
  assert.doesNotMatch(friendly.grade, NEGATIVE);
});

test("好话版：小升级带着换完大概几分，最高 100，不用负面词", () => {
  const input = build([
    { category: "top", subCategory: "T恤", colorName: "红色" },
    { category: "bottom", subCategory: "牛仔裤", colorName: "绿色" },
    { category: "shoes", subCategory: "板鞋", colorName: "黄色" },
  ]);
  const { rating, friendly, improvements } = view(input);
  assert.equal(friendly.upgrades.length, improvements.length);
  for (const [index, upgrade] of friendly.upgrades.entries()) {
    assert.equal(upgrade.predicted, Math.min(100, rating.score + (improvements[index]?.gain ?? 0)));
    assert.ok(upgrade.predicted > rating.score || rating.score >= 100);
    assert.ok(upgrade.text.length > 0);
    assert.doesNotMatch(upgrade.text + upgrade.why, NEGATIVE);
  }
});

test("好话版：还没选的类别列在 missing 里；选了连衣裙就不缺上装下装", () => {
  assert.deepEqual(friendlyRating(build([{ category: "top", colorName: "白色" }]), rateOutfit(build([{ category: "top", colorName: "白色" }])), []).missing, ["bottom", "shoes"]);
  const dress = build([{ category: "dress", colorName: "黑色" }]);
  assert.deepEqual(friendlyRating(dress, rateOutfit(dress), []).missing, ["shoes"]);
});

test("好话版：实在没有哪项拿得出手，也只说事实、不编夸奖", () => {
  const input: RateInput = { pieces: [{ category: "top" }], scene: null };
  const friendly = friendlyRating(input, rateOutfit(input), []);
  assert.equal(friendly.highlights.length, 1);
  assert.match(friendly.highlights[0] as string, /已经选好了 1 件/);
});
