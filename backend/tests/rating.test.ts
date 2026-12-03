import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import {
  CATEGORIES, COLOR_CANDIDATES, TYPE_CANDIDATES, colorHarmony, colorPartners, completeOutfit, formalityOf, rateOutfit, suggestImprovements, suggestOutfits, toneOf, warmthOf,
  type RatePiece, type RateScene,
} from "../src/services/rating.js";

// ---------- 纯逻辑 ----------
const finance: RateScene = { code: "interview_finance", name: "面试 · 金融", formality: 4, forbiddenItems: ["运动鞋", "拖鞋", "破洞牛仔", "短裙"], palette: ["#1F2933", "#FFFFFF", "#3B4A5A", "#C9B79C"] };
const casual: RateScene = { code: "weekend_casual", name: "周末休闲", formality: 1, forbiddenItems: [], palette: [] };
const piece = (category: RatePiece["category"], subCategory: string, colorName: string): RatePiece => ({ category, subCategory, colorName });
const suit = [piece("top", "白衬衫", "白色"), piece("bottom", "西裤", "黑色"), piece("outerwear", "西装外套", "藏青"), piece("shoes", "皮鞋", "黑色")];

test("颜色：候选颜色都认得出；花纹、不认识的、没填的各归各类", () => {
  for (const name of COLOR_CANDIDATES) { const tone = toneOf(name); assert.equal(tone.name, name); assert.ok(tone.hex, name); }
  assert.equal(toneOf("格子").kind, "pattern");
  assert.equal(toneOf("纯黑").kind, "black");
  assert.equal(toneOf("牛仔蓝").kind, "denim");
  assert.equal(toneOf("").kind, "unknown");
  assert.equal(toneOf("zzz").kind, "unknown");
});

test("配色：一个主色加中性色最稳；彩色越多越乱；花纹叠花纹扣分；黑配藏青提醒", () => {
  const score = (...names: string[]) => colorHarmony(names.map((name) => toneOf(name))).score;
  assert.ok(score("白色", "黑色", "灰色") >= 85);
  assert.ok(score("红色", "白色", "黑色") >= 85);
  assert.ok(score("红色", "绿色", "黄色") < 60);
  assert.ok(score("红色", "绿色", "黄色", "紫色") < score("红色", "绿色", "黄色"));
  assert.ok(score("格子", "花色") < 70);
  assert.ok(score("黑色", "藏青") < score("白色", "藏青"));
  assert.ok(score("浅蓝", "藏青") >= 85, "同色系深浅搭配很和谐");
  assert.ok(colorHarmony([toneOf("红色"), toneOf("绿色")]).notes.length > 0);
});

test("款式：正式程度和保暖都在合理范围，西装比 T 恤正式，羽绒服比衬衫暖", () => {
  assert.ok(formalityOf(piece("outerwear", "西装外套", "")) > formalityOf(piece("top", "T恤", "")));
  assert.equal(formalityOf(piece("bottom", "休闲西裤", "")), 3, "休闲西裤降一级");
  assert.equal(formalityOf(piece("top", "牛仔衬衫", "")), 2);
  assert.equal(formalityOf({ category: "shoes" }), 2, "没填名称按一般情况");
  assert.ok(warmthOf(piece("outerwear", "羽绒服", "")) > warmthOf(piece("outerwear", "风衣", "")));
  assert.ok(warmthOf(piece("bottom", "短裤", "")) < warmthOf(piece("bottom", "牛仔裤", "")));
  for (const category of CATEGORIES) for (const type of TYPE_CANDIDATES[category]) {
    const level = formalityOf(piece(category, type, ""));
    assert.ok(level >= 1 && level <= 4 && warmthOf(piece(category, type, "")) > 0, `${category} ${type}`);
  }
});

