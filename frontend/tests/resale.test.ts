import assert from "node:assert/strict";
import { test } from "node:test";
import { buildResaleText, resaleLine } from "../src/utils/resale";

test("转让文案：只写已知的信息，成色、尺码、转让价留成待填", () => {
  const line = resaleLine({ name: "衬衫", colorName: "白色", brand: "无印良品", price: 299, wears: 2 }, 0);
  assert.match(line, /^1\. 白色 衬衫｜品牌：无印良品｜原价 ¥299｜穿过 2 次\n/);
  assert.ok(line.includes("成色：【请补充】") && line.includes("转让价：【请补充】"));
});

test("转让文案：没穿过就写没穿过；没有的字段不出现", () => {
  const line = resaleLine({ name: "西裤", wears: 0, neverWorn: true }, 1);
  assert.ok(line.startsWith("2. 西裤｜没穿过"));
  assert.ok(!line.includes("品牌") && !line.includes("原价") && !line.includes("面料"));
});

test("转让文案：整份带件数；没有衣物就是空串", () => {
  const text = buildResaleText([{ name: "衬衫", wears: 1 }, { name: "外套", wears: 0, neverWorn: true }]);
  assert.ok(text.startsWith("【闲置转让】共 2 件\n1. 衬衫"));
  assert.ok(text.includes("\n2. 外套"));
  assert.equal(buildResaleText([]), "");
});
