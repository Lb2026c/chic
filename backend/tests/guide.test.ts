import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { buildGuide, type GuideItem } from "../src/services/guide.js";
import { dominantColor, nearestColorName } from "../src/services/palette.js";
import { buildShopping, findStarter, STARTER } from "../src/services/starter.js";
import { familyOfName } from "../src/services/style.js";

// ---------- 纯逻辑 ----------
function pixels(width: number, height: number, paint: (x: number, y: number) => [number, number, number]): Uint8Array {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 3);
  return data;
}
const scene = (code: string, name = "测试场合") => ({ code, name, taboos: [{ rule: "避免过度暴露" }] });
let nextId = 1;
const owned = (category: string, subCategory: string, colorName: string): GuideItem =>
  ({ id: nextId++, category, subCategory, colorName, colorHex: null, styleTags: null, thumbUrl: null, imageUrl: null });

test("主色：跳过白色背景，取中间衣物的颜色；白衣服拍在白底上也能认出来", () => {
  const onWhite = (color: [number, number, number]) => pixels(10, 10, (x, y) => (x < 2 || x >= 8 || y < 2 || y >= 8 ? [250, 250, 250] : color));
  assert.equal(dominantColor(onWhite([200, 40, 40]), 10, 10, 3)?.name, "红色");
  assert.equal(dominantColor(onWhite([35, 47, 75]), 10, 10, 3)?.name, "藏青");
  assert.equal(dominantColor(onWhite([35, 47, 75]), 10, 10, 3)?.hex, "#232f4b");
  assert.equal(dominantColor(pixels(10, 10, () => [248, 248, 245]), 10, 10, 3)?.name, "白色");
  assert.equal(dominantColor(new Uint8Array(4), 2, 2, 1), null, "通道数不够");
  assert.equal(dominantColor(new Uint8Array(3), 10, 10, 3), null, "数据长度不够");
  assert.equal(nearestColorName(20, 20, 20), "黑色");
});

test("指南：一件衣服都没有也有内容——按气温决定外套，温度范围外的公式不出现", () => {
  const cold = buildGuide({ scene: scene("daily_commute"), temperature: 12, wardrobe: [], pieces: [], anchorIds: [] });
  assert.equal(cold.mode, "guide");
  assert.deepEqual(cold.formulas.map((formula) => formula.id), ["dc-shirt", "dc-knit", "dc-dress"], "12 度：T 恤那条要 18 度以上，不出现");
  assert.ok(cold.formulas.every((formula) => formula.slots.some((slot) => slot.category === "outerwear")), "低于 20 度都要带外套");
  assert.ok(cold.formulas.every((formula) => formula.slots.every((slot) => slot.status === "suggest" && slot.colors.length > 0)));
  assert.equal(cold.band?.label, "8–15℃");
  assert.ok(cold.fabric && cold.palettes.length >= 2 && cold.silhouette && cold.avoid.includes("避免过度暴露"));
  const hot = buildGuide({ scene: scene("daily_commute"), temperature: 28, wardrobe: [], pieces: [], anchorIds: [] });
  assert.deepEqual(hot.formulas.map((formula) => formula.id), ["dc-shirt", "dc-dress", "dc-tee"], "28 度：针织衫那条不出现");
  assert.ok(hot.formulas.every((formula) => !formula.slots.some((slot) => slot.category === "outerwear")));
  const unknown = buildGuide({ scene: scene("daily_commute"), wardrobe: [], pieces: [], anchorIds: [] });
  assert.equal(unknown.band, null);
  assert.equal(unknown.temperature, null);
  assert.equal(unknown.formulas.length, 3);
  const fallback = buildGuide({ scene: scene("some_new_scene"), temperature: 20, wardrobe: [], pieces: [], anchorIds: [] });
  assert.ok(fallback.formulas.length >= 1, "没有专门规则的场合退回通勤公式");
});

