import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { addDays, buildPacking, comfortOffset, dateInShanghai, healthReport, precheck, seasonPlan, type InsightItem } from "../src/services/insights.js";
import { buildCombos, colorFamily, combosFor, compatible } from "../src/services/style.js";

// ---------- 纯逻辑 ----------
let nextId = 1;
function item(category: string, colorName: string | null, extra: Partial<InsightItem> = {}): InsightItem {
  return { id: nextId++, category, subCategory: null, colorName, colorHex: null, seasons: [], createdAt: 0, laundry: false, stored: false, thumbUrl: null, imageUrl: null, ...extra };
}

test("配色：中性色和未知色都搭，同色系搭，不同色系和花色不搭", () => {
  assert.equal(colorFamily({ colorName: "黑色", colorHex: null }), "neutral");
  assert.equal(colorFamily({ colorName: "藏青", colorHex: null }), "neutral");
  assert.equal(colorFamily({ colorName: "酒红", colorHex: null }), "red");
  assert.equal(colorFamily({ colorName: "黑白格", colorHex: null }), "pattern");
  assert.equal(colorFamily({ colorName: null, colorHex: "#d22d2d" }), "red");
  assert.equal(colorFamily({ colorName: null, colorHex: "#808080" }), "neutral");
  assert.equal(colorFamily({ colorName: null, colorHex: null }), "unknown");
  assert.equal(compatible("red", "neutral"), true);
  assert.equal(compatible("red", "green"), false);
  assert.equal(compatible("red", "red"), true);
  assert.equal(compatible("pattern", "red"), false);
  assert.equal(compatible("pattern", "neutral"), true);
  assert.equal(compatible("unknown", "red"), true);
});

test("组合枚举：只列出颜色互相搭得上的，并能数出每件衣物的组合数", () => {
  const whiteTop = item("top", "白色");
  const redTop = item("top", "红色");
  const blackPants = item("bottom", "黑色");
  const greenPants = item("bottom", "绿色");
  const shoes = item("shoes", "黑色");
  const coat = item("outerwear", "米色");
  const redCoat = item("outerwear", "红色");
  const result = buildCombos([whiteTop, redTop, blackPants, greenPants, shoes, coat, redCoat]);
  // 白上衣×黑裤、白上衣×绿裤、红上衣×黑裤；红上衣×绿裤不行
  assert.equal(result.combos.length, 3);
  assert.equal(result.counts.get(redTop.id), 1);
  assert.equal(result.counts.get(whiteTop.id), 2);
  assert.equal(result.counts.get(shoes.id), 3);
  assert.equal(result.counts.get(coat.id), 3, "米色外套和每套都搭");
  // 红外套和中性色、红色搭得上，和绿色搭不上：白上衣+黑裤、红上衣+黑裤两套可以，白上衣+绿裤不行
  assert.equal(result.counts.get(redCoat.id), 2);
  assert.equal(combosFor(result, greenPants).length, 1);
  assert.equal(combosFor(result, coat).length, 3);
});

test("组合枚举：没有鞋时不要求鞋，连衣裙单独成套", () => {
  const dress = item("dress", "蓝色");
  const top = item("top", "白色");
  const bottom = item("bottom", "黑色");
  const result = buildCombos([dress, top, bottom]);
  assert.deepEqual(result.combos.map((combo) => combo.length).sort(), [1, 2]);
});

test("体感校准：不足 3 条不生效，偏冷给负偏移，偏热给正偏移，有上限", () => {
  assert.deepEqual(comfortOffset([{ feel: -1, temperature: 10 }, { feel: -1, temperature: 12 }]), { offset: 0, samples: 2 });
  assert.equal(comfortOffset(Array.from({ length: 4 }, () => ({ feel: -1, temperature: 10 }))).offset, -4);
  assert.equal(comfortOffset(Array.from({ length: 4 }, () => ({ feel: 1, temperature: 25 }))).offset, 4);
  assert.equal(comfortOffset([{ feel: -1, temperature: 10 }, { feel: 1, temperature: 20 }, { feel: 0, temperature: 15 }]).offset, 0);
  assert.equal(comfortOffset([{ feel: null, temperature: 10 }, { feel: -1, temperature: null }, { feel: -1, temperature: 10 }]).samples, 1, "缺温度或缺反馈的不计入");
});

