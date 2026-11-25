import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aliasCategories, aliasSeasons, findDuplicates, groupOf, normalizeColor, searchTerms, topCounts, type DuplicateCandidateItem,
} from "../src/services/wardrobe.js";

function item(id: number, patch: Partial<DuplicateCandidateItem> = {}): DuplicateCandidateItem {
  return { id, category: "top", subCategory: null, colorName: null, colorHex: null, brand: null, imageUrl: null, thumbUrl: null, ...patch };
}

test("searchTerms：按空格/逗号拆词、转小写、去重、最多 5 个", () => {
  assert.deepEqual(searchTerms(" 白色  衬衫，Uniqlo "), ["白色", "衬衫", "uniqlo"]);
  assert.deepEqual(searchTerms("a a A"), ["a"]);
  assert.deepEqual(searchTerms(undefined), []);
  assert.equal(searchTerms("1 2 3 4 5 6 7").length, 5);
  assert.deepEqual(searchTerms("_"), ["_"], "下划线按字面处理");
});

test("类别名与季节名可以直接当关键词", () => {
  assert.deepEqual(aliasCategories("鞋"), ["shoes"]);
  assert.deepEqual(aliasCategories("上衣"), ["top"]);
  assert.deepEqual(aliasCategories("装").sort(), ["bottom", "top"]);
  assert.deepEqual(aliasCategories("_"), []);
  assert.deepEqual(aliasSeasons("春"), ["spring"]);
  assert.deepEqual(aliasSeasons("秋季"), ["autumn"]);
  assert.deepEqual(aliasSeasons("白"), []);
});

test("部位归并：上身 = 上装 + 外套，配饰 = 包 + 配饰", () => {
  assert.equal(groupOf("top"), "upper");
  assert.equal(groupOf("outerwear"), "upper");
  assert.equal(groupOf("bottom"), "lower");
  assert.equal(groupOf("dress"), "full");
  assert.equal(groupOf("bag"), "accessory");
  assert.equal(groupOf("unknown"), undefined);
});

test("颜色归一：纯黑/黑色/黑 视为同一种", () => {
  assert.equal(normalizeColor("纯黑"), "黑");
  assert.equal(normalizeColor("黑色"), "黑");
  assert.equal(normalizeColor(" 米白色 "), "米白");
  assert.equal(normalizeColor(null), "");
});

test("重复检测：同类别、名称与颜色都相同 → high", () => {
  const result = findDuplicates({ category: "top", subCategory: "牛津纺衬衫", colorName: "米白" }, [
    item(1, { subCategory: "牛津纺衬衫", colorName: "米白色" }),
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].level, "high");
  assert.deepEqual(result[0].reasons, ["名称相同", "颜色相同"]);
});

test("重复检测：颜色或品牌明确不同就不算重复", () => {
  const items = [item(1, { subCategory: "衬衫", colorName: "白色", brand: "Uniqlo" })];
  assert.equal(findDuplicates({ category: "top", subCategory: "衬衫", colorName: "蓝色" }, items).length, 0);
  assert.equal(findDuplicates({ category: "top", subCategory: "衬衫", colorName: "白", brand: "Zara" }, items).length, 0);
});

test("重复检测：名称相同但颜色未知 → medium；类别不同或没填名称 → 不提示", () => {
  const items = [item(1, { subCategory: "衬衫" })];
  const unknownColor = findDuplicates({ category: "top", subCategory: "衬衫" }, items);
  assert.equal(unknownColor[0]?.level, "medium");
  assert.equal(findDuplicates({ category: "bottom", subCategory: "衬衫" }, items).length, 0);
  assert.equal(findDuplicates({ category: "top" }, items).length, 0);
});

test("重复检测：名称只是相近时，必须颜色相同才提示", () => {
  const items = [item(1, { subCategory: "白衬衫", colorName: "白色" })];
  assert.equal(findDuplicates({ category: "top", subCategory: "白衬衫修身款", colorName: "白" }, items)[0]?.reasons[0], "名称相近");
  assert.equal(findDuplicates({ category: "top", subCategory: "白衬衫修身款" }, items).length, 0, "颜色未知时不提示");
});

test("重复检测：同一张照片无论类别都判重复，并排在最前；可排除自身", () => {
  const items = [
    item(1, { subCategory: "衬衫", colorName: "白" }),
    item(2, { category: "bottom", subCategory: "西裤", imageUrl: "/api/v1/assets/x" }),
  ];
  const result = findDuplicates({ category: "top", subCategory: "衬衫", colorName: "白", imageUrl: "/api/v1/assets/x" }, items);
  assert.deepEqual(result.map((value) => [value.item.id, value.level]), [[2, "same_photo"], [1, "high"]]);
  assert.equal(findDuplicates({ category: "top", subCategory: "衬衫", colorName: "白", excludeId: 1 }, items).length, 0);
});

test("重复检测：用色值判断近似色", () => {
  const items = [item(1, { subCategory: "T恤", colorHex: "#101010" })];
  assert.equal(findDuplicates({ category: "top", subCategory: "T恤", colorHex: "#000000" }, items)[0]?.level, "medium");
  assert.equal(findDuplicates({ category: "top", subCategory: "T恤", colorHex: "#ffffff" }, items).length, 0);
});

test("topCounts：按次数降序、限制数量、忽略空值", () => {
  assert.deepEqual(topCounts(["b", "a", "b", "", "c", "b", "a"], 2), [{ name: "b", count: 3 }, { name: "a", count: 2 }]);
});