test("指南：规则要求必穿的外套（面试西装）在热天也保留", () => {
  const result = buildGuide({ scene: scene("interview_finance"), temperature: 30, wardrobe: [], pieces: [], anchorIds: [] });
  assert.ok(result.formulas.every((formula) => formula.slots.some((slot) => slot.category === "outerwear")));
});

test("指南：只有一件也行——围绕它搭，下装和鞋的颜色建议与它协调", () => {
  const result = buildGuide({
    scene: scene("daily_commute"), temperature: 20, wardrobe: [], anchorIds: [],
    pieces: [{ category: "top", subCategory: "针织衫", colorName: "红色" }],
  });
  assert.equal(result.mode, "mixed");
  assert.equal(result.pool.temporary, 1);
  const first = result.formulas[0];
  assert.ok(first?.usesAnchor);
  const top = first?.slots.find((slot) => slot.category === "top");
  assert.equal(top?.status, "temp");
  assert.equal(top?.item?.name, "针织衫");
  const suggested = result.formulas.flatMap((formula) => formula.slots.filter((slot) => slot.status === "suggest").flatMap((slot) => slot.colors));
  assert.ok(suggested.length > 0);
  assert.ok(suggested.every((name) => ["neutral", "red", "unknown"].includes(familyOfName(name))), `红色上衣只配中性色或同色系，实际建议：${suggested.join(",")}`);
  assert.ok(!result.formulas.some((formula) => formula.id === "dc-dress"), "围绕上装搭时，不需要上装的连衣裙公式排在后面");
});

test("指南：衣橱里有的优先用上，凑齐了就是「你的衣物搭配」；待洗的不会传进来所以不参与", () => {
  const closet = [owned("top", "衬衫", "白色"), owned("bottom", "休闲裤", "黑色"), owned("shoes", "乐福鞋", "棕色")];
  const result = buildGuide({ scene: scene("daily_commute"), temperature: 22, wardrobe: closet, pieces: [], anchorIds: [] });
  assert.equal(result.mode, "wardrobe");
  const first = result.formulas[0];
  assert.equal(first?.id, "dc-shirt");
  assert.ok(first?.complete);
  assert.deepEqual(first?.slots.map((slot) => slot.status), ["owned", "owned", "owned"]);
  assert.deepEqual(first?.slots.map((slot) => slot.item?.id), closet.map((entry) => entry.id));
  const partial = buildGuide({ scene: scene("daily_commute"), temperature: 22, wardrobe: closet.slice(0, 2), pieces: [], anchorIds: [] });
  assert.equal(partial.mode, "mixed");
  assert.equal(partial.formulas[0]?.slots.find((slot) => slot.category === "shoes")?.status, "suggest");
});

test("指南：规则严格的位置（面试衬衫、西装）不会拿不合适的衣物凑数", () => {
  const closet = [owned("top", "T恤", "白色"), owned("bottom", "牛仔裤", "蓝色"), owned("outerwear", "连帽衫", "灰色"), owned("shoes", "运动鞋", "白色")];
  const result = buildGuide({ scene: scene("interview_finance"), temperature: 20, wardrobe: closet, pieces: [], anchorIds: [] });
  const classic = result.formulas.find((formula) => formula.id === "fin-classic");
  assert.ok(classic);
  assert.ok(classic.slots.every((slot) => slot.status === "suggest"), "T恤不是衬衫，牛仔裤不是西裤，连帽衫不是西装，运动鞋不是皮鞋");
});

test("指南：不想穿的颜色不会被建议，衣橱里这个颜色的也不参与，但指定要围绕的除外", () => {
  const black = owned("bottom", "休闲裤", "黑色");
  const result = buildGuide({ scene: scene("daily_commute"), temperature: 20, wardrobe: [black], pieces: [], anchorIds: [], prefs: { styles: [], avoidColors: ["黑"] } });
  assert.equal(result.pool.wardrobe, 0, "黑色的裤子被排除");
  for (const formula of result.formulas) for (const slot of formula.slots) assert.ok(!slot.colors.some((name) => name.includes("黑")), `${formula.id}/${slot.label} 不该建议黑色`);
  assert.ok(result.palettes.every((palette) => !palette.includes("黑")));
  const forced = buildGuide({ scene: scene("daily_commute"), temperature: 20, wardrobe: [black], pieces: [], anchorIds: [black.id], prefs: { styles: [], avoidColors: ["黑"] } });
  assert.equal(forced.pool.wardrobe, 1, "明确说要围绕这件搭，就用它");
  assert.ok(forced.formulas[0]?.usesAnchor);
});

