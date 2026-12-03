import assert from "node:assert/strict";
import { test } from "node:test";
import { anyBoardPhoto, boardLayout, hasBoardPhoto, piecesFromItems, piecesFromLook, type BoardSlot } from "../src/utils/lookBoard";

const PHOTO = "/api/v1/assets/0a1b2c3d-0000-4000-8000-0123456789ab";

test("试搭板：衣物按类别取第一件，包和配饰没有位置，顺序固定", () => {
  const pieces = piecesFromItems([
    { category: "shoes", subCategory: "小白鞋", colorName: "白色", imageUrl: PHOTO },
    { category: "top", subCategory: "衬衫", colorName: "蓝色", thumbUrl: PHOTO },
    { category: "top", subCategory: "T恤", colorName: "黑色" },
    { category: "bag", subCategory: "托特包" },
  ]);
  assert.deepEqual(pieces.map((piece) => piece.slot), ["top", "shoes"]);
  assert.equal(pieces[0]?.label, "蓝色衬衫");
  assert.equal(pieces[0]?.imageUrl, PHOTO, "没有原图时用缩略图地址");
});

test("试搭板：只有指向本系统的图片才算有照片，其他按没有处理", () => {
  const pieces = piecesFromItems([
    { category: "top", subCategory: "衬衫", imageUrl: PHOTO },
    { category: "bottom", subCategory: "西裤", imageUrl: "wxfile://tmp_123.jpg" },
    { category: "shoes", subCategory: "皮鞋" },
  ]);
  assert.deepEqual(pieces.map(hasBoardPhoto), [true, false, false]);
  assert.equal(anyBoardPhoto(pieces), true);
  assert.equal(anyBoardPhoto(pieces.slice(1)), false);
});

test("试搭板：从试搭的 Look 转换；款式、颜色、照片都没有的不算", () => {
  const pieces = piecesFromLook({ top: { type: "衬衫", color: "白色" }, bottom: { imageUrl: PHOTO }, shoes: { type: "", color: "" } });
  assert.deepEqual(pieces.map((piece) => piece.slot), ["top", "bottom"]);
  assert.equal(pieces[1]?.label, "已选");
});

test("试搭板布局：每个位置都在板内，且上装、下装、鞋互不重叠", () => {
  const layout = boardLayout(new Set<BoardSlot>(["top", "bottom", "shoes"]));
  for (const rect of Object.values(layout)) {
    assert.ok(rect && rect.left >= 0 && rect.top >= 0 && rect.left + rect.width <= 100 && rect.top + rect.height <= 100);
  }
  const { top, bottom, shoes } = layout;
  assert.ok(top && bottom && shoes);
  assert.ok(top.top + top.height <= bottom.top, "上装在下装上方");
  assert.ok(bottom.top + bottom.height <= shoes.top, "下装在鞋上方");
});

test("试搭板布局：有连衣裙就没有上装和下装；外套和上装叠穿时外套在后面", () => {
  const dress = boardLayout(new Set<BoardSlot>(["dress", "top", "bottom"]));
  assert.ok(dress.dress);
  assert.equal(dress.top, undefined);
  assert.equal(dress.bottom, undefined);

  const layered = boardLayout(new Set<BoardSlot>(["outerwear", "top", "bottom"]));
  assert.ok(layered.outerwear && layered.top);
  assert.ok(layered.outerwear.z < layered.top.z);
  const alone = boardLayout(new Set<BoardSlot>(["outerwear"]));
  assert.ok(alone.outerwear && alone.outerwear.left >= 10, "单独一件外套居中摆");
});
