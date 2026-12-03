import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OUTLINE, isLightPaint, bottomKind, dressKind, dressSleeve, figureDataUri, figureSvg, hasAny, outerKind, patternOf, shoeKind,
  STAGE_HEIGHT, STAGE_WIDTH, toBase64, tone, topKind, topSleeve, type Look,
} from "../src/utils/mannequin";
import { COLORS, SLOTS, TYPES } from "../src/utils/studioOptions";

// 每件衣服在 SVG 里是一个 <g data-g="部位:款式">，用它来核对“画了什么”
const groups = (look: Look) => [...figureSvg(look).matchAll(/data-g="([^"]+)"/g)].map((match) => match[1]);

test("人台：什么都没选时只有人台，不会出现衣服", () => {
  assert.deepEqual(groups({}), []);
  assert.ok(figureSvg({}).includes(`viewBox="0 0 ${STAGE_WIDTH} ${STAGE_HEIGHT}"`));
});

test("人台：从里到外依次画下装、上装、外套、鞋；连衣裙会盖住上装和下装", () => {
  const full = groups({ top: { type: "衬衫", color: "白色" }, bottom: { type: "牛仔裤" }, shoes: { type: "短靴" }, outerwear: { type: "大衣" } });
  assert.deepEqual(full, ["bottom:jeans", "top:shirt", "outer:coat", "shoes:boot"]);
  assert.deepEqual(groups({ top: { type: "衬衫" }, bottom: { type: "牛仔裤" }, dress: { type: "连衣裙", color: "酒红" } }), ["dress:aline"]);
});

test("人台：T 恤、衬衫、毛衣、卫衣、POLO 衫、背心画出来各不相同", () => {
  const names = ["T恤", "衬衫", "毛衣", "卫衣", "POLO衫", "背心"];
  assert.equal(new Set(names.map((type) => topKind({ type }))).size, names.length, "款式没有区分开");
  assert.equal(new Set(names.map((type) => figureSvg({ top: { type, color: "白色" } }))).size, names.length, "画出来一样");
});

test("人台：每一类里不同款式的图都不一样（同义的款式如针织衫和毛衣除外）", () => {
  for (const slot of SLOTS) {
    const types = TYPES[slot.key];
    const drawn = new Set(types.map((type) => figureSvg({ [slot.key]: { type, color: "灰色" } })));
    assert.ok(drawn.size >= types.length - 1, `${slot.label}：${types.length} 种款式只画出 ${drawn.size} 种`);
  }
});