test("指南：偏好的风格让对应公式排得更靠前", () => {
  const plain = buildGuide({ scene: scene("friends_gathering"), temperature: 22, wardrobe: [], pieces: [], anchorIds: [] });
  assert.equal(plain.formulas[0]?.id, "fg-hoodie");
  const liked = buildGuide({ scene: scene("friends_gathering"), temperature: 22, wardrobe: [], pieces: [], anchorIds: [], prefs: { styles: ["优雅"], avoidColors: [] } });
  assert.equal(liked.formulas[0]?.id, "fg-dress", "喜欢优雅风格，连衣裙那条排第一");
});

test("常见单品清单：键不重复，类别合法，颜色和季节齐全", () => {
  assert.equal(new Set(STARTER.map((entry) => entry.key)).size, STARTER.length);
  for (const entry of STARTER) {
    assert.ok(["top", "bottom", "dress", "outerwear", "shoes", "bag"].includes(entry.category), entry.key);
    assert.ok(entry.colors.length >= 1 && entry.seasons.length >= 1, entry.key);
  }
  assert.equal(findStarter("white-sneaker")?.name, "小白鞋");
  assert.equal(findStarter("nope"), undefined);
});

test("补衣建议：空衣橱也有建议，先补最缺的类别；已有的不重复建议；不想穿的颜色不建议", () => {
  const empty = buildShopping([], []);
  assert.deepEqual(empty.map((pick) => pick.category), ["top", "bottom", "shoes"]);
  assert.equal(new Set(empty.map((pick) => `${pick.name}/${pick.colorName}`)).size, 3);
  assert.ok(empty.every((pick) => pick.reason.length > 0));
  const hasShirt = buildShopping([{ id: 1, category: "top", subCategory: "衬衫", colorName: "白色", colorHex: null }], []);
  assert.ok(!hasShirt.some((pick) => pick.name === "衬衫" && pick.colorName === "白色"));
  const noWhite = buildShopping([], ["白"]);
  assert.ok(noWhite.every((pick) => !pick.colorName.includes("白")));
  const rich = buildShopping([
    { id: 1, category: "top", subCategory: "T恤", colorName: "白色", colorHex: null }, { id: 2, category: "bottom", subCategory: "牛仔裤", colorName: "蓝色", colorHex: null },
    { id: 3, category: "shoes", subCategory: "小白鞋", colorName: "白色", colorHex: null },
  ], []);
  assert.ok(rich.every((pick) => pick.newCombos >= 1), "已有基础款时，新增的每一件都能多搭出几套");
});

// ---------- 接口 ----------
const origin = "http://localhost:5173";
let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-guide-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-guide-tests-only-0123456789";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = join(directory, "uploads");
  process.env.GUEST_RATE_MAX = "1000";
  process.env.WRITE_RATE_MAX = "1000";
  await import("../src/db/migrate.js");
  database = await import("../src/db/index.js");
  await (await import("./helpers/seed-scenes.js")).seedScenes();
  const { createApp } = await import("../src/app.js");
  appServer = createApp().listen(0);
  await new Promise<void>((resolveListen) => appServer.once("listening", resolveListen));
  const address = appServer.address();
  if (!address || typeof address === "string") throw new Error("No test address");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (appServer) await new Promise<void>((resolveClose, reject) => appServer.close((error) => error ? reject(error) : resolveClose()));
  database?.closeDatabase();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function call(path: string, init: { method?: string; cookie?: string; json?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (init.method && init.method !== "GET") headers.Origin = origin;
  if (init.cookie) headers.Cookie = init.cookie;
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, { method: init.method ?? "GET", headers, body: init.json !== undefined ? JSON.stringify(init.json) : undefined });
  const text = await response.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = undefined; }
  return { status: response.status, body, text };
}
async function guest(): Promise<string> {
  const result = await fetch(`${baseUrl}/api/v1/auth/guest`, { method: "POST" });
  assert.equal(result.status, 200, await result.text());
  return result.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
}
async function makeItem(cookie: string, json: Record<string, unknown>) {
  const result = await call("/api/v1/wardrobe/items", { method: "POST", cookie, json });
  assert.equal(result.status, 201, result.text);
  return result.body.data as { id: number };
}

