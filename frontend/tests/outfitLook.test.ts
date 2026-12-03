import assert from "node:assert/strict";
import { test } from "node:test";
import { canTryOn, lookFromItems } from "../src/utils/outfitLook";

test("试穿：衣物按类别放到人台的对应位置，包和配饰没有位置", () => {
  const look = lookFromItems([
    { category: "top", subCategory: "牛津纺衬衫", colorName: "浅蓝" },
    { category: "bottom", subCategory: "牛仔裤", colorName: "蓝色" },
    { category: "outerwear", subCategory: "风衣", colorName: "卡其" },
    { category: "shoes", subCategory: "乐福鞋", colorName: "棕色" },
    { category: "bag", subCategory: "托特包", colorName: "黑色" },
    { category: "accessory", subCategory: "围巾", colorName: "红色" },
  ]);
  assert.deepEqual(Object.keys(look).sort(), ["bottom", "outerwear", "shoes", "top"]);
  assert.deepEqual(look.top, { type: "牛津纺衬衫", color: "浅蓝" });
});

test("试穿：同一类有几件时用第一件；只有颜色或只有款式也能画；什么都没有就跳过", () => {
  const look = lookFromItems([
    { category: "top", subCategory: "T恤", colorName: "白色" },
    { category: "top", subCategory: "衬衫", colorName: "黑色" },
    { category: "bottom", colorName: "黑色" },
    { category: "shoes", subCategory: "短靴" },
    { category: "dress", subCategory: " ", colorName: null },
  ]);
  assert.deepEqual(look.top, { type: "T恤", color: "白色" });
  assert.deepEqual(look.bottom, { type: "", color: "黑色" });
  assert.deepEqual(look.shoes, { type: "短靴", color: "" });
  assert.equal(look.dress, undefined);
  assert.deepEqual(lookFromItems([]), {});
});

test("试穿：哪些类别能放到人台上", () => {
  for (const category of ["top", "bottom", "dress", "outerwear", "shoes"]) assert.equal(canTryOn(category), true, category);
  for (const category of ["bag", "accessory", ""]) assert.equal(canTryOn(category), false, category);
});

test("试穿：有照片的衣物会带上照片地址（原图没有就用缩略图），只有照片也会放到人台上；没有照片的不带这个字段", () => {
  const a = "/api/v1/assets/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const b = "/api/v1/assets/bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee";
  const look = lookFromItems([
    { category: "top", subCategory: "T恤", colorName: "白色", imageUrl: a },
    { category: "bottom", thumbUrl: b },
    { category: "shoes", subCategory: " ", colorName: null },
    { category: "bag", imageUrl: a },
  ]);
  assert.deepEqual(look.top, { type: "T恤", color: "白色", imageUrl: a });
  assert.deepEqual(look.bottom, { type: "", color: "", imageUrl: b });
  assert.equal(look.shoes, undefined);
  assert.equal("bag" in look, false);
  assert.deepEqual(lookFromItems([{ category: "top", subCategory: "T恤", colorName: "白色" }]).top, { type: "T恤", color: "白色" });
});