test("换季：既不在当季也不在下个季节的收起，收纳中且正当季或即将入季的取出", () => {
  const winterCoat = item("outerwear", "黑色", { seasons: ["winter"] });
  const summerShirt = item("top", "白色", { seasons: ["summer"], stored: true });
  const allYear = item("top", "白色", { seasons: ["spring", "summer", "autumn", "winter"] });
  const unknown = item("top", "白色", { seasons: [] });
  // 5 月：当季是春，下个月入夏，所以夏装该拿出来、冬装该收起
  const may = seasonPlan([winterCoat, summerShirt, allYear, unknown], "2026-05-20");
  assert.equal(may.current, "spring");
  assert.equal(may.upcoming, "summer");
  assert.deepEqual(may.store.map((row) => row.id), [winterCoat.id], "四季通用和没填季节的不处理");
  assert.deepEqual(may.bringOut.map((row) => row.id), [summerShirt.id]);
  // 8 月：当季是夏，夏装仍然该拿出来
  const august = seasonPlan([summerShirt, winterCoat], "2026-08-10");
  assert.equal(august.current, "summer");
  assert.equal(august.upcoming, "autumn");
  assert.deepEqual(august.bringOut.map((row) => row.id), [summerShirt.id]);
  assert.deepEqual(august.store.map((row) => row.id), [winterCoat.id]);
  // 12 月到 1 月跨年：12 月的下个季节还是冬，2 月的下个季节是春
  assert.equal(seasonPlan([], "2026-12-05").upcoming, "winter");
  assert.equal(seasonPlan([], "2027-02-05").upcoming, "spring");
});

test("体检：数量太少给缺口，同款太多和颜色单一给建议", () => {
  const empty = healthReport([], new Map(), new Map());
  assert.equal(empty.total, 0);
  assert.equal(empty.score, 0);
  const blackTees = Array.from({ length: 6 }, () => item("top", "黑色", { subCategory: "T恤" }));
  const report = healthReport(blackTees, new Map(), new Map(), 100 * 86_400_000);
  assert.ok(report.gaps.some((text) => text.includes("下装")));
  assert.ok(report.gaps.some((text) => text.includes("鞋")));
  assert.equal(report.sameKind[0]?.count, 6);
  assert.equal(report.dominantColor?.share, 100);
  assert.ok(report.suggestions.some((text) => text.includes("黑色")));
  assert.equal(report.idleCount, 6, "三十天内没被搭配或穿过算闲置");
  assert.ok(report.score < 70);
  const used = healthReport(blackTees, new Map(blackTees.map((row) => [row.id, 1])), new Map(), 100 * 86_400_000);
  assert.equal(used.idleCount, 0);
});

test("买前参考：已有三件以上类似的建议不买，新单品能搭出很多套建议买", () => {
  const whites = Array.from({ length: 3 }, () => item("top", "白色", { subCategory: "衬衫" }));
  const base = [
    ...whites, item("bottom", "黑色"), item("bottom", "蓝色", { subCategory: "牛仔裤" }), item("bottom", "灰色"), item("bottom", "卡其"),
    item("shoes", "黑色"), item("shoes", "白色", { subCategory: "小白鞋" }), item("shoes", "棕色"),
  ];
  const skip = precheck(base, { category: "top", subCategory: "衬衫", colorName: "白色" }, new Map(), new Map());
  assert.equal(skip.verdict, "skip");
  assert.equal(skip.similarCount, 3);
  const buy = precheck(base, { category: "top", subCategory: "针织衫", colorName: "卡其" }, new Map(), new Map());
  assert.equal(buy.verdict, "buy");
  assert.equal(buy.newCombos, 12, "4 条下装 × 3 双鞋");
  const bag = precheck(base, { category: "bag", colorName: "黑色" }, new Map(), new Map());
  assert.equal(bag.newCombos, null);
  const tiny = precheck([item("top", "白色")], { category: "top", colorName: "黑色" }, new Map(), new Map());
  assert.equal(tiny.verdict, "think");
});

