import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { addDaysTo, computeStreak, daysBetween, daysInMonth, firstWeekday, monthStats, rankByFreshness } from "../src/services/calendar.js";
import { clip, composeReminder, isDue, REMIND_TIME, timeInShanghai } from "../src/services/reminder.js";
import { searchTerms } from "../src/services/wardrobe.js";
import { code2Session, createSubscribeSender, createTokenProvider, WechatError } from "../src/services/wechat.js";

// ---------- 纯逻辑 ----------
test("日期工具：天数差、月份天数、每月 1 号是星期几", () => {
  assert.equal(daysBetween("2026-11-20", "2026-11-25"), 5);
  assert.equal(addDaysTo("2026-12-31", 1), "2027-01-01");
  assert.equal(daysInMonth("2026-02"), 28);
  assert.equal(daysInMonth("2024-02"), 29);
  assert.equal(firstWeekday("2020-02"), 6, "2020-02-01 是周六");
  assert.equal(firstWeekday("2026-11"), 0, "2026-11-01 是周日");
});

test("连续记录：今天没记不算断，从昨天往前数；隔一天就断", () => {
  const dates = new Set(["2026-11-22", "2026-11-23", "2026-11-24"]);
  assert.equal(computeStreak(dates, "2026-11-24"), 3);
  assert.equal(computeStreak(dates, "2026-11-25"), 3, "今天还没记，昨天往前连续 3 天");
  assert.equal(computeStreak(dates, "2026-11-26"), 0, "昨天也没记，就断了");
  assert.equal(computeStreak(new Set(["2026-11-24", "2026-11-22"]), "2026-11-24"), 1);
  assert.equal(computeStreak(new Set(), "2026-11-24"), 0);
  assert.equal(computeStreak(new Set(["2026-10-31", "2026-11-01"]), "2026-11-01"), 2, "可以跨月");
});

test("月统计：记录天数、已过天数、穿得最多的单品和搭配（只穿一次不算最多）", () => {
  const logs = [
    { wearDate: "2026-11-02", itemIds: [1, 2, 3], outfitId: 7 },
    { wearDate: "2026-11-02", itemIds: [4], outfitId: null },
    { wearDate: "2026-11-05", itemIds: [1, 2], outfitId: 7 },
    { wearDate: "2026-11-09", itemIds: [1, 5, 5], outfitId: 8 },
  ];
  const stats = monthStats("2026-11", logs, "2026-11-25");
  assert.equal(stats.daysLogged, 3, "同一天两条算一天");
  assert.equal(stats.daysInMonth, 30);
  assert.equal(stats.elapsedDays, 25);
  assert.deepEqual(stats.topItem, { id: 1, count: 3 });
  assert.deepEqual(stats.topOutfit, { id: 7, count: 2 });
  assert.equal(monthStats("2026-10", [], "2026-11-25").elapsedDays, 31, "过去的月份全部算已过");
  assert.equal(monthStats("2026-12", [], "2026-11-25").elapsedDays, 0, "未来的月份一天也没过");
  assert.equal(monthStats("2026-11", [{ wearDate: "2026-11-01", itemIds: [1, 2], outfitId: 3 }], "2026-11-25").topItem, null, "各只穿一次没有「最多」");
});