test("评分：标准正装在面试里分数高，红绿黄加运动鞋分数低，并说得出为什么", () => {
  const good = rateOutfit({ pieces: suit, scene: finance, temperature: 18 });
  assert.ok(good.score >= 90, `正装 ${good.score}`);
  assert.equal(good.dimensions.length, 5);
  assert.ok(good.dimensions.every((dimension) => dimension.applicable));
  const bad = rateOutfit({ pieces: [piece("top", "T恤", "红色"), piece("bottom", "短裤", "绿色"), piece("shoes", "运动鞋", "黄色")], scene: finance, temperature: 18 });
  assert.ok(bad.score <= 55, `红绿黄 ${bad.score}`);
  assert.ok(bad.issues.some((line) => line.includes("运动鞋")), "要点名运动鞋不适合");
  assert.ok(bad.issues.some((line) => line.startsWith("配色")));
  assert.ok(bad.score < good.score);
});

test("评分：没选场合、没有气温时，那一项不计分，其余按比例折算；全是整数 0–100", () => {
  const partial = rateOutfit({ pieces: [piece("top", "衬衫", "白色"), piece("bottom", "休闲裤", "卡其"), piece("shoes", "板鞋", "白色")] });
  assert.equal(partial.dimensions.find((dimension) => dimension.key === "scene")?.applicable, false);
  assert.equal(partial.dimensions.find((dimension) => dimension.key === "weather")?.applicable, false);
  assert.ok(Number.isInteger(partial.score) && partial.score >= 0 && partial.score <= 100);
  assert.ok(partial.score >= 85, `${partial.score}`);
  const colorless = rateOutfit({ pieces: [{ category: "top" }, { category: "bottom" }] });
  assert.equal(colorless.dimensions.find((dimension) => dimension.key === "color")?.applicable, false);
});

test("评分：气温——零下穿短裤凉鞋要提醒，羽绒服合适；三十五度穿大衣太厚；差一点点不唠叨", () => {
  const cold = rateOutfit({ temperature: -3, pieces: [piece("top", "T恤", "白色"), piece("bottom", "短裤", "黑色"), piece("shoes", "凉鞋", "黑色")] });
  const weather = cold.dimensions.find((dimension) => dimension.key === "weather");
  assert.equal(weather?.score, 0);
  assert.ok(cold.issues.some((line) => line.includes("凉鞋")) && cold.issues.some((line) => line.includes("短裤")));
  const warm = rateOutfit({ temperature: -3, pieces: [piece("top", "毛衣", "米色"), piece("bottom", "牛仔裤", "蓝色"), piece("outerwear", "羽绒服", "黑色"), piece("shoes", "短靴", "棕色")] });
  assert.ok((warm.dimensions.find((dimension) => dimension.key === "weather")?.score ?? 0) >= 18);
  const hot = rateOutfit({ temperature: 35, pieces: [piece("dress", "连衣裙", "白色"), piece("outerwear", "大衣", "黑色"), piece("shoes", "凉鞋", "米色")] });
  assert.ok(hot.issues.some((line) => line.includes("偏厚")));
  const near = rateOutfit({ temperature: 22, pieces: [piece("top", "卫衣", "灰色"), piece("bottom", "牛仔裤", "蓝色"), piece("shoes", "板鞋", "白色")] });
  assert.ok(!near.issues.some((line) => line.startsWith("天气")), "只差一点点的不算问题");
});

test("评分：完整度——缺下装、缺鞋、冷天没外套都会指出；连衣裙不再要求上下装", () => {
  const onlyTop = rateOutfit({ temperature: 5, pieces: [piece("top", "衬衫", "白色")] });
  assert.ok(onlyTop.issues.some((line) => line.includes("还缺下装")));
  assert.ok(onlyTop.issues.some((line) => line.includes("还没选鞋")));
  assert.ok(onlyTop.issues.some((line) => line.includes("外套")));
  const dress = rateOutfit({ temperature: 24, pieces: [piece("dress", "连衣裙", "米色"), piece("shoes", "平底鞋", "白色")] });
  assert.equal(dress.dimensions.find((dimension) => dimension.key === "complete")?.score, 15);
});