test("打包：按天数估算件数，避开待洗和不合季节的，件数不够会提示缺几件", () => {
  const closet = [
    item("top", "白色", { seasons: ["summer"] }), item("top", "灰色", { seasons: ["summer"] }), item("top", "黑色", { seasons: ["summer"] }),
    item("top", "米色", { seasons: ["summer"], laundry: true }), item("top", "黑色", { seasons: ["winter"] }),
    item("bottom", "黑色", { seasons: ["summer"] }), item("bottom", "卡其", { seasons: ["summer"] }), item("shoes", "白色"), item("shoes", "黑色"),
  ];
  const result = buildPacking(closet, { days: 3, tempMin: 24, tempMax: 31, rain: true, purpose: "trip" });
  const group = (category: string) => result.groups.find((row) => row.category === category)!;
  assert.equal(group("top").need, 3);
  assert.equal(group("top").items.length, 3, "待洗和冬季的不选");
  assert.equal(group("bottom").need, 2);
  assert.equal(group("shoes").need, 2);
  assert.equal(result.groups.some((row) => row.category === "outerwear"), false, "24 度以上不需要外套");
  assert.ok(result.notes.some((text) => text.includes("伞")));
  assert.ok(result.outfits >= 6);
  const cold = buildPacking(closet, { days: 8, tempMin: 2, tempMax: 12, rain: false, purpose: "business" });
  assert.equal(cold.groups.find((row) => row.category === "outerwear")?.missing, 2, "冷天需要 2 件外套但衣橱里没有");
  assert.ok(cold.notes.some((text) => text.includes("温差")));
});

// ---------- 接口 ----------
const origin = "http://localhost:5173";
let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-insights-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-insights-0123456789abcdefgh";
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
  return { status: response.status, body, text, cookies: response.headers.getSetCookie() };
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

test("穿着记录：记录会累加穿着次数，冷热反馈攒够 3 条后产生体感偏移，删除会回退次数", async () => {
  const cookie = await guest();
  const shirt = await makeItem(cookie, { category: "top", subCategory: "衬衫", colorName: "白色" });
  const pants = await makeItem(cookie, { category: "bottom", subCategory: "西裤", colorName: "黑色" });
  assert.equal((await call("/api/v1/wear", { method: "POST", cookie, json: { itemIds: [shirt.id, 99999] } })).status, 404);
  assert.equal((await call("/api/v1/wear", { method: "POST", cookie, json: { itemIds: [shirt.id], date: "2026-02-31" } })).status, 400, "不存在的日期不能记录");
  assert.equal((await call("/api/v1/wear", { method: "POST", cookie, json: { itemIds: [shirt.id], date: "2999-01-01" } })).status, 400, "不能记录未来");
  const logs: number[] = [];
  const today = dateInShanghai();
  for (let index = 0; index < 3; index++) {
    // 三天各穿一次；同一天同一套重复提交另有测试
    const created = await call("/api/v1/wear", { method: "POST", cookie, json: { itemIds: [shirt.id, pants.id], temperature: 12, date: addDays(today, -index) } });
    assert.equal(created.status, 201, created.text);
    logs.push(created.body.data.id);
  }
  const repeated = await call("/api/v1/wear", { method: "POST", cookie, json: { itemIds: [pants.id, shirt.id], date: today } });
  assert.equal(repeated.status, 200, "同一天同一套（顺序不同也算）不重复记录");
  assert.equal(repeated.body.data.id, logs[0]);
  assert.equal(repeated.body.data.duplicate, true);
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt.id}`, { cookie })).body.data.wearCount, 3);
  const pending = await call("/api/v1/wear/pending", { cookie });
  assert.equal(pending.status, 200);
  assert.ok(pending.body.data, "有带温度但没反馈的记录");
  assert.equal((await call("/api/v1/wear/comfort", { cookie })).body.data.offset, 0);
  for (const id of logs) assert.equal((await call(`/api/v1/wear/${id}`, { method: "PATCH", cookie, json: { feel: -1 } })).status, 200);
  const comfort = (await call("/api/v1/wear/comfort", { cookie })).body.data;
  assert.equal(comfort.offset, -4);
  assert.equal(comfort.samples, 3);
  assert.equal((await call("/api/v1/wear/pending", { cookie })).body.data, null, "都给过反馈就不再追问");
  assert.equal((await call(`/api/v1/wear/${logs[0]}`, { method: "DELETE", cookie })).status, 200);
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt.id}`, { cookie })).body.data.wearCount, 2);
  assert.equal((await call(`/api/v1/wear/${logs[1]}`, { method: "PATCH", cookie: await guest(), json: { feel: 1 } })).status, 404, "不能改别人的记录");
});