test("别天天重样：最近穿过的整套排最后，昨天今天刚穿的单品排在没重复的后面，并说明原因", () => {
  const make = (ids: number[]) => ({ itemIds: ids, reasons: ["原因"] });
  const list = [make([1, 2, 3]), make([1, 4, 3]), make([5, 6, 7]), make([8, 2, 9])];
  const recent = [{ date: "2026-11-23", itemIds: [3, 2, 1] }, { date: "2026-11-24", itemIds: [4, 10] }];
  const result = rankByFreshness(list, recent, "2026-11-25", 3);
  assert.deepEqual(result.list.map((entry) => entry.itemIds), [[5, 6, 7], [8, 2, 9], [1, 4, 3]].map((ids) => ids), "没重复的在前；昨天穿过 4 的排在后面");
  assert.ok(result.list[2]?.reasons.some((text) => text.includes("昨天或今天")));
  const all = rankByFreshness([make([1, 2, 3])], recent, "2026-11-25", 3);
  assert.ok(all.list[0]?.reasons.includes("这一套 2 天前穿过"));
  assert.equal(all.repeated, 1);
  assert.equal(rankByFreshness([make([1, 2, 3])], recent, "2026-11-23", 3).list[0]?.reasons.at(-1), "这一套今天已经穿过了");
  assert.equal(rankByFreshness(list, [], "2026-11-25", 2).list.length, 2, "没有记录就保持原顺序，只截取前几个");
  assert.deepEqual(rankByFreshness(list, [], "2026-11-25", 2).list.map((entry) => entry.itemIds[0]), [1, 1]);
});

test("早晨提醒：时间窗口、额度、当天只发一次", () => {
  assert.equal(timeInShanghai(Date.parse("2026-11-25T07:40:00+08:00")), "07:40");
  assert.equal(timeInShanghai(Date.parse("2026-11-24T23:05:00Z")), "07:05", "UTC 的深夜是上海的早晨");
  const row = { enabled: true, remindAt: "07:30", quota: 2, lastSent: null as string | null };
  const at = (time: string) => Date.parse(`2026-11-25T${time}:00+08:00`);
  assert.equal(isDue(row, at("07:29"), "2026-11-25"), false, "没到点");
  assert.equal(isDue(row, at("07:30"), "2026-11-25"), true);
  assert.equal(isDue(row, at("10:30"), "2026-11-25"), true, "晚 3 小时内还能补发");
  assert.equal(isDue(row, at("10:31"), "2026-11-25"), false, "超过 3 小时就不发了");
  assert.equal(isDue({ ...row, quota: 0 }, at("07:40"), "2026-11-25"), false);
  assert.equal(isDue({ ...row, enabled: false }, at("07:40"), "2026-11-25"), false);
  assert.equal(isDue({ ...row, lastSent: "2026-11-25" }, at("07:40"), "2026-11-25"), false);
  assert.equal(isDue({ ...row, lastSent: "2026-11-24" }, at("07:40"), "2026-11-25"), true);
  assert.ok(REMIND_TIME.test("05:00") && REMIND_TIME.test("11:59") && !REMIND_TIME.test("04:59") && !REMIND_TIME.test("12:00") && !REMIND_TIME.test("7:30"));
});

test("早晨提醒内容：按模板字段名填，超长截断", () => {
  const formula = {
    id: "x", title: "t", note: null, filled: 1, total: 3, complete: false, usesAnchor: false,
    slots: [
      { category: "top", label: "衬衫", status: "owned", anchor: false, item: { id: 1, name: "白衬衫", colorName: "白色", thumbUrl: null, imageUrl: null }, colors: [], types: [] },
      { category: "bottom", label: "休闲裤", status: "suggest", anchor: false, item: null, colors: ["黑"], types: [] },
    ],
  } as unknown as Parameters<typeof composeReminder>[0]["formula"];
  const data = composeReminder({ weather: { text: "多云", tempMin: 8.4, tempMax: 15.6 }, formula, fields: { weather: "thing1", advice: "thing2", date: "time3" }, today: "2026-11-25" });
  assert.deepEqual(data, { thing1: { value: "多云 8~16°" }, thing2: { value: "白衬衫 + 休闲裤" }, time3: { value: "2026年11月25日" } });
  assert.deepEqual(Object.keys(composeReminder({ weather: { text: null, tempMin: null, tempMax: null }, formula: null, fields: { advice: "thing9" }, today: "2026-11-25" })), ["thing9"]);
  assert.equal(composeReminder({ weather: { text: null, tempMin: null, tempMax: null }, formula: null, fields: { advice: "a1" }, today: "2026-11-25" }).a1?.value, "打开看看今天穿什么");
  assert.equal(clip("一二三四五六七八九十一二三四五六七八九十一二", 20).length, 20);
  assert.equal(clip("短", 20), "短");
});