test("指南接口：不登录也能用；场合不存在 404；参数不合法 400", async () => {
  const anonymous = await call("/api/v1/guide", { method: "POST", json: { sceneCode: "daily_commute", temperature: 12 } });
  assert.equal(anonymous.status, 200, anonymous.text);
  assert.equal(anonymous.body.data.mode, "guide");
  assert.equal(anonymous.body.data.signedIn, false);
  assert.equal(anonymous.body.data.temperature, 12);
  assert.equal(anonymous.body.data.formulas.length, 3);
  assert.equal((await call("/api/v1/guide", { method: "POST", json: { sceneCode: "no_such_scene" } })).status, 404);
  assert.equal((await call("/api/v1/guide", { method: "POST", json: { sceneCode: "daily_commute", pieces: [{ category: "bag" }] } })).status, 400);
  assert.equal((await call("/api/v1/guide", { method: "POST", json: { sceneCode: "daily_commute", pieces: Array.from({ length: 7 }, () => ({ category: "top" })) } })).status, 400);
  assert.equal((await call("/api/v1/guide", { method: "POST", json: { sceneCode: "daily_commute", extra: 1 } })).status, 400);
  const noOrigin = await fetch(`${baseUrl}/api/v1/guide`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sceneCode: "daily_commute" }) });
  assert.equal(noOrigin.status, 403, "和其他写接口一样要求可信来源");
});

test("指南接口：用上衣橱；待洗的不参与，但指定围绕的会用；临时衣物不入库；不用衣橱可关闭", async () => {
  const cookie = await guest();
  const shirt = await makeItem(cookie, { category: "top", subCategory: "衬衫", colorName: "白色" });
  const pants = await makeItem(cookie, { category: "bottom", subCategory: "休闲裤", colorName: "黑色" });
  const shoes = await makeItem(cookie, { category: "shoes", subCategory: "乐福鞋", colorName: "棕色" });
  const ask = async (extra: Record<string, unknown> = {}) => (await call("/api/v1/guide", { method: "POST", cookie, json: { sceneCode: "daily_commute", temperature: 22, ...extra } })).body.data;
  const full = await ask();
  assert.equal(full.mode, "wardrobe");
  assert.equal(full.signedIn, true);
  assert.deepEqual(full.formulas[0].slots.map((slot: { item: { id: number } }) => slot.item.id), [shirt.id, pants.id, shoes.id]);
  assert.equal((await ask({ useWardrobe: false })).mode, "guide", "关掉就不用衣橱");

  await call("/api/v1/wardrobe/items/state", { method: "POST", cookie, json: { ids: [shirt.id], laundry: true } });
  const washing = await ask();
  assert.equal(washing.formulas[0].slots.find((slot: { category: string }) => slot.category === "top").status, "suggest", "待洗的衬衫不参与");
  const anchored = await ask({ anchorItemIds: [shirt.id] });
  assert.equal(anchored.formulas[0].slots.find((slot: { category: string }) => slot.category === "top").item.id, shirt.id, "指定围绕的即使待洗也会用");
  assert.equal((await call("/api/v1/guide", { method: "POST", cookie, json: { sceneCode: "daily_commute", anchorItemIds: [999999] } })).status, 404);

  const before = (await call("/api/v1/wardrobe/items", { cookie })).body.data.total;
  const temp = await ask({ pieces: [{ category: "outerwear", subCategory: "风衣", colorName: "米色" }], temperature: 12 });
  assert.ok(temp.formulas.some((formula: { slots: Array<{ status: string }> }) => formula.slots.some((slot) => slot.status === "temp")));
  assert.equal((await call("/api/v1/wardrobe/items", { cookie })).body.data.total, before, "临时衣物不会进衣橱");
});