test("待洗与收纳：批量标记后可按状态筛选，只影响本人且在用的衣物", async () => {
  const cookie = await guest();
  const other = await guest();
  const a = await makeItem(cookie, { category: "top", subCategory: "T恤" });
  const b = await makeItem(cookie, { category: "top", subCategory: "卫衣" });
  const foreign = await makeItem(other, { category: "top", subCategory: "别人的" });
  const marked = await call("/api/v1/wardrobe/items/state", { method: "POST", cookie, json: { ids: [a.id, foreign.id], laundry: true } });
  assert.equal(marked.status, 200, marked.text);
  assert.deepEqual(marked.body.data.updated, [a.id], "别人的衣物不受影响");
  assert.equal((await call("/api/v1/wardrobe/items?state=laundry", { cookie })).body.data.total, 1);
  assert.equal((await call("/api/v1/wardrobe/items?state=stored", { cookie })).body.data.total, 0);
  assert.equal((await call("/api/v1/wardrobe/items/state", { method: "POST", cookie, json: { ids: [a.id] } })).status, 400, "至少要给出一个状态");
  await call("/api/v1/wardrobe/items/state", { method: "POST", cookie, json: { ids: [a.id], laundry: false } });
  assert.equal((await call("/api/v1/wardrobe/items?state=laundry", { cookie })).body.data.total, 0);
  assert.equal((await call(`/api/v1/wardrobe/items/${b.id}`, { cookie })).body.data.laundry, false);
});

test("日程：增删查，日期范围过滤，未知场合 404，别人的删不掉", async () => {
  const cookie = await guest();
  assert.equal((await call("/api/v1/plans", { method: "POST", cookie, json: { date: "2999-01-02", title: "面试", sceneCode: "no_such_scene" } })).status, 404);
  const created = await call("/api/v1/plans", { method: "POST", cookie, json: { date: "2999-01-02", title: "客户会议" } });
  assert.equal(created.status, 201, created.text);
  assert.equal((await call("/api/v1/plans?from=2999-01-01&to=2999-01-31", { cookie })).body.data.length, 1);
  assert.equal((await call("/api/v1/plans?from=2999-02-01&to=2999-02-28", { cookie })).body.data.length, 0);
  assert.equal((await call(`/api/v1/plans/${created.body.data.id}`, { method: "DELETE", cookie: await guest() })).status, 404);
  assert.equal((await call(`/api/v1/plans/${created.body.data.id}`, { method: "DELETE", cookie })).status, 200);
  assert.equal((await call("/api/v1/plans", { method: "POST", cookie, json: { date: "2999-13-40", title: "坏日期" } })).status, 400);
});

test("体检 / 一衣多搭 / 换季 / 买前参考 / 打包：接口可用且结构正确", async () => {
  const cookie = await guest();
  const white = await makeItem(cookie, { category: "top", subCategory: "衬衫", colorName: "白色", seasons: ["spring", "summer"] });
  await makeItem(cookie, { category: "top", subCategory: "T恤", colorName: "红色" });
  await makeItem(cookie, { category: "bottom", subCategory: "牛仔裤", colorName: "蓝色" });
  await makeItem(cookie, { category: "bottom", subCategory: "短裤", colorName: "绿色" });
  await makeItem(cookie, { category: "shoes", subCategory: "小白鞋", colorName: "白色" });
  assert.equal((await call("/api/v1/insights/health", { cookie })).body.data.total, 5);
  assert.equal(typeof (await call("/api/v1/insights/health", { cookie })).body.data.score, "number");
  const combos = (await call(`/api/v1/insights/items/${white.id}/combos`, { cookie })).body.data;
  assert.equal(combos.supported, true);
  assert.equal(combos.total, 2, "白衬衫配牛仔裤或短裤，再加小白鞋");
  assert.ok(combos.samples.length >= 1 && combos.samples[0].items.length === 3);
  assert.equal((await call(`/api/v1/insights/items/99999/combos`, { cookie })).status, 404);
  const versatility = (await call("/api/v1/insights/versatility", { cookie })).body.data;
  assert.equal(versatility.considered, 5);
  assert.ok(Array.isArray(versatility.universal) && Array.isArray(versatility.islands));
  const season = (await call("/api/v1/insights/season", { cookie })).body.data;
  assert.ok(Array.isArray(season.store) && Array.isArray(season.bringOut) && typeof season.currentLabel === "string");
  const check = await call("/api/v1/insights/check", { method: "POST", cookie, json: { category: "top", subCategory: "衬衫", colorName: "白色" } });
  assert.equal(check.status, 200, check.text);
  assert.equal(check.body.data.similarCount, 1);
  assert.ok(["buy", "think", "skip"].includes(check.body.data.verdict));
  assert.equal((await call("/api/v1/insights/check", { method: "POST", cookie, json: { category: "unknown" } })).status, 400);
  const packing = await call("/api/v1/insights/packing", { method: "POST", cookie, json: { days: 3, tempMin: 22, tempMax: 30 } });
  assert.equal(packing.status, 200, packing.text);
  assert.ok(packing.body.data.groups.length >= 3);
  assert.equal((await call("/api/v1/insights/packing", { method: "POST", cookie, json: { days: 3, tempMin: 30, tempMax: 22 } })).status, 400);
  assert.equal((await call("/api/v1/insights/health")).status, 401);
});