test("衣物搜索：颜色和品类连着写也能搜（白衬衫、黑色外套、深蓝色牛仔裤）", () => {
  assert.deepEqual(searchTerms("白衬衫"), ["白", "衬衫"]);
  assert.deepEqual(searchTerms("黑色外套"), ["黑色", "外套"]);
  assert.deepEqual(searchTerms("深蓝色牛仔裤"), ["深蓝", "牛仔裤"]);
  assert.deepEqual(searchTerms("卡其裤 白鞋"), ["卡其", "裤", "白", "鞋"]);
  assert.deepEqual(searchTerms("白色"), ["白色"], "只有颜色不拆");
  assert.deepEqual(searchTerms("深蓝色"), ["深蓝色"]);
  assert.deepEqual(searchTerms("咖啡色针织衫"), ["咖啡色", "针织衫"]);
  assert.deepEqual(searchTerms("Uniqlo 衬衫"), ["uniqlo", "衬衫"]);
});

test("微信接口：登录换 openid；失败带错误码，且错误信息里没有密钥", async () => {
  const reply = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;
  assert.deepEqual(await code2Session({ appid: "a", secret: "s" }, "c", reply({ openid: "o1", session_key: "k" })), { openid: "o1" });
  await assert.rejects(code2Session({ appid: "a", secret: "TOPSECRET" }, "c", reply({ errcode: 40029, errmsg: "invalid code" })), (error: unknown) => {
    assert.ok(error instanceof WechatError);
    assert.equal(error.errcode, 40029);
    assert.ok(!error.message.includes("TOPSECRET"));
    return true;
  });
  await assert.rejects(code2Session({ appid: "a", secret: "s" }, "c", (async () => { throw new Error("socket TOPSECRET"); }) as unknown as typeof fetch), (error: unknown) => error instanceof WechatError && !error.message.includes("TOPSECRET"));
});

test("微信接口：凭证缓存、并发共用一次请求、过期后重新取；发送失败带错误码", async () => {
  let calls = 0;
  let clock = 1_000_000;
  const fetchToken = (async () => { calls++; await new Promise((resolve) => setTimeout(resolve, 5)); return new Response(JSON.stringify({ access_token: `T${calls}`, expires_in: 7200 })); }) as unknown as typeof fetch;
  const getToken = createTokenProvider({ appid: "a", secret: "s" }, fetchToken, () => clock);
  const [one, two] = await Promise.all([getToken(), getToken()]);
  assert.equal(one, two);
  assert.equal(calls, 1, "并发只请求一次");
  clock += 3_600_000;
  assert.equal(await getToken(), "T1", "没过期用缓存");
  clock += 4_000_000;
  assert.equal(await getToken(), "T2", "过期前 5 分钟就会重新取");

  const refuse = (async () => new Response(JSON.stringify({ errcode: 43101, errmsg: "user refuse" }))) as unknown as typeof fetch;
  const send = createSubscribeSender(async () => "T", refuse);
  await assert.rejects(send({ openid: "o", templateId: "t", page: "p", data: {} }), (error: unknown) => error instanceof WechatError && error.errcode === 43101);
  const accept = (async () => new Response(JSON.stringify({ errcode: 0, errmsg: "ok" }))) as unknown as typeof fetch;
  await createSubscribeSender(async () => "T", accept)({ openid: "o", templateId: "t", page: "p", data: {} });
});

// ---------- 接口 ----------
const origin = "http://localhost:5173";
let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-daily-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-daily-tests-only-0123456789";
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

