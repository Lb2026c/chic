import assert from "node:assert/strict";
import { test } from "node:test";
import { sanitizeSeed } from "../src/utils/precheck";

test("买前参考预填：只收认得的类别，颜色和款式去空格并限长，别的一律忽略", () => {
  assert.deepEqual(sanitizeSeed({ category: "shoes", color: "白色", name: "小白鞋" }), { category: "shoes", color: "白色", name: "小白鞋" });
  assert.deepEqual(sanitizeSeed({ category: "top", color: " 浅 蓝 ", name: "" }), { category: "top", color: "浅蓝" });
  assert.deepEqual(sanitizeSeed({ category: "bottom" }), { category: "bottom" });
  assert.equal(sanitizeSeed({ category: "hat", color: "黑色" }), null, "不认识的类别");
  assert.equal(sanitizeSeed({ color: "黑色" }), null);
  assert.equal(sanitizeSeed(null), null);
  assert.equal(sanitizeSeed("top"), null);
  assert.equal(sanitizeSeed(undefined), null);
  const long = sanitizeSeed({ category: "top", color: "红".repeat(40), name: "衬".repeat(80) });
  assert.equal(long?.color?.length, 16);
  assert.equal(long?.name?.length, 24);
  assert.deepEqual(sanitizeSeed({ category: "top", color: 5, name: {} }), { category: "top" }, "类型不对的忽略");
});