test("共享衣橱：邀请码加入后只读查看，能发搭配建议，对方收下后生成搭配，移除后不可再看", async () => {
  const owner = await guest();
  const viewer = await guest();
  const stranger = await guest();
  const shirt = await makeItem(owner, { category: "top", subCategory: "衬衫", colorName: "白色" });
  const pants = await makeItem(owner, { category: "bottom", subCategory: "西裤", colorName: "黑色" });
  const archived = await makeItem(owner, { category: "top", subCategory: "旧T恤" });
  await call(`/api/v1/wardrobe/items/${archived.id}`, { method: "DELETE", cookie: owner });

  const invite = await call("/api/v1/share/invite", { method: "POST", cookie: owner });
  assert.equal(invite.status, 201, invite.text);
  const code: string = invite.body.data.code;
  assert.match(code, /^[A-Z2-9]{6}$/);
  assert.equal((await call("/api/v1/share/join", { method: "POST", cookie: owner, json: { code } })).status, 400, "不能加入自己的衣橱");
  assert.equal((await call("/api/v1/share/join", { method: "POST", cookie: viewer, json: { code: "ZZZZZZ" } })).status, 404);
  const joined = await call("/api/v1/share/join", { method: "POST", cookie: viewer, json: { code: code.toLowerCase() } });
  assert.equal(joined.status, 201, joined.text);
  const shareId: number = joined.body.data.id;
  assert.equal((await call("/api/v1/share/join", { method: "POST", cookie: stranger, json: { code } })).status, 404, "邀请码只能用一次");

  const list = await call(`/api/v1/share/${shareId}/items`, { cookie: viewer });
  assert.equal(list.status, 200, list.text);
  assert.deepEqual(list.body.data.items.map((row: { id: number }) => row.id).sort(), [shirt.id, pants.id].sort(), "只看在用的衣物");
  assert.equal((await call(`/api/v1/share/${shareId}/items`, { cookie: stranger })).status, 404, "陌生人看不了");
  assert.equal((await call(`/api/v1/share/${shareId}/items`, { cookie: owner })).status, 404, "owner 走自己的衣橱接口");

  assert.equal((await call(`/api/v1/share/${shareId}/suggestions`, { method: "POST", cookie: viewer, json: { itemIds: [shirt.id, 99999] } })).status, 404);
  const suggestion = await call(`/api/v1/share/${shareId}/suggestions`, { method: "POST", cookie: viewer, json: { itemIds: [shirt.id, pants.id], message: "周五这样穿" } });
  assert.equal(suggestion.status, 201, suggestion.text);
  const overview = (await call("/api/v1/share", { cookie: owner })).body.data;
  assert.equal(overview.unreadSuggestions, 1);
  assert.equal(overview.viewers.length, 1);
  assert.equal(overview.viewers[0].name, "游客", "游客账号对别人显示为「游客」，不是系统生成的 Anonymous");
  const inbox = (await call("/api/v1/share/suggestions?box=inbox", { cookie: owner })).body.data;
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].items.length, 2);
  assert.equal((await call(`/api/v1/share/suggestions/${inbox[0].id}/accept`, { method: "POST", cookie: viewer })).status, 404, "只有收件人能收下");
  const accepted = await call(`/api/v1/share/suggestions/${inbox[0].id}/accept`, { method: "POST", cookie: owner });
  assert.equal(accepted.status, 201, accepted.text);
  const outfit = await call(`/api/v1/outfits/${accepted.body.data.outfitId}`, { cookie: owner });
  assert.deepEqual(outfit.body.data.itemIds, [shirt.id, pants.id]);
  assert.equal((await call(`/api/v1/share/suggestions/${inbox[0].id}/accept`, { method: "POST", cookie: owner })).status, 409, "不能重复收下");

  assert.equal((await call(`/api/v1/share/${shareId}`, { method: "DELETE", cookie: owner })).status, 200);
  assert.equal((await call(`/api/v1/share/${shareId}/items`, { cookie: viewer })).status, 404, "移除后不能再看");
});

