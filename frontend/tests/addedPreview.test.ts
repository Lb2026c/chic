import assert from "node:assert/strict";
import { test } from "node:test";
import { addedLine, hasFigureSlot, nextHint, previewItem } from "../src/utils/addedPreview";
import { lookFromItems } from "../src/utils/outfitLook";

const photo = "/api/v1/assets/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

test("录完预览：有款式、颜色或照片任意一样就能预览，都没有就没东西可预览", () => {
  assert.deepEqual(previewItem({ category: "top", subCategory: " 衬衫 ", colorName: "白色" }), { category: "top", subCategory: "衬衫", colorName: "白色" });
  assert.deepEqual(previewItem({ category: "shoes", imageUrl: photo }), { category: "shoes", subCategory: "", colorName: "", imageUrl: photo });
  assert.deepEqual(previewItem({ category: "bottom", colorName: "黑色" }), { category: "bottom", subCategory: "", colorName: "黑色" });
  assert.equal(previewItem({ category: "top", subCategory: " ", colorName: null, imageUrl: "" }), null);
});

test("录完预览：预览的东西能被人台画出来；包和配饰没有位置", () => {
  const item = previewItem({ category: "top", subCategory: "T恤", colorName: "白色", imageUrl: photo });
  assert.ok(item);
  assert.deepEqual(lookFromItems([item]).top, { type: "T恤", color: "白色", imageUrl: photo });
  for (const category of ["top", "bottom", "dress", "outerwear", "shoes"]) assert.equal(hasFigureSlot(category), true, category);
  for (const category of ["bag", "accessory", ""]) assert.equal(hasFigureSlot(category), false, category);
});

test("录完预览：提示语——第一件只说已添加，连着录会带上这次的件数，件数越多提示越往“去看搭配”走", () => {
  assert.equal(addedLine(1, "白色T恤"), "已添加：白色T恤");
  assert.equal(addedLine(3, "牛仔裤"), "已添加：牛仔裤（这次已录 3 件）");
  assert.equal(addedLine(1, "  "), "已添加：这件衣物");
  assert.ok(nextHint(1).includes("10 秒"));
  assert.ok(nextHint(3).includes("再录几件"));
  assert.ok(nextHint(5).includes("今天穿什么"));
  assert.ok(nextHint(12).includes("今天穿什么"));
});