test("人台：款式名（含指南里的说法）能认出款式", () => {
  const cases: Array<[(part: { type?: string }) => string, string, string]> = [
    [topKind, "T 恤", "tee"], [topKind, "速干 T 恤", "tee"], [topKind, "薄针织衫", "knit"], [topKind, "抓绒", "knit"], [topKind, "Polo 针织", "polo"],
    [topKind, "缎面衬衫", "shirt"], [topKind, "运动背心", "tank"], [topKind, "", "tee"],
    [bottomKind, "休闲西裤", "trousers"], [bottomKind, "运动短裤", "shorts"], [bottomKind, "中长半裙", "midi"], [bottomKind, "及膝半裙", "skirt"],
    [bottomKind, "瑜伽裤", "legging"], [bottomKind, "速干裤", "jogger"], [bottomKind, "九分裤", "cropped"], [bottomKind, "工装裤", "cargo"],
    [bottomKind, "卡其裤", "straight"], [bottomKind, "", "straight"],
    [dressKind, "小黑裙", "slip"], [dressKind, "丝绒连衣裙", "slip"], [dressKind, "衬衫裙", "shirt"], [dressKind, "针织连衣裙", "knit"],
    [dressKind, "长裙", "maxi"], [dressKind, "宽松连衣裙", "shift"], [dressKind, "及膝连衣裙", "aline"],
    [outerKind, "冲锋衣", "shell"], [outerKind, "防晒衫", "shell"], [outerKind, "厚大衣", "coat"], [outerKind, "羽绒服", "puffer"],
    [outerKind, "薄外套", "jacket"], [outerKind, "皮夹克", "leather"], [outerKind, "牛仔外套", "denim"], [outerKind, "马甲", "gilet"], [outerKind, "羽绒马甲", "gilet"], [outerKind, "风衣", "trench"], [outerKind, "西装外套", "blazer"], [outerKind, "开衫", "cardigan"],
    [topKind, "高领毛衣", "turtleneck"], [topKind, "高领针织", "turtleneck"], [topKind, "针织马甲", "vest"], [topKind, "短款T恤", "crop"],
    [bottomKind, "百褶裙", "pleated"], [bottomKind, "百褶长裙", "midi"], [bottomKind, "铅笔裙", "pencil"], [bottomKind, "喇叭裤", "flare"], [bottomKind, "五分裤", "bermuda"], [bottomKind, "阔腿裤", "wide"],
    [dressKind, "旗袍", "qipao"], [dressKind, "改良旗袍", "qipao"], [dressKind, "连体裤", "jumpsuit"],
    [shoeKind, "马丁靴", "martin"], [shoeKind, "长靴", "tallboot"], [shoeKind, "玛丽珍", "maryjane"], [shoeKind, "老爹鞋", "chunky"], [shoeKind, "短靴", "boot"],
    [shoeKind, "登山鞋", "boot"], [shoeKind, "雪地靴", "boot"], [shoeKind, "小白鞋", "court"], [shoeKind, "防滑运动鞋", "sneaker"],
    [shoeKind, "低跟鞋", "pump"], [shoeKind, "浅口鞋", "pump"], [shoeKind, "帆布鞋", "court"], [shoeKind, "拖鞋", "sandal"], [shoeKind, "", "court"],
  ];
  for (const [kindOf, type, want] of cases) assert.equal(kindOf({ type }), want, `${kindOf.name}(${type || "空"})`);
});

test("人台：袖长跟着款式走，款式名里写了袖长就按写的", () => {
  assert.equal(topSleeve({ type: "背心" }), "none");
  assert.equal(topSleeve({ type: "T恤" }), "short");
  assert.equal(topSleeve({ type: "POLO衫" }), "short");
  assert.equal(topSleeve({ type: "毛衣" }), "long");
  assert.equal(topSleeve({ type: "速干长袖" }), "long");
  assert.equal(topSleeve({ type: "长袖T恤" }), "long");
  assert.equal(topSleeve({}), "short");
  assert.equal(topSleeve({ type: "针织马甲" }), "none");
  assert.equal(topSleeve({ type: "短款T恤" }), "short");
  assert.equal(topSleeve({ type: "高领毛衣" }), "long");
  assert.equal(dressSleeve({ type: "缎面连衣裙" }), "none");
  assert.equal(dressSleeve({ type: "针织连衣裙" }), "long");
  assert.equal(dressSleeve({ type: "连衣裙" }), "short");
});

test("人台：颜色——认得出的用色值，花纹用图案，没选用浅灰", () => {
  assert.equal(tone({ color: "黑色" }), "#25272a");
  assert.equal(tone({ color: "#AABBCC" }), "#aabbcc");
  assert.equal(tone({ color: "蓝格子" }), "#4a6fa5");
  assert.equal(patternOf({ color: "蓝格子" }), "plaid");
  assert.equal(tone({ color: "格子" }), undefined);
  assert.equal(tone({ color: "不认识的颜色" }), undefined);
  assert.equal(tone({}), undefined);
  assert.equal(patternOf({ color: "黑白条纹" }), "stripes");
  assert.equal(patternOf({ color: "碎花" }), "floral");
  assert.equal(patternOf({ color: "黑色" }), undefined);
  assert.ok(figureSvg({ top: { type: "衬衫", color: "黑色" } }).includes("#25272a"));
  assert.ok(figureSvg({ top: { type: "衬衫" } }).includes("#e4e1d8"));
  const patterned = figureSvg({ top: { type: "衬衫", color: "格子" }, bottom: { type: "短裤", color: "条纹" } });
  assert.ok(patterned.includes('id="pt-top"') && patterned.includes('id="pt-bottom"') && patterned.includes("url(#pt-top)"), "每件衣服各用各的图案");
  assert.equal(hasAny({}), false);
  assert.equal(hasAny({ color: " " }), false);
  assert.equal(hasAny({ type: "衬衫" }), true);
});