test("游客升级为正式账号：穿着记录、日程、邀请码一起迁移，不会被级联删除", async () => {
  const cookie = await guest();
  const shirt = await makeItem(cookie, { category: "top", subCategory: "衬衫" });
  assert.equal((await call("/api/v1/wear", { method: "POST", cookie, json: { itemIds: [shirt.id] } })).status, 201);
  assert.equal((await call("/api/v1/plans", { method: "POST", cookie, json: { date: "2999-05-05", title: "面试" } })).status, 201);
  const invite = await call("/api/v1/share/invite", { method: "POST", cookie });
  assert.equal(invite.status, 201, invite.text);
  const signUp = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
    method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ name: "升级", email: "upgrade@example.test", password: "test-password-1234" }),
  });
  assert.equal(signUp.status, 200, await signUp.text());
  const upgraded = signUp.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  assert.equal((await call("/api/v1/wear", { cookie: upgraded })).body.data.length, 1, "穿着记录跟着走");
  assert.equal((await call("/api/v1/plans?from=2999-01-01&to=2999-12-31", { cookie: upgraded })).body.data.length, 1, "日程跟着走");
  assert.equal((await call("/api/v1/share", { cookie: upgraded })).body.data.pending?.code, invite.body.data.code, "邀请码跟着走");
});

test("定期清理：过期没人用的邀请码和一个月前的日程被清掉，其余保留", async () => {
  const cookie = await guest();
  const me = (await call("/api/v1/auth/me", { cookie })).body.data.id as string;
  const { purgeExpired } = await import("../src/lib/housekeeping.js");
  const { db, schema } = database;
  db.insert(schema.wardrobeShare).values([{ ownerId: me, code: "OLDOLD", expiresAt: Date.now() - 1000 }, { ownerId: me, code: "NEWNEW", expiresAt: Date.now() + 86_400_000 }]).run();
  db.insert(schema.plan).values([{ userId: me, planDate: "2000-01-01", title: "很久以前" }, { userId: me, planDate: "2999-01-01", title: "以后" }]).run();
  assert.deepEqual(purgeExpired(), { invites: 1, plans: 1 });
  assert.deepEqual(db.select().from(schema.wardrobeShare).all().filter((row) => row.ownerId === me).map((row) => row.code), ["NEWNEW"]);
  assert.deepEqual(db.select().from(schema.plan).all().filter((row) => row.userId === me).map((row) => row.title), ["以后"]);
});