test("评分：改的建议——已经很好就不挑毛病；热天穿大衣会建议去掉外套；每条建议真的能涨分", () => {
  const good = rateOutfit({ pieces: suit, scene: finance, temperature: 18 });
  assert.deepEqual(suggestImprovements({ pieces: suit, scene: finance, temperature: 18 }, good), []);
  const input = { temperature: 35, pieces: [piece("dress", "连衣裙", "白色"), piece("outerwear", "大衣", "黑色"), piece("shoes", "凉鞋", "米色")] };
  const current = rateOutfit(input);
  const changes = suggestImprovements(input, current);
  assert.ok(changes.some((change) => change.kind === "remove" && change.category === "outerwear"));
  assert.ok(changes.length <= 3 && changes.every((change) => change.gain >= 5 && change.reason.length > 0));
  const worse = [piece("top", "T恤", "红色"), piece("bottom", "牛仔裤", "绿色"), piece("shoes", "运动鞋", "黄色")];
  const base = rateOutfit({ pieces: worse, scene: casual, temperature: 22 });
  for (const change of suggestImprovements({ pieces: worse, scene: casual, temperature: 22 }, base)) {
    const next = worse.map((entry) => (entry.category === change.category ? { ...entry, ...(change.kind === "color" ? { colorName: change.to } : change.kind === "type" ? { subCategory: change.to } : {}) } : entry));
    assert.ok(rateOutfit({ pieces: next, scene: casual, temperature: 22 }).score >= base.score + change.gain - 0.5, `${change.reason} 没涨分`);
  }
});

test("补全：缺哪类补哪类，已选的不动；男装不补裙子；补完分数不低于原来", () => {
  const start: RatePiece[] = [piece("top", "衬衫", "白色")];
  const done = completeOutfit({ pieces: start, scene: finance, temperature: 12 }, "male");
  const byCategory = new Map(done.pieces.map((entry) => [entry.category, entry]));
  assert.deepEqual(byCategory.get("top"), { ...start[0], added: false });
  for (const category of ["bottom", "shoes", "outerwear"] as const) assert.equal(byCategory.get(category)?.added, true, category);
  assert.ok(done.pieces.every((entry) => !/裙/.test(entry.subCategory ?? "")));
  assert.ok(done.rating.score >= rateOutfit({ pieces: start, scene: finance, temperature: 12 }).score);
  assert.ok(done.rating.score >= 90, `${done.rating.score}`);
  const dressed = completeOutfit({ pieces: [piece("dress", "连衣裙", "米色")], temperature: 24 }, "female");
  assert.ok(!dressed.pieces.some((entry) => entry.category === "top" || entry.category === "bottom"), "有连衣裙就不补上下装");
  assert.ok(dressed.pieces.some((entry) => entry.category === "shoes"));
  const hotCasual = completeOutfit({ pieces: [piece("top", "T恤", "白色")], scene: casual, temperature: 30 }, "any");
  assert.ok(!hotCasual.pieces.some((entry) => entry.category === "outerwear"), "三十度不补外套");
});

test("推荐几套：什么都不选也有三套，按分数从高到低，起点的款式和颜色都不重复，每套都是完整的", () => {
  const list = suggestOutfits({ pieces: [], scene: finance, temperature: 18 });
  assert.equal(list.length, 3);
  for (let index = 1; index < list.length; index++) assert.ok((list[index] as (typeof list)[number]).rating.score <= (list[index - 1] as (typeof list)[number]).rating.score);
  assert.equal(new Set(list.map((entry) => entry.anchor)).size, list.length, "起点款式不重复");
  const starts = list.map((entry) => entry.pieces.find((item) => item.subCategory === entry.anchor)?.colorName);
  assert.equal(new Set(starts).size, list.length, "起点颜色不重复");
  assert.equal(new Set(list.map((entry) => JSON.stringify(entry.pieces))).size, list.length, "三套不是同一套");
  for (const entry of list) {
    assert.ok(entry.rating.score >= 85, `${entry.rating.score}`);
    const has = new Set(entry.pieces.map((item) => item.category));
    assert.ok(has.has("shoes") && (has.has("dress") || (has.has("top") && has.has("bottom"))), "上下装或连衣裙加鞋都要有");
  }
});

