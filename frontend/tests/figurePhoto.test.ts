import assert from "node:assert/strict";
import { test } from "node:test";
import { figureBuild } from "../src/utils/bodyProfile";
import { applyBuild, photoBox, photoRects, photoUrlOf } from "../src/utils/figurePhoto";
import { figureDataUri, figureSvg, STAGE_HEIGHT, STAGE_WIDTH, type Look } from "../src/utils/mannequin";

const A = "/api/v1/assets/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const B = "/api/v1/assets/bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee";
const groups = (svg: string) => [...svg.matchAll(/data-g="([^"]+)"/g)].map((match) => match[1]);

test("照片贴人台：只有指向本系统图片的才算有照片", () => {
  assert.equal(photoUrlOf({ imageUrl: A }), A);
  assert.equal(photoUrlOf({ imageUrl: "https://example.com/a.jpg" }), undefined);
  assert.equal(photoUrlOf({ imageUrl: "/api/v1/assets/short" }), undefined);
  assert.equal(photoUrlOf({}), undefined);
  assert.equal(photoUrlOf(undefined), undefined);
});

test("照片贴人台：只给有照片的位置出区域，下装在上装下面，两者有一小段重叠，都在画布里", () => {
  const rects = photoRects({ top: { type: "T恤", imageUrl: A }, bottom: { type: "牛仔裤", imageUrl: B }, shoes: { type: "板鞋" } });
  assert.deepEqual(rects.map((rect) => rect.slot), ["bottom", "top"], "没有照片的鞋不出现");
  const [bottom, top] = rects as [(typeof rects)[number], (typeof rects)[number]];
  assert.ok(bottom.z < top.z);
  assert.ok(top.top < bottom.top && top.top + top.height > bottom.top, "上装盖住下装的腰");
  for (const rect of rects) assert.ok(rect.left >= 0 && rect.top >= 0 && rect.left + rect.width <= STAGE_WIDTH && rect.top + rect.height <= STAGE_HEIGHT + 1, `${rect.slot} 超出画布`);
});

test("照片贴人台：有连衣裙时和矢量图一样，不放上装和下装", () => {
  assert.deepEqual(photoRects({ top: { imageUrl: A }, bottom: { imageUrl: A }, dress: { type: "连衣裙", imageUrl: B } }).map((rect) => rect.slot), ["dress"]);
});

test("照片贴人台：区域大小跟着款式走（短裤短、长裙长、大衣长、阔腿宽）", () => {
  const high = (slot: Parameters<typeof photoBox>[0], type: string) => photoBox(slot, { type }).h;
  assert.ok(high("bottom", "短裤") < high("bottom", "半裙") && high("bottom", "半裙") < high("bottom", "牛仔裤"));
  assert.ok(high("bottom", "中长半裙") > high("bottom", "半裙") && high("bottom", "中长半裙") < high("bottom", "牛仔裤"));
  assert.ok(high("outerwear", "大衣") > high("outerwear", "夹克") && high("outerwear", "风衣") > high("outerwear", "牛仔外套"));
  assert.ok(high("dress", "长裙") > high("dress", "连衣裙") && high("top", "短款T恤") < high("top", "T恤"));
  assert.ok(photoBox("bottom", { type: "阔腿裤" }).w > photoBox("bottom", { type: "牛仔裤" }).w);
});

test("照片贴人台：跟着体型变——矮的更小、胖的更宽、脚底始终按地面对齐、都居中", () => {
  const look: Look = { top: { type: "T恤", imageUrl: A }, bottom: { type: "牛仔裤", imageUrl: B }, shoes: { imageUrl: A } };
  const plain = photoRects(look);
  const build = figureBuild({ heightCm: 150, weightKg: 42, gender: "female" });
  const small = photoRects(look, build);
  const wide = photoRects(look, { heightScale: 1, widthScale: 1.4, gender: "male" });
  const pick = (rects: typeof plain, slot: string) => rects.find((rect) => rect.slot === slot) as (typeof plain)[number];
  assert.ok(pick(small, "top").height < pick(plain, "top").height);
  assert.ok(pick(wide, "top").width > pick(plain, "top").width);
  const feet = (rects: typeof plain) => 345 - (pick(rects, "shoes").top + pick(rects, "shoes").height);
  assert.ok(Math.abs(feet(small) - feet(plain) * build.heightScale) < 1e-6, "脚底到地面的距离按身高缩放");
  for (const rects of [plain, small, wide]) {
    for (const rect of rects) assert.ok(rect.left >= -0.01 && rect.left + rect.width <= STAGE_WIDTH + 0.01 && rect.top >= 0 && rect.top + rect.height <= STAGE_HEIGHT + 1, `${rect.slot} 超出画布`);
  }
  for (const rect of small) assert.ok(Math.abs(rect.left + rect.width / 2 - 100) < 1e-6, `${rect.slot} 没居中`);
  assert.deepEqual(applyBuild({ x: 1, y: 2, w: 3, h: 4 }), { x: 1, y: 2, w: 3, h: 4 }, "没有体型时原样返回");
});

test("照片贴人台：那几个位置的矢量衣服可以藏起来，连衣裙藏起来后上装也不会冒出来；照片地址不影响缓存", () => {
  const look: Look = { top: { type: "T恤", color: "白色" }, bottom: { type: "牛仔裤", color: "蓝色" }, shoes: { type: "板鞋", color: "白色" } };
  assert.deepEqual(groups(figureSvg(look)), ["bottom:jeans", "top:tee", "shoes:court"]);
  assert.deepEqual(groups(figureSvg(look, undefined, new Set(["top"]))), ["bottom:jeans", "shoes:court"]);
  assert.deepEqual(groups(figureSvg(look, undefined, new Set(["top", "bottom", "shoes"]))), []);
  const withDress: Look = { top: { type: "T恤" }, dress: { type: "连衣裙", color: "酒红" } };
  assert.deepEqual(groups(figureSvg(withDress)), ["dress:aline"]);
  assert.deepEqual(groups(figureSvg(withDress, undefined, new Set(["dress"]))), []);
  assert.equal(figureDataUri({ top: { type: "T恤", color: "白色", imageUrl: A } }), figureDataUri({ top: { type: "T恤", color: "白色", imageUrl: B } }));
  assert.notEqual(figureDataUri(look), figureDataUri(look, undefined, new Set(["top"])));
  assert.ok(!/NaN|undefined/.test(figureSvg(look, { heightScale: 1, widthScale: 1.4, gender: "male" }, new Set(["bottom"]))));
});