test("人台：更多款式（旗袍、连体裤、皮夹克、牛仔外套、马甲、长靴、马丁靴、百褶裙、喇叭裤……）各画各的", () => {
  const sets: Record<string, string[]> = {
    top: ["T恤", "衬衫", "毛衣", "卫衣", "POLO衫", "背心", "高领毛衣", "针织马甲", "短款T恤"],
    bottom: ["休闲裤", "牛仔裤", "西裤", "阔腿裤", "半裙", "短裤", "百褶裙", "铅笔裙", "喇叭裤", "五分裤", "中长半裙", "运动裤"],
    dress: ["连衣裙", "衬衫裙", "针织连衣裙", "缎面连衣裙", "长裙", "宽松连衣裙", "旗袍", "连体裤"],
    outerwear: ["风衣", "西装外套", "夹克", "大衣", "羽绒服", "开衫", "皮夹克", "牛仔外套", "马甲", "冲锋衣"],
    shoes: ["板鞋", "皮鞋", "乐福鞋", "运动鞋", "平底鞋", "短靴", "凉鞋", "马丁靴", "长靴", "玛丽珍", "老爹鞋", "高跟鞋"],
  };
  for (const [slot, types] of Object.entries(sets)) {
    const drawn = new Set(types.map((type) => figureSvg({ [slot]: { type, color: "灰色" } })));
    assert.equal(drawn.size, types.length, `${slot}：${types.length} 种款式只画出 ${drawn.size} 种`);
  }
});

test("人台：传了体型就按身高缩放、按胖瘦拉宽，头不跟着变宽；女性有长发", () => {
  const look: Look = { top: { type: "T恤", color: "白色" }, bottom: { type: "牛仔裤", color: "蓝色" }, shoes: { type: "板鞋" } };
  const base = figureSvg(look);
  const slim = figureSvg(look, { heightScale: 0.9, widthScale: 0.88, gender: "female" });
  const wide = figureSvg(look, { heightScale: 1, widthScale: 1.3, gender: "male" });
  assert.equal(new Set([base, slim, wide]).size, 3);
  assert.ok(slim.includes("scale(0.900)") && slim.includes("scale(0.880 1)"));
  assert.ok(wide.includes("scale(1.300 1)"));
  const longHair = "M 100.5 3.5 Q 83.5 3 83 24";
  assert.ok(slim.includes(longHair) && !wide.includes(longHair) && !base.includes(longHair));
  // 头画在最后、在宽度缩放之外
  assert.ok(wide.indexOf("M 100.5 5 Q 87.5 5") > wide.indexOf('data-g="shoes:'), "头要画在衣服和鞋之后");
  assert.notEqual(figureDataUri(look), figureDataUri(look, { heightScale: 0.9, widthScale: 1, gender: "any" }));
});

test("试搭选项：每一类都有款式，颜色都认得出", () => {
  assert.equal(SLOTS.length, 5);
  for (const slot of SLOTS) assert.ok(TYPES[slot.key].length >= 3, slot.key);
  for (const name of COLORS) assert.ok(tone({ color: name }), `${name} 没有色值`);
});