test("偏好：默认为空，保存后读取到；场合和风格必须合法；指南会按偏好避开颜色", async () => {
  const cookie = await guest();
  const empty = (await call("/api/v1/prefs", { cookie })).body.data;
  assert.deepEqual(empty, { scenes: [], styles: [], avoidColors: [], gender: "any", set: false });
  assert.equal((await call("/api/v1/prefs")).status, 401);
  assert.equal((await call("/api/v1/prefs", { method: "PUT", cookie, json: { scenes: ["no_such"], styles: [], avoidColors: [] } })).status, 404);
  assert.equal((await call("/api/v1/prefs", { method: "PUT", cookie, json: { scenes: [], styles: ["朋克"], avoidColors: [] } })).status, 400);
  assert.equal((await call("/api/v1/prefs", { method: "PUT", cookie, json: { scenes: [], styles: [], avoidColors: Array.from({ length: 7 }, (_, index) => `色${index}`) } })).status, 400);
  const saved = await call("/api/v1/prefs", { method: "PUT", cookie, json: { scenes: ["daily_commute", "first_date", "daily_commute"], styles: ["简约", "简约"], avoidColors: ["黑"] } });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual(saved.body.data, { scenes: ["daily_commute", "first_date"], styles: ["简约"], avoidColors: ["黑"], gender: "any", set: true });
  const again = await call("/api/v1/prefs", { method: "PUT", cookie, json: { scenes: [], styles: [], avoidColors: ["粉"] } });
  assert.deepEqual(again.body.data.avoidColors, ["粉"], "再次保存是覆盖");
  await call("/api/v1/prefs", { method: "PUT", cookie, json: { scenes: [], styles: [], avoidColors: ["黑"] } });
  const guide = (await call("/api/v1/guide", { method: "POST", cookie, json: { sceneCode: "daily_commute", temperature: 20 } })).body.data;
  assert.equal(guide.prefsApplied, true);
  for (const formula of guide.formulas) for (const slot of formula.slots) assert.ok(!slot.colors.some((name: string) => name.includes("黑")));
});

test("游客升级为正式账号：偏好跟着走；已有账号有偏好时保留已有的", async () => {
  const cookie = await guest();
  assert.equal((await call("/api/v1/prefs", { method: "PUT", cookie, json: { scenes: [], styles: ["休闲"], avoidColors: [] } })).status, 200);
  const signUp = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "偏好迁移", email: "prefs-move@example.test", password: "test-password-1234" }),
  });
  assert.equal(signUp.status, 200, await signUp.text());
  const upgraded = signUp.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  assert.deepEqual((await call("/api/v1/prefs", { cookie: upgraded })).body.data.styles, ["休闲"]);
});