interface Init { method?: string; cookie?: string; bearer?: string; json?: unknown }
async function call(path: string, init: Init = {}) {
  const headers: Record<string, string> = {};
  if (init.method && init.method !== "GET") headers.Origin = origin;
  if (init.cookie) headers.Cookie = init.cookie;
  if (init.bearer) headers.Authorization = `Bearer ${init.bearer}`;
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
const wechat = (deviceId: string, extra: Init = {}) => call("/api/v1/auth/wechat", { method: "POST", json: { code: "any-code", deviceId }, ...extra });

test("微信登录（本地调试模式）：第一次建账号，同一设备再登录还是同一个人；令牌可用，退出后作废", async () => {
  const first = await wechat("device-aaaa-0001");
  assert.equal(first.status, 200, first.text);
  assert.equal(first.body.data.isNew, true);
  assert.match(first.body.data.token, /^wx_[\w-]{40,}$/);
  assert.equal(first.body.data.user.isAnonymous, false);
  assert.match(first.body.data.user.email, /@wechat\.invalid$/);
  const token: string = first.body.data.token;

  const me = await call("/api/v1/auth/me", { bearer: token });
  assert.equal(me.status, 200, me.text);
  assert.equal(me.body.data.id, first.body.data.user.id);

  const again = await wechat("device-aaaa-0001");
  assert.equal(again.body.data.isNew, false);
  assert.equal(again.body.data.user.id, first.body.data.user.id);
  assert.notEqual(again.body.data.token, token, "每次登录发一个新令牌");
  assert.equal((await wechat("device-bbbb-0002")).body.data.user.id !== first.body.data.user.id, true, "另一台设备是另一个人");

  assert.equal((await call("/api/v1/wardrobe/items", { bearer: token })).status, 200, "令牌能访问业务接口");
  assert.equal((await call("/api/v1/auth/me", { bearer: "wx_" + "x".repeat(43) })).status, 401, "编造的令牌无效");
  assert.equal((await call("/api/v1/auth/me", { bearer: "plain-session-token" })).status, 401, "不是 wx_ 开头的令牌不被接受");
  assert.equal((await call("/api/v1/auth/token", { method: "DELETE", bearer: token })).body.data.revoked, true);
  assert.equal((await call("/api/v1/auth/me", { bearer: token })).status, 401, "退出后令牌作废");
  assert.equal((await call("/api/v1/auth/me", { bearer: again.body.data.token })).status, 200, "别的令牌不受影响");
});

test("微信登录：参数不合法 400；游客身份登录时，游客的衣物并入微信账号，游客账号随后删除", async () => {
  assert.equal((await call("/api/v1/auth/wechat", { method: "POST", json: { code: "" } })).status, 400);
  assert.equal((await call("/api/v1/auth/wechat", { method: "POST", json: { code: "c" } })).status, 400, "调试模式缺 deviceId");
  assert.equal((await call("/api/v1/auth/wechat", { method: "POST", json: { code: "c", deviceId: "bad id!" } })).status, 400);
  assert.equal((await call("/api/v1/auth/wechat", { method: "POST", json: { code: "c", deviceId: "device-cccc-0003", extra: 1 } })).status, 400);

  const cookie = await guest();
  const created = await call("/api/v1/wardrobe/items", { method: "POST", cookie, json: { category: "top", subCategory: "衬衫", colorName: "白色" } });
  assert.equal(created.status, 201, created.text);
  await call("/api/v1/prefs", { method: "PUT", cookie, json: { scenes: [], styles: ["简约"], avoidColors: [] } });
  const login = await wechat("device-cccc-0003", { cookie });
  assert.equal(login.status, 200, login.text);
  const token: string = login.body.data.token;
  const items = await call("/api/v1/wardrobe/items", { bearer: token });
  assert.equal(items.body.data.total, 1, "游客的衣物跟了过来");
  assert.equal((await call("/api/v1/prefs", { bearer: token })).body.data.styles[0], "简约");
  assert.equal((await call("/api/v1/auth/me", { cookie })).status, 401, "游客账号已被删除");
});

test("同时带令牌和 Cookie：只认令牌；令牌无效就是未登录，不退回 Cookie", async () => {
  const cookie = await guest();
  const login = await wechat("device-dddd-0004");
  const token: string = login.body.data.token;
  const both = await call("/api/v1/auth/me", { cookie, bearer: token });
  assert.equal(both.body.data.id, login.body.data.user.id);
  assert.equal((await call("/api/v1/auth/me", { cookie, bearer: "wx_" + "y".repeat(43) })).status, 401);
  assert.equal((await call("/api/v1/auth/me", { cookie })).status, 200, "只有 Cookie 时照常");
});

async function makeItem(bearer: string, json: Record<string, unknown>) {
  const result = await call("/api/v1/wardrobe/items", { method: "POST", bearer, json });
  assert.equal(result.status, 201, result.text);
  return result.body.data as { id: number };
}

test("穿搭日历：按月返回、统计、连续天数；单件衣物的穿着统计；参数校验", async () => {
  const { dateInShanghai, addDays } = await import("../src/services/insights.js");
  const token: string = (await wechat("device-eeee-0005")).body.data.token;
  const shirt = await makeItem(token, { category: "top", subCategory: "衬衫", colorName: "白色" });
  const pants = await makeItem(token, { category: "bottom", subCategory: "休闲裤", colorName: "黑色" });
  const today = dateInShanghai();
  const yesterday = addDays(today, -1);
  for (const date of [yesterday, today]) {
    const logged = await call("/api/v1/wear", { method: "POST", bearer: token, json: { itemIds: [shirt.id, pants.id], date } });
    assert.equal(logged.status, 201, logged.text);
  }
  const calendar = await call("/api/v1/wear/calendar", { bearer: token });
  assert.equal(calendar.status, 200, calendar.text);
  const data = calendar.body.data;
  assert.equal(data.month, today.slice(0, 7));
  assert.ok(data.days.some((day: { date: string }) => day.date === today));
  assert.equal(data.items[shirt.id].name, "衬衫");
  assert.ok(data.stats.daysLogged >= 1 && data.stats.daysInMonth >= 28);
  assert.equal(data.stats.streak, 2, "昨天和今天连续两天");
  assert.equal(data.stats.topItem === null || data.stats.topItem.name === "衬衫" || data.stats.topItem.name === "休闲裤", true);

  const old = (await call("/api/v1/wear/calendar?month=2020-02", { bearer: token })).body.data;
  assert.deepEqual([old.days.length, old.daysInMonth, old.firstWeekday, old.stats.daysLogged, old.stats.topItem], [0, 29, 6, 0, null]);
  assert.equal((await call("/api/v1/wear/calendar?month=2026-13", { bearer: token })).status, 400);
  assert.equal((await call("/api/v1/wear/calendar?month=abc", { bearer: token })).status, 400);
  assert.equal((await call("/api/v1/wear/calendar")).status, 401);

  const stats = (await call(`/api/v1/wear/item/${shirt.id}`, { bearer: token })).body.data;
  assert.deepEqual(stats, { count: 2, lastDate: today, daysAgo: 0 });
  const never = await makeItem(token, { category: "shoes", subCategory: "乐福鞋", colorName: "黑色" });
  assert.deepEqual((await call(`/api/v1/wear/item/${never.id}`, { bearer: token })).body.data, { count: 0, lastDate: null, daysAgo: null });
  assert.equal((await call("/api/v1/wear/item/999999", { bearer: token })).status, 404);

  const other: string = (await wechat("device-ffff-0006")).body.data.token;
  assert.equal((await call(`/api/v1/wear/item/${shirt.id}`, { bearer: other })).status, 404, "看不到别人的衣物");
  assert.deepEqual((await call("/api/v1/wear/calendar", { bearer: other })).body.data.days, [], "也看不到别人的记录");
});

test("衣物搜索：白衬衫、黑色外套这样连着写也能搜到；批量改季节", async () => {
  const token: string = (await wechat("device-gggg-0007")).body.data.token;
  const white = await makeItem(token, { category: "top", subCategory: "衬衫", colorName: "白色" });
  await makeItem(token, { category: "top", subCategory: "衬衫", colorName: "蓝色" });
  const coat = await makeItem(token, { category: "outerwear", subCategory: "风衣", colorName: "黑色" });
  const find = async (q: string) => ((await call(`/api/v1/wardrobe/items?q=${encodeURIComponent(q)}`, { bearer: token })).body.data.items as Array<{ id: number }>).map((row) => row.id);
  assert.deepEqual(await find("白衬衫"), [white.id]);
  assert.deepEqual(await find("黑色外套"), [coat.id], "「外套」命中类别名，「黑色」命中颜色");
  assert.deepEqual(await find("蓝衬衫").then((ids) => ids.length), 1);
  assert.deepEqual(await find("红衬衫"), []);

  const patched = await call("/api/v1/wardrobe/items/state", { method: "POST", bearer: token, json: { ids: [white.id, coat.id], seasons: ["spring", "autumn"] } });
  assert.equal(patched.status, 200, patched.text);
  assert.equal(patched.body.data.updated.length, 2);
  const row = (await call(`/api/v1/wardrobe/items/${white.id}`, { bearer: token })).body.data;
  assert.deepEqual(row.seasons, ["spring", "autumn"]);
  const cleared = await call("/api/v1/wardrobe/items/state", { method: "POST", bearer: token, json: { ids: [white.id], seasons: [] } });
  assert.equal(cleared.status, 200);
  assert.deepEqual((await call(`/api/v1/wardrobe/items/${white.id}`, { bearer: token })).body.data.seasons, []);
  assert.equal((await call("/api/v1/wardrobe/items/state", { method: "POST", bearer: token, json: { ids: [white.id], seasons: ["monsoon"] } })).status, 400);
  assert.equal((await call("/api/v1/wardrobe/items/state", { method: "POST", bearer: token, json: { ids: [white.id] } })).status, 400, "什么都不改就 400");
});

test("推荐别天天重样：最近穿过的整套排到后面并说明原因", async () => {
  const token: string = (await wechat("device-hhhh-0008")).body.data.token;
  const shirtA = await makeItem(token, { category: "top", subCategory: "衬衫", colorName: "白色" });
  await makeItem(token, { category: "top", subCategory: "衬衫", colorName: "浅蓝" });
  const pants = await makeItem(token, { category: "bottom", subCategory: "休闲裤", colorName: "黑色" });
  const shoes = await makeItem(token, { category: "shoes", subCategory: "乐福鞋", colorName: "黑色" });
  const ask = async () => (await call("/api/v1/recommendations", { method: "POST", bearer: token, json: { sceneCode: "daily_commute", temperature: 25 } })).body.data;
  const before = await ask();
  assert.ok(before.recommendations.length >= 1);
  assert.equal(before.repeatedCount, 0, "没有穿着记录时不会有重复");
  const worn = [shirtA.id, pants.id, shoes.id];
  const logged = await call("/api/v1/wear", { method: "POST", bearer: token, json: { itemIds: worn } });
  assert.equal(logged.status, 201, logged.text);
  const after = await ask();
  const sameSet = (ids: number[]) => ids.length === worn.length && worn.every((id) => ids.includes(id));
  const recs = after.recommendations as Array<{ itemIds: number[]; reasons: string[]; id: string }>;
  assert.deepEqual(recs.map((rec) => rec.id), recs.map((_, index) => `daily_commute-${index + 1}`), "编号按新顺序重排");
  // 候选少于两套时没有别的可选，这条断言不成立
  if (recs.length >= 2) {
    assert.equal(sameSet(recs[0]?.itemIds ?? []), false, "今天穿过的那套不再排第一");
    const repeat = recs.find((rec) => sameSet(rec.itemIds));
    if (repeat) assert.ok(repeat.reasons.some((text) => text.includes("今天已经穿过")));
  }
});