test("推荐几套：已选的件原样保留；男装没有裙子；样样都选了就只有一套；各种条件都至少有一套", () => {
  const fixed = [piece("top", "衬衫", "白色")];
  for (const entry of suggestOutfits({ pieces: fixed, scene: casual, temperature: 15 })) {
    assert.deepEqual(entry.pieces.find((item) => item.category === "top"), { ...fixed[0], added: false });
  }
  const male = suggestOutfits({ pieces: [], scene: finance, temperature: 18 }, "male");
  assert.ok(male.length >= 2 && male.every((entry) => entry.pieces.every((item) => !/裙/.test(item.subCategory ?? ""))));
  const all = [piece("top", "衬衫", "白色"), piece("bottom", "牛仔裤", "蓝色"), piece("shoes", "板鞋", "白色"), piece("outerwear", "夹克", "黑色")];
  assert.equal(suggestOutfits({ pieces: all, temperature: 20 }).length, 1);
  for (const scene of [null, finance, casual]) for (const temperature of [undefined, -20, 35]) for (const gender of ["any", "female", "male"] as const) {
    assert.ok(suggestOutfits({ pieces: [], scene, temperature }, gender).length >= 1, `${scene?.code} ${temperature} ${gender}`);
  }
});

test("配色搭档：认得出的颜色分成很搭、可以搭、要小心三组；认不出返回空", () => {
  const navy = colorPartners("藏青");
  assert.ok(navy);
  const names = (key: string) => navy?.groups.find((group) => group.key === key)?.colors.map((entry) => entry.name) ?? [];
  assert.ok(names("best").includes("白色"));
  assert.ok(!names("best").includes("黑色"), "藏青配黑色不算很搭");
  const red = colorPartners("红色");
  assert.ok(red?.groups.find((group) => group.key === "careful")?.colors.some((entry) => entry.name === "绿色"));
  assert.ok(red?.groups.every((group) => group.colors.every((entry) => entry.name !== "红色")), "不会推荐自己");
  assert.equal(colorPartners("格子"), null);
  assert.equal(colorPartners("zzz"), null);
});

test("评分：所有场合、各种气温、随机组合都不会出错，分数始终是 0–100 的整数", () => {
  const scenes = JSON.parse(readFileSync(new URL("../src/db/seeds/scenes.json", import.meta.url), "utf8")) as Array<{ code: string; name: string; formality: number; forbiddenItems?: string[]; palette?: string[] }>;
  let seed = 7;
  const next = (limit: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % limit; };
  const colors = [...COLOR_CANDIDATES, "格子", "不认识", ""];
  for (let round = 0; round < 1500; round++) {
    const chosen = CATEGORIES.filter(() => next(2) === 0);
    if (!chosen.length) continue;
    const pieces = chosen.map((category) => ({ category, subCategory: next(4) === 0 ? undefined : TYPE_CANDIDATES[category][next(TYPE_CANDIDATES[category].length)], colorName: colors[next(colors.length)] || undefined }));
    const scene = next(3) === 0 ? null : scenes[next(scenes.length)] ?? null;
    const temperature = next(4) === 0 ? undefined : next(100) - 40;
    const result = rateOutfit({ pieces, scene, temperature });
    assert.ok(Number.isInteger(result.score) && result.score >= 0 && result.score <= 100, `${JSON.stringify(pieces)} → ${result.score}`);
    assert.ok(result.grade.length > 0 && result.summary.length > 0);
  }
});