test("勾选式建衣橱：一次建多件、不用照片；重复不再建；颜色必须是可选项；未知单品 404", async () => {
  const cookie = await guest();
  const list = (await call("/api/v1/starter", { cookie })).body.data.items as Array<{ key: string }>;
  assert.equal(list.length, STARTER.length);
  assert.equal((await call("/api/v1/starter")).status, 401);
  const created = await call("/api/v1/starter", { method: "POST", cookie, json: { picks: [{ key: "shirt" }, { key: "jeans", colorName: "黑色" }, { key: "white-sneaker" }, { key: "shirt" }] } });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.body.data.created.length, 3, "同一次里重复的键只算一件");
  const items = (await call("/api/v1/wardrobe/items", { cookie })).body.data;
  assert.equal(items.total, 3);
  const shirt = items.items.find((row: { subCategory: string }) => row.subCategory === "衬衫");
  assert.equal(shirt.colorName, "白色", "不指定颜色就用默认色");
  assert.deepEqual(shirt.seasons, ["spring", "summer", "autumn"]);
  assert.equal(shirt.imageUrl, null);
  const again = await call("/api/v1/starter", { method: "POST", cookie, json: { picks: [{ key: "shirt" }, { key: "tee" }] } });
  assert.deepEqual([again.body.data.created.length, again.body.data.skipped], [1, 1]);
  assert.equal((await call("/api/v1/starter", { method: "POST", cookie, json: { picks: [{ key: "shirt", colorName: "荧光绿" }] } })).status, 400);
  assert.equal((await call("/api/v1/starter", { method: "POST", cookie, json: { picks: [{ key: "nope" }] } })).status, 404);
  assert.equal((await call("/api/v1/starter", { method: "POST", cookie, json: { picks: [] } })).status, 400);
  assert.equal((await call("/api/v1/wardrobe/items", { cookie })).body.data.total, 4, "失败的请求不会留下半截数据");
});

test("补衣建议接口：空衣橱也有 3 条；要登录", async () => {
  const cookie = await guest();
  const result = await call("/api/v1/insights/shopping", { cookie });
  assert.equal(result.status, 200, result.text);
  assert.equal(result.body.data.picks.length, 3);
  assert.equal((await call("/api/v1/insights/shopping")).status, 401);
});

test("上传照片会顺带猜主色，猜不出时也不影响上传", async () => {
  const cookie = await guest();
  const navy = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#232f4b" } }).png().toBuffer();
  const response = await fetch(`${baseUrl}/api/v1/assets`, { method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "image/png" }, body: navy });
  const body = await response.json() as { data: { colorName: string | null; colorHex: string | null; url: string } };
  assert.equal(response.status, 201);
  assert.equal(body.data.colorName, "藏青");
  assert.match(body.data.colorHex ?? "", /^#[0-9a-f]{6}$/);
});

test("推荐：缺件时给出具体的颜色建议", async () => {
  const cookie = await guest();
  await makeItem(cookie, { category: "top", subCategory: "衬衫", colorName: "白色" });
  const result = await call("/api/v1/recommendations", { method: "POST", cookie, json: { sceneCode: "interview_finance", temperature: 20 } });
  assert.equal(result.status, 200, result.text);
  const first = result.body.data.recommendations[0];
  assert.ok(first.missingCategories.length > 0);
  assert.ok(Array.isArray(first.missingAdvice) && first.missingAdvice.length > 0);
  assert.ok(first.missingAdvice.every((entry: { label: string; hint: string }) => entry.label && entry.hint.includes("颜色选")));
  assert.equal(new Set(first.missingAdvice.map((entry: { category: string }) => entry.category)).size, first.missingAdvice.length, "同一类只写一次");
});

test("指南：每个场合在任何气温、任何穿搭类型下都有公式，男装不出现连衣裙", () => {
  const seeds = JSON.parse(readFileSync(new URL("../src/db/seeds/scenes.json", import.meta.url), "utf8")) as Array<{ code: string; name: string }>;
  assert.ok(seeds.length >= 16);
  for (const seed of seeds) {
    for (const temperature of [undefined, -20, 0, 10, 20, 30, 40]) {
      for (const gender of ["any", "female", "male"] as const) {
        const guide = buildGuide({ scene: scene(seed.code, seed.name), temperature, wardrobe: [], pieces: [], anchorIds: [], prefs: { styles: [], avoidColors: [], gender } });
        const where = `${seed.code} ${temperature ?? "无气温"} ${gender}`;
        assert.ok(guide.formulas.length > 0, `${where}：没有公式`);
        if (gender === "male") assert.ok(guide.formulas.every((formula) => formula.slots.every((slot) => slot.category !== "dress")), `${where}：男装出现了连衣裙`);
      }
    }
  }
});