test("人台：所有款式随便搭配都能画出完整的 SVG（标签配对、没有 NaN、只含 ASCII）", () => {
  let count = 0;
  const check = (look: Look) => {
    const svg = figureSvg(look);
    assert.equal((svg.match(/<g[ >]/g) ?? []).length, (svg.match(/<\/g>/g) ?? []).length, "g 标签不配对");
    assert.ok(!/NaN|undefined|Infinity/.test(svg), `出现无效数值：${JSON.stringify(look)}`);
    assert.ok([...svg].every((char) => char.charCodeAt(0) < 128), "含非 ASCII 字符，base64 会出错");
    assert.ok(svg.startsWith("<svg") && svg.endsWith("</svg>"));
    assert.ok(svg.length < 40_000, `太大：${svg.length}`);
    count++;
  };
  for (const top of TYPES.top) for (const bottom of TYPES.bottom) for (const outerwear of TYPES.outerwear) for (const shoes of TYPES.shoes) {
    check({ top: { type: top, color: "蓝色" }, bottom: { type: bottom, color: "黑色" }, outerwear: { type: outerwear, color: "灰色" }, shoes: { type: shoes, color: "白色" } });
  }
  for (const dress of TYPES.dress) for (const outerwear of TYPES.outerwear) for (const shoes of TYPES.shoes) check({ dress: { type: dress, color: "红色" }, outerwear: { type: outerwear }, shoes: { type: shoes } });
  for (const top of ["高领毛衣", "针织马甲", "短款T恤"]) for (const bottom of ["百褶裙", "铅笔裙", "喇叭裤", "五分裤"]) for (const outerwear of ["皮夹克", "牛仔外套", "羽绒马甲", "马甲"]) for (const shoes of ["马丁靴", "长靴", "玛丽珍", "老爹鞋"]) {
    check({ top: { type: top, color: "白色" }, bottom: { type: bottom, color: "黑色" }, outerwear: { type: outerwear, color: "灰色" }, shoes: { type: shoes, color: "棕色" } });
  }
  for (const dress of ["旗袍", "连体裤"]) for (const outerwear of ["皮夹克", "马甲"]) check({ dress: { type: dress, color: "红色" }, outerwear: { type: outerwear } });
  check({ top: { type: "POLO衫", color: "豹纹" }, bottom: { type: "中长半裙", color: "碎花" }, outerwear: { type: "羽绒服" } });
  assert.ok(count > 1000);
});

test("人台：base64 和标准结果一致，data URI 解出来就是 SVG", () => {
  assert.equal(toBase64("Man"), "TWFu");
  assert.equal(toBase64("Ma"), "TWE=");
  assert.equal(toBase64("M"), "TQ==");
  assert.equal(toBase64(""), "");
  const look: Look = { top: { type: "毛衣", color: "米色" }, bottom: { type: "阔腿裤", color: "黑色" }, shoes: { type: "短靴", color: "棕色" } };
  const uri = figureDataUri(look);
  assert.ok(uri.startsWith("data:image/svg+xml;base64,"));
  assert.equal(Buffer.from(uri.split(",")[1] ?? "", "base64").toString("utf8"), figureSvg(look));
  assert.equal(figureDataUri(look), uri, "同样的搭配走缓存");
});

test("人台：浅色衣服（白、米、浅灰）加一圈描边，深色和彩色不加；描边不改变画了什么，标签仍然配对", () => {
  const white = figureSvg({ top: { type: "衬衫", color: "白色" } });
  const black = figureSvg({ top: { type: "衬衫", color: "黑色" } });
  const blue = figureSvg({ top: { type: "衬衫", color: "蓝色" } });
  const unpicked = figureSvg({ top: { type: "衬衫" } });
  assert.ok(white.includes(`stroke="${OUTLINE}"`) && unpicked.includes(`stroke="${OUTLINE}"`), "没选颜色时用的浅灰也要描边");
  assert.ok(!black.includes(`stroke="${OUTLINE}"`) && !blue.includes(`stroke="${OUTLINE}"`));
  assert.deepEqual(groups(white), ["top:shirt"]);
  for (const svg of [white, black]) assert.equal((svg.match(/<g[ >]/g) ?? []).length, (svg.match(/<\/g>/g) ?? []).length);
  assert.equal(isLightPaint("#f7f5ef"), true);
  assert.equal(isLightPaint("#25272a"), false);
  assert.equal(isLightPaint("#4a6fa5"), false);
});