test("试搭选项：前端页面的款式和颜色都在后端候选里（两边必须一致）", () => {
  const text = readFileSync(new URL("../../frontend/src/utils/studioOptions.ts", import.meta.url), "utf8");
  for (const category of CATEGORIES) for (const type of TYPE_CANDIDATES[category]) assert.ok(text.includes(`"${type}"`), `前端缺 ${type}`);
  for (const name of COLOR_CANDIDATES) assert.ok(text.includes(`"${name}"`), `前端缺 ${name}`);
  const quoted = [...text.matchAll(/"([^"]+)"/g)].map((match) => match[1] as string);
  const known = new Set<string>([...COLOR_CANDIDATES, ...CATEGORIES.flatMap((category) => TYPE_CANDIDATES[category]), ...CATEGORIES, "上装", "下装", "连衣裙", "外套", "鞋"]);
  for (const value of quoted) assert.ok(known.has(value), `后端没有 ${value}`);
});

// ---------- 接口 ----------
const origin = "http://localhost:5173";
let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-rating-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-rating-tests-only-0123456789";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = join(directory, "uploads");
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

async function call(path: string, init: { method?: string; json?: unknown; origin?: boolean } = {}) {
  const headers: Record<string, string> = {};
  if (init.method && init.method !== "GET" && init.origin !== false) headers.Origin = origin;
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, { method: init.method ?? "GET", headers, body: init.json !== undefined ? JSON.stringify(init.json) : undefined });
  const text = await response.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = undefined; }
  return { status: response.status, body, text };
}

test("试搭接口：不登录就能评分，带场合和气温时五项都计分，并给出改的建议", async () => {
  const result = await call("/api/v1/studio/rate", { method: "POST", json: { sceneCode: "interview_finance", temperature: 18, pieces: [
    { category: "top", subCategory: "T恤", colorName: "红色" }, { category: "bottom", subCategory: "短裤", colorName: "绿色" }, { category: "shoes", subCategory: "运动鞋", colorName: "黄色" },
  ] } });
  assert.equal(result.status, 200, result.text);
  const data = result.body.data;
  assert.equal(typeof data.score, "number");
  assert.equal(data.dimensions.length, 5);
  assert.ok(data.dimensions.every((dimension: { applicable: boolean }) => dimension.applicable));
  assert.equal(data.scene.code, "interview_finance");
  assert.ok(Array.isArray(data.improvements) && data.improvements.length > 0);
  // 好话版：同一份评分的另一种说法，分数不变
  const friendly = data.friendly as { grade: string; headline: string; highlights: string[]; upgrades: Array<{ predicted: number; text: string }>; missing: string[] };
  assert.ok(friendly && typeof friendly.grade === "string" && friendly.highlights.length >= 1 && typeof friendly.headline === "string");
  assert.equal(friendly.upgrades.length, (data.improvements as unknown[]).length);
  for (const upgrade of friendly.upgrades) assert.ok(upgrade.predicted > (data.score as number) || (data.score as number) >= 100);
  assert.ok(Array.isArray(friendly.missing));
  assert.ok(data.issues.some((line: string) => line.includes("运动鞋")));
});

test("试搭接口：参数不对的都拒绝——没来源 403、场景不存在 404、重复类别 400、超过 5 件 400、多余字段 400", async () => {
  const one = [{ category: "top", colorName: "白色" }];
  assert.equal((await call("/api/v1/studio/rate", { method: "POST", json: { pieces: one }, origin: false })).status, 403);
  assert.equal((await call("/api/v1/studio/rate", { method: "POST", json: { sceneCode: "nope", pieces: one } })).status, 404);
  assert.equal((await call("/api/v1/studio/rate", { method: "POST", json: { pieces: [...one, { category: "top", colorName: "黑色" }] } })).status, 400);
  assert.equal((await call("/api/v1/studio/rate", { method: "POST", json: { pieces: [] } })).status, 400);
  assert.equal((await call("/api/v1/studio/rate", { method: "POST", json: { pieces: [...one, ...CATEGORIES.slice(1).map((category) => ({ category })), { category: "top" }] } })).status, 400);
  assert.equal((await call("/api/v1/studio/rate", { method: "POST", json: { pieces: one, extra: 1 } })).status, 400);
  assert.equal((await call("/api/v1/studio/rate", { method: "POST", json: { pieces: [{ category: "hat" }] } })).status, 400);
  assert.equal((await call("/api/v1/studio/rate", { method: "POST", json: { temperature: 99, pieces: one } })).status, 400);
});

