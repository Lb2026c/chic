import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRecommendations, type Check } from "../src/services/recommendations.js";

type Clothing = {
  id: number; category: string; subCategory: string | null; colorName: string | null;
  colorHex?: string | null; styleTags?: string[] | null;
};

const scene = (overrides: Partial<Parameters<typeof buildRecommendations>[0]["scene"]>) => ({
  id: 1, code: "interview_tech", name: "技术面试", description: null,
  forbiddenItems: [], taboos: [], ...overrides,
});

let nextId = 1;
const item = (overrides: Partial<Clothing> & Pick<Clothing, "category">): Clothing => ({
  id: nextId++, subCategory: null, colorName: null, colorHex: null, styleTags: [], ...overrides,
});

const findCheck = (checks: Check[], ruleId: string) => checks.find((check) => check.ruleId === ruleId);

describe("buildRecommendations", () => {
  it("空衣橱返回缺件模板，不可保存", () => {
    const result = buildRecommendations({ scene: scene({}), items: [], temperature: 20 });
    assert.equal(result.searchStatus, "found");
    assert.ok(result.recommendations.length > 0);
    const template = result.recommendations[0];
    assert.equal(template.source, "template");
    assert.equal(template.canSave, false);
    assert.ok(template.missingCategories.length > 0);
    assert.ok(template.items.every((slot: { placeholder?: boolean }) => slot.placeholder === true));
  });

  it("金融面试在暖天也强制西装外套", () => {
    const items = [
      item({ category: "top", subCategory: "白衬衫" }),
      item({ category: "bottom", subCategory: "黑西裤" }),
      item({ category: "outerwear", subCategory: "深蓝西装外套" }),
      item({ category: "shoes", subCategory: "黑色皮鞋" }),
    ];
    const result = buildRecommendations({
      scene: scene({ code: "interview_finance", name: "金融面试" }), items, temperature: 30,
    });
    const top = result.recommendations[0];
    assert.equal(top.source, "wardrobe");
    assert.equal(top.itemIds.length, 4, "即使 30℃ 也要包含外套槽位");
    const outerwearCheck = findCheck(top.checks, "slot.outerwear");
    assert.equal(outerwearCheck?.status, "matched");
  });

  it("金融面试缺少衬衫时给出 unknown 提示且不可保存", () => {
    const items = [
      item({ category: "top", subCategory: "T恤" }),
      item({ category: "bottom", subCategory: "西裤" }),
      item({ category: "outerwear", subCategory: "西装外套" }),
      item({ category: "shoes", subCategory: "皮鞋" }),
    ];
    const result = buildRecommendations({
      scene: scene({ code: "interview_finance", name: "金融面试" }), items, temperature: 20,
    });
    const top = result.recommendations[0];
    const shirtCheck = findCheck(top.checks, "slot.top");
    assert.equal(shirtCheck?.status, "unknown");
    assert.equal(shirtCheck?.message.includes("衬衫"), true);
    assert.equal(top.canSave, false);
  });

  it("婚礼宾客纯黑连衣裙触发全黑 unknown 提示", () => {
    const items = [
      item({ category: "dress", subCategory: "连衣裙", colorName: "黑色" }),
      item({ category: "shoes", subCategory: "高跟鞋" }),
    ];
    const result = buildRecommendations({
      scene: scene({ code: "wedding_guest", name: "婚礼宾客" }), items, temperature: 24,
    });
    const check = findCheck(result.recommendations[0].checks, "outfit.avoid_black");
    assert.equal(check?.status, "unknown");
    assert.equal(check?.message.includes("全黑"), true);
  });

  it("婚礼宾客颜色未知时保留 unknown，不当作违规也不当作合规", () => {
    const items = [
      item({ category: "dress", subCategory: "连衣裙", colorName: null }),
      item({ category: "shoes", subCategory: "乐福鞋" }),
    ];
    const result = buildRecommendations({
      scene: scene({ code: "wedding_guest", name: "婚礼宾客" }), items, temperature: 24,
    });
    const check = findCheck(result.recommendations[0].checks, "outfit.avoid_black");
    assert.equal(check?.status, "unknown");
    assert.equal(check?.message.includes("颜色未确认"), true);
  });

  it("深浅搭配不是全黑，颜色十六进制也能识别", () => {
    const items = [
      item({ category: "dress", subCategory: "连衣裙", colorHex: "#000000" }),
      item({ category: "shoes", subCategory: "乐福鞋", colorName: "藏蓝" }),
    ];
    const result = buildRecommendations({
      scene: scene({ code: "wedding_guest", name: "婚礼宾客" }), items, temperature: 24,
    });
    const blackCheck = findCheck(result.recommendations[0].checks, "outfit.avoid_black");
    const whiteCheck = findCheck(result.recommendations[0].checks, "outfit.avoid_white");
    assert.equal(blackCheck?.status, "unknown");
    assert.equal(whiteCheck?.status, "matched");
  });

  it("场合禁忌（运动鞋）会过滤掉对应单品", () => {
    const sneakers = item({ category: "shoes", subCategory: "白色运动鞋" });
    const loafers = item({ category: "shoes", subCategory: "乐福鞋" });
    const result = buildRecommendations({
      scene: scene({ code: "interview_tech", forbiddenItems: ["运动鞋"] }),
      items: [
        item({ category: "top", subCategory: "衬衫" }),
        item({ category: "bottom", subCategory: "长裤" }),
        sneakers, loafers,
      ],
      temperature: 20,
    });
    const allItemIds = result.recommendations.flatMap((rec: { itemIds: number[] }) => rec.itemIds);
    assert.equal(allItemIds.includes(sneakers.id), false);
    assert.equal(allItemIds.includes(loafers.id), true);
  });

  it("初约会地点答案参与排序并在 usedAnswers 中说明", () => {
    const plain = item({ category: "shoes", subCategory: "板鞋" });
    const walker = item({ category: "shoes", subCategory: "运动鞋", styleTags: ["适合步行", "好走"] });
    const result = buildRecommendations({
      scene: scene({ code: "first_date", name: "初次约会" }),
      items: [
        item({ category: "top", subCategory: "衬衫" }),
        item({ category: "bottom", subCategory: "长裤" }),
        plain, walker,
      ],
      temperature: 20, answers: { venue: "户外" },
    });
    assert.deepEqual(result.usedAnswers, [{ key: "venue", value: "户外", usedForRanking: true }]);
    const best = result.recommendations[0];
    assert.equal(best.itemIds.includes(walker.id), true, "户外约会应优先标记好走的鞋");
    const venueCheck = findCheck(best.checks, "question.venue");
    assert.equal(venueCheck?.status, "matched");
  });

  it("替换请求只换目标槽位并保持其余单品", () => {
    const top = item({ category: "top", subCategory: "衬衫" });
    const bottomA = item({ category: "bottom", subCategory: "长裤A" });
    const bottomB = item({ category: "bottom", subCategory: "长裤B" });
    const shoes = item({ category: "shoes", subCategory: "乐福鞋" });
    const result = buildRecommendations({
      scene: scene({ code: "interview_tech" }),
      items: [top, bottomA, bottomB, shoes], temperature: 20,
      replacement: { baseItemIds: [top.id, bottomA.id, shoes.id], targetItemId: bottomA.id },
    });
    assert.equal(result.searchStatus, "found");
    assert.ok(result.recommendations.length > 0);
    for (const rec of result.recommendations) {
      assert.equal(rec.itemIds.includes(top.id), true, "锁定件不应被替换");
      assert.equal(rec.itemIds.includes(bottomA.id), false, "被替换件不应再出现");
    }
    assert.equal(result.recommendations.some((rec: { itemIds: number[] }) => rec.itemIds.includes(bottomB.id)), true);
  });

  it("推荐结果最多 3 套且带规则版本", () => {
    const items = Array.from({ length: 6 }, (_, index) => item({ category: index % 3 === 0 ? "top" : index % 3 === 1 ? "bottom" : "shoes", subCategory: `单品${index}` }));
    const result = buildRecommendations({ scene: scene({}), items, temperature: 20 });
    assert.ok(result.recommendations.length <= 3);
    assert.ok(String(result.ruleVersion).startsWith("scene-rules-"));
    assert.ok(result.ruleSource.length > 0);
  });
});