test("共享衣橱的图片：查看者只能看缩略图，只能看对方在用且没设为“不共享”的衣物，陌生人读不了，移除共享后立刻失效", async () => {
  const owner = await guest();
  const viewer = await guest();
  const stranger = await guest();
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#cccccc" } }).png().toBuffer();
  const upload = await fetch(`${baseUrl}/api/v1/assets`, { method: "POST", headers: { Origin: origin, Cookie: owner, "Content-Type": "image/png" }, body: png });
  const uploaded = await upload.json() as { data: { url: string } };
  assert.equal(upload.status, 201);
  const url = uploaded.data.url;
  const status = async (cookie: string, query = "", method = "GET") => {
    const response = await fetch(`${baseUrl}${url}${query}`, { method, headers: { Origin: origin, Cookie: cookie } });
    await response.arrayBuffer();
    return response.status;
  };
  assert.equal(await status(owner), 200);
  assert.equal(await status(viewer, "?size=thumb"), 404, "还没加入共享");
  const code = (await call("/api/v1/share/invite", { method: "POST", cookie: owner })).body.data.code as string;
  const joined = await call("/api/v1/share/join", { method: "POST", cookie: viewer, json: { code } });
  assert.equal(joined.status, 201, joined.text);
  assert.equal(await status(viewer, "?size=thumb"), 404, "这张照片没有挂在任何衣物上，查看者看不到");
  const item = await call("/api/v1/wardrobe/items", { method: "POST", cookie: owner, json: { category: "top", subCategory: "衬衫", imageUrl: url } });
  assert.equal(item.status, 201, item.text);
  assert.equal(await status(viewer, "?size=thumb"), 200, "挂在对方在用的衣物上，查看者可以看缩略图");
  assert.equal(await status(viewer), 404, "查看者拿不到原图");
  assert.equal(await status(viewer, "?size=original"), 404, "明说要原图也不行");
  assert.equal(await status(owner), 200, "本人当然能看原图");
  assert.equal(await status(stranger, "?size=thumb"), 404, "陌生人不行");
  assert.equal(await status(viewer, "?size=thumb", "DELETE"), 404, "查看者不能删对方的图片");
  assert.equal(await status(owner), 200, "图片没被误删");
  const hide = await call(`/api/v1/wardrobe/items/${item.body.data.id}`, { method: "PATCH", cookie: owner, json: { shareHidden: true } });
  assert.equal(hide.status, 200, hide.text);
  assert.equal(await status(viewer, "?size=thumb"), 404, "设为不共享后，这张照片查看者也读不到");
  assert.equal((await call(`/api/v1/share/${joined.body.data.id}`, { method: "DELETE", cookie: owner })).status, 200);
  assert.equal(await status(viewer, "?size=thumb"), 404, "移除共享后立刻看不到");
});

test("接口响应不允许缓存，图片除外；追踪 ID 只接受常见格式", async () => {
  const cookie = await guest();
  const health = await fetch(`${baseUrl}/api/v1/health`);
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.equal((await fetch(`${baseUrl}/api/v1/health`, { headers: { "X-Trace-Id": "abc-123_ok" } })).headers.get("x-trace-id"), "abc-123_ok");
  const replaced = (await fetch(`${baseUrl}/api/v1/health`, { headers: { "X-Trace-Id": "has spaces and symbols!" } })).headers.get("x-trace-id") ?? "";
  assert.match(replaced, /^tr_[0-9a-f]{16}$/);
  assert.equal((await call("/api/v1/wardrobe/items", { cookie })).status, 200);
});

test("推荐：怕冷的人拿到按校准后温度生成的建议，并带说明", async () => {
  const cookie = await guest();
  const top = await makeItem(cookie, { category: "top", subCategory: "T恤", colorName: "白色" });
  const pants = await makeItem(cookie, { category: "bottom", subCategory: "长裤", colorName: "黑色" });
  await makeItem(cookie, { category: "shoes", subCategory: "运动鞋", colorName: "白色" });
  await makeItem(cookie, { category: "outerwear", subCategory: "风衣", colorName: "米色" });
  const ask = async () => (await call("/api/v1/recommendations", { method: "POST", cookie, json: { sceneCode: "daily_commute", temperature: 24 } })).body.data;
  const before = await ask();
  assert.equal(before.comfortOffset, 0);
  assert.equal(before.recommendations[0].items.some((slot: { category: string }) => slot.category === "outerwear"), false, "24 度本来不需要外套");
  for (let index = 0; index < 3; index++) {
    const log = await call("/api/v1/wear", { method: "POST", cookie, json: { itemIds: [top.id, pants.id], temperature: 24, date: addDays(dateInShanghai(), -index) } });
    assert.equal((await call(`/api/v1/wear/${log.body.data.id}`, { method: "PATCH", cookie, json: { feel: -1 } })).status, 200);
  }
  const after = await ask();
  assert.equal(after.comfortOffset, -4);
  assert.equal(after.temperature, 24, "返回的仍是用户填的温度");
  assert.equal(after.recommendations[0].items.some((slot: { category: string }) => slot.category === "outerwear"), true, "校准成 20 度后需要外套");
  assert.ok(after.recommendations[0].reasons.some((text: string) => text.includes("按你的冷热感觉")));
});