test("试搭接口：推荐几套——不选也行，返回按分数排序的几套；同样的条件再问一次结果一样；参数不对 400", async () => {
  const body = { sceneCode: "daily_commute", temperature: 12, gender: "female", pieces: [] };
  const first = await call("/api/v1/studio/suggest", { method: "POST", json: body });
  assert.equal(first.status, 200, first.text);
  const list = first.body.data.suggestions as Array<{ rating: { score: number }; pieces: unknown[] }>;
  assert.ok(list.length >= 2);
  assert.ok(list.every((entry, index) => index === 0 || entry.rating.score <= (list[index - 1] as (typeof list)[number]).rating.score));
  const again = await call("/api/v1/studio/suggest", { method: "POST", json: body });
  assert.deepEqual(again.body.data, first.body.data);
  // count：要几套。给 5 套时不少于默认的 3 套，且不超过 5；0 和 7 都不合法
  const more = await call("/api/v1/studio/suggest", { method: "POST", json: { ...body, count: 5 } });
  assert.equal(more.status, 200, more.text);
  const moreList = more.body.data.suggestions as unknown[];
  assert.ok(moreList.length >= list.length && moreList.length <= 5);
  assert.equal((await call("/api/v1/studio/suggest", { method: "POST", json: { ...body, count: 0 } })).status, 400);
  assert.equal((await call("/api/v1/studio/suggest", { method: "POST", json: { ...body, count: 7 } })).status, 400);
  assert.equal((await call("/api/v1/studio/suggest", { method: "POST", json: body, origin: false })).status, 403);
  assert.equal((await call("/api/v1/studio/suggest", { method: "POST", json: { ...body, sceneCode: "nope" } })).status, 404);
  assert.equal((await call("/api/v1/studio/suggest", { method: "POST", json: { pieces: [{ category: "top" }, { category: "top" }] } })).status, 400);
  assert.equal((await call("/api/v1/studio/suggest", { method: "POST", json: { pieces: [{ category: "top" }, { category: "bottom" }, { category: "dress" }, { category: "shoes" }, { category: "outerwear" }] } })).status, 400);
});

test("试搭接口：补全返回补上的几件并标明哪些是新加的；配色接口认得出颜色，认不出返回 400", async () => {
  const done = await call("/api/v1/studio/complete", { method: "POST", json: { sceneCode: "daily_commute", temperature: 10, gender: "male", pieces: [{ category: "top", subCategory: "衬衫", colorName: "白色" }] } });
  assert.equal(done.status, 200, done.text);
  const pieces = done.body.data.pieces as Array<{ category: string; added: boolean }>;
  assert.equal(pieces.find((entry) => entry.category === "top")?.added, false);
  assert.ok(pieces.filter((entry) => entry.added).length >= 3);
  assert.ok(done.body.data.rating.score >= 85);
  const colors = await call("/api/v1/studio/colors?color=" + encodeURIComponent("藏青"));
  assert.equal(colors.status, 200, colors.text);
  assert.ok(colors.body.data.groups.length >= 2);
  assert.equal((await call("/api/v1/studio/colors?color=" + encodeURIComponent("格子"))).status, 400);
  assert.equal((await call("/api/v1/studio/colors")).status, 400);
});
