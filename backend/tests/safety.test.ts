import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { NextFunction, Request, Response } from "express";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { rateLimit } from "../src/middleware/rate-limit.js";
import { dueForWash, washAfter, type LaundryItem } from "../src/services/laundry.js";
import { createAttemptLimiter, REPORT_REASONS } from "../src/services/moderation.js";
import { composeReminder, reminderTips } from "../src/services/reminder.js";
import { featureToggles } from "../src/services/toggles.js";

// ---------- 纯逻辑 ----------
test("游客和邮箱注册开关：只有“生产环境且配了微信登录”时，auto 才会关；1 和 0 是强制", () => {
  const base = { production: true, wechatConfigured: true, allowGuest: "auto", allowEmailSignup: "auto" } as const;
  assert.deepEqual(featureToggles(base), { guest: false, emailSignup: false });
  assert.deepEqual(featureToggles({ ...base, production: false }), { guest: true, emailSignup: true }, "本地开发保持开放");
  assert.deepEqual(featureToggles({ ...base, wechatConfigured: false }), { guest: true, emailSignup: true }, "没配微信登录时不能把人都挡在外面");
  assert.deepEqual(featureToggles({ ...base, allowGuest: "1" }), { guest: true, emailSignup: false });
  assert.deepEqual(featureToggles({ ...base, production: false, allowEmailSignup: "0" }), { guest: true, emailSignup: false });
});

test("限流：已登录的按用户计数，没登录的按 IP；同一个 IP 下的不同用户互不影响", () => {
  const limiter = rateLimit({ windowMs: 60_000, max: 2 });
  const response = (id?: string) => ({ locals: id ? { session: { user: { id } } } : {}, setHeader() {} }) as unknown as Response;
  const request = (ip: string) => ({ ip }) as unknown as Request;
  const hit = (ip: string, id?: string): unknown => {
    let outcome: unknown = null;
    limiter(request(ip), response(id), ((error?: unknown) => { outcome = error ?? null; }) as NextFunction);
    return outcome;
  };
  assert.equal(hit("1.1.1.1", "alice"), null);
  assert.equal(hit("1.1.1.1", "alice"), null);
  assert.ok(hit("1.1.1.1", "alice"), "alice 第 3 次被拦");
  assert.ok(hit("9.9.9.9", "alice"), "alice 换 IP 也一样被拦");
  assert.equal(hit("1.1.1.1", "bob"), null, "同一个 IP 下的 bob 不受影响");
  assert.equal(hit("2.2.2.2"), null);
  assert.equal(hit("2.2.2.2"), null);
  assert.ok(hit("2.2.2.2"), "没登录的按 IP 计数");
  assert.equal(hit("3.3.3.3"), null);
});

test("尝试次数限制器：到次数就拦，窗口过了自动解除，成功后清零，各键互不影响", () => {
  let clock = 1_000;
  const limiter = createAttemptLimiter(3, 10_000, () => clock);
  assert.equal(limiter.isBlocked("a"), false);
  limiter.recordFailure("a"); limiter.recordFailure("a");
  assert.equal(limiter.isBlocked("a"), false);
  limiter.recordFailure("a");
  assert.equal(limiter.isBlocked("a"), true);
  assert.equal(limiter.isBlocked("b"), false);
  assert.equal(limiter.retryAfterSeconds("a"), 10);
  clock += 4_000;
  assert.equal(limiter.retryAfterSeconds("a"), 6);
  clock += 6_000;
  assert.equal(limiter.isBlocked("a"), false, "窗口过了自动解除");
  limiter.recordFailure("c"); limiter.recordFailure("c"); limiter.clear("c");
  limiter.recordFailure("c");
  assert.equal(limiter.isBlocked("c"), false, "成功后清零，重新数");
  assert.deepEqual([...REPORT_REASONS], ["spam", "abuse", "sexual", "illegal", "other"]);
});

const garment = (over: Partial<LaundryItem> & Pick<LaundryItem, "category">): LaundryItem => ({
  id: 1, subCategory: null, colorName: null, material: null, wearsSinceWash: 0, thumbUrl: null, imageUrl: null, ...over,
});

test("该洗了：按类别和面料的次数；鞋包不按次数提醒", () => {
  assert.equal(washAfter({ category: "top", subCategory: "T恤", material: null }), 2);
  assert.equal(washAfter({ category: "bottom", subCategory: "休闲裤", material: null }), 5);
  assert.equal(washAfter({ category: "bottom", subCategory: "牛仔裤", material: null }), 10);
  assert.equal(washAfter({ category: "top", subCategory: "针织衫", material: null }), 5);
  assert.equal(washAfter({ category: "top", subCategory: "衬衫", material: "羊毛" }), 5);
  assert.equal(washAfter({ category: "outerwear", subCategory: "风衣", material: null }), 12);
  assert.equal(washAfter({ category: "dress", subCategory: null, material: null }), 3);
  assert.equal(washAfter({ category: "shoes", subCategory: "小白鞋", material: null }), null);
  assert.equal(washAfter({ category: "bag", subCategory: null, material: null }), null);
});

test("该洗了：次数到了才列出，超得越多越靠前，名字缺省用类别名", () => {
  const due = dueForWash([
    garment({ id: 1, category: "top", subCategory: "T恤", wearsSinceWash: 2 }),
    garment({ id: 2, category: "top", subCategory: "衬衫", wearsSinceWash: 1 }),
    garment({ id: 3, category: "bottom", subCategory: "牛仔裤", wearsSinceWash: 9 }),
    garment({ id: 4, category: "bottom", subCategory: "牛仔裤", wearsSinceWash: 10 }),
    garment({ id: 5, category: "top", subCategory: "白衬衫", wearsSinceWash: 5 }),
    garment({ id: 6, category: "dress", wearsSinceWash: 3 }),
    garment({ id: 7, category: "shoes", wearsSinceWash: 99 }),
  ]);
  assert.deepEqual(due.map((entry) => entry.id), [5, 4, 6, 1], "按“超过几倍”从高到低，倍数一样的穿得多的在前；没到次数的、鞋都不列");
  assert.equal(due.find((entry) => entry.id === 6)?.name, "连衣裙");
  assert.deepEqual([due[0]?.wears, due[0]?.washAfter], [5, 2]);
});

test("提醒小提示：下雨带伞、下雪防滑、明天明显降温或升温、早晚温差大", () => {
  assert.deepEqual(reminderTips({ text: "多云", tempMin: 10, tempMax: 18 }), []);
  assert.deepEqual(reminderTips({ text: "小雨", tempMin: 10, tempMax: 14 }), ["带伞"]);
  assert.deepEqual(reminderTips({ text: "阴", tempMin: 10, tempMax: 14, precipMm: 2 }), ["带伞"], "文字没写雨但有降水量");
  assert.deepEqual(reminderTips({ text: "小雪", tempMin: -3, tempMax: 1 }), ["有雪，注意防滑"]);
  assert.deepEqual(reminderTips({ text: "雨夹雪", tempMin: 0, tempMax: 3 }), ["带伞"]);
  const today = { text: "晴", tempMin: 10, tempMax: 18 };
  assert.deepEqual(reminderTips(today, { text: "晴", tempMin: 3, tempMax: 9 }), ["明天降温"]);
  assert.deepEqual(reminderTips(today, { text: "晴", tempMin: 18, tempMax: 26 }), ["明天升温"]);
  assert.deepEqual(reminderTips(today, { text: "晴", tempMin: 8, tempMax: 16 }), [], "相差不到 6 度不提醒");
  assert.deepEqual(reminderTips({ text: "晴", tempMin: 2, tempMax: 15 }), ["早晚温差大，带件外套"]);
  assert.deepEqual(reminderTips({ text: "小雨", tempMin: 2, tempMax: 15 }, { text: "晴", tempMin: -5, tempMax: 2 }), ["带伞", "明天降温", "早晚温差大，带件外套"], "最重要的在前");
});

test("提醒内容里的小提示：模板有 tip 字段就单独放，没有就并进天气那一行；超长截断", () => {
  const weather = { text: "小雨", tempMin: 8, tempMax: 12 };
  const base = { weather, formula: null, today: "2026-11-26", tips: ["带伞", "明天降温"] };
  const folded = composeReminder({ ...base, fields: { weather: "thing1", advice: "thing2" } });
  assert.equal(folded.thing1?.value, "小雨 8~12° 带伞");
  const separate = composeReminder({ ...base, fields: { weather: "thing1", advice: "thing2", tip: "thing3" } });
  assert.equal(separate.thing1?.value, "小雨 8~12°");
  assert.equal(separate.thing3?.value, "带伞，明天降温");
  assert.equal(composeReminder({ ...base, tips: [], fields: { tip: "thing3" } }).thing3?.value, "祝你今天顺利");
  const long = composeReminder({ weather: { text: "雷阵雨转大到暴雨", tempMin: 18, tempMax: 31 }, formula: null, today: "2026-11-26", tips: ["带伞", "早晚温差大，带件外套"], fields: { weather: "thing1" } });
  assert.ok((long.thing1?.value.length ?? 99) <= 20, "微信的文字字段最多 20 个字");
});

// ---------- 接口 ----------
const origin = "http://localhost:5173";
let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");
let schema: typeof import("../src/db/schema.js");
let counter = 0;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-safety-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-safety-tests-only-0123456789abcdef";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = join(directory, "uploads");
  process.env.TRUST_PROXY = "1";
  process.env.GUEST_RATE_MAX = "1000";
  process.env.WRITE_RATE_MAX = "1000";
  process.env.QUOTA_ITEMS = "4";
  process.env.QUOTA_OUTFITS = "2";
  process.env.QUOTA_ASSETS = "2";
  process.env.QUOTA_ASSET_KB = "50";
  process.env.QUOTA_WEAR_LOGS = "5";
  await import("../src/db/migrate.js");
  database = await import("../src/db/index.js");
  schema = await import("../src/db/schema.js");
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

interface Init { method?: string; bearer?: string; json?: unknown; raw?: Buffer; type?: string }
// 每次请求用一个不同的“客户端 IP”：测试里的登录和邀请码接口都按 IP 限了次数，不能互相拖累
async function call(path: string, init: Init = {}) {
  counter++;
  const headers: Record<string, string> = { "X-Forwarded-For": `10.${(counter >> 8) & 255}.${counter & 255}.7` };
  if (init.method && init.method !== "GET") headers.Origin = origin;
  if (init.bearer) headers.Authorization = `Bearer ${init.bearer}`;
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  if (init.raw) headers["Content-Type"] = init.type ?? "image/png";
  const body = init.raw ? new Uint8Array(init.raw) : init.json !== undefined ? JSON.stringify(init.json) : undefined;
  const response = await fetch(`${baseUrl}${path}`, { method: init.method ?? "GET", headers, body });
  const text = await response.text();
  let parsed: any;
  try { parsed = JSON.parse(text); } catch { parsed = undefined; }
  return { status: response.status, body: parsed, text, headers: response.headers };
}
async function wechatUser(device: string): Promise<{ token: string; id: string }> {
  const login = await call("/api/v1/auth/wechat", { method: "POST", json: { code: "c", deviceId: device } });
  assert.equal(login.status, 200, login.text);
  return { token: login.body.data.token, id: login.body.data.user.id };
}
const tiny = () => sharp({ create: { width: 24, height: 24, channels: 3, background: "#cccccc" } }).png().toBuffer();
const addItem = (bearer: string, json: Record<string, unknown>) => call("/api/v1/wardrobe/items", { method: "POST", bearer, json });
const today = async () => (await import("../src/services/insights.js")).dateInShanghai();

test("数量上限：衣物（含已归档的）、搭配、穿着记录、照片张数和空间都有上限，超了返回 403 并说明怎么办", async () => {
  const { token } = await wechatUser("device-quota-0001");
  const ids: number[] = [];
  for (let index = 0; index < 4; index++) {
    const made = await addItem(token, { category: "top", subCategory: `衬衫${index}` });
    assert.equal(made.status, 201, made.text);
    ids.push(made.body.data.id);
  }
  const over = await addItem(token, { category: "top", subCategory: "第五件" });
  assert.equal(over.status, 403, over.text);
  assert.equal(over.body.code, 40201);
  assert.match(over.body.message, /衣橱最多放 4 件/);

  const archived = await call(`/api/v1/wardrobe/items/${ids[0]}`, { method: "DELETE", bearer: token });
  assert.equal(archived.status, 200, archived.text);
  assert.equal((await addItem(token, { category: "top", subCategory: "归档后" })).status, 403, "归档的衣物还占着位置");
  const removed = await call(`/api/v1/wardrobe/items/${ids[0]}?permanent=true`, { method: "DELETE", bearer: token });
  assert.equal(removed.status, 200, removed.text);
  const again = await addItem(token, { category: "top", subCategory: "腾出位置后" });
  assert.equal(again.status, 201, again.text);

  const picks = await call("/api/v1/starter", { method: "POST", bearer: token, json: { picks: [{ key: "shirt" }, { key: "jeans" }] } });
  assert.equal(picks.status, 403, "勾选建衣橱也受限，而且不会建一半");
  assert.equal((await call("/api/v1/wardrobe/items?pageSize=50", { bearer: token })).body.data.total, 4);

  const itemId = ids[1] as number;
  for (let index = 0; index < 2; index++) assert.equal((await call("/api/v1/outfits", { method: "POST", bearer: token, json: { name: `搭配${index}`, itemIds: [itemId] } })).status, 201);
  const outfits = await call("/api/v1/outfits", { method: "POST", bearer: token, json: { name: "第三套", itemIds: [itemId] } });
  assert.equal(outfits.status, 403, outfits.text);
  assert.match(outfits.body.message, /最多保存 2 套搭配/);

  const { addDays } = await import("../src/services/insights.js");
  const base = await today();
  for (const back of [1, 2, 3, 4, 5]) {
    const logged = await call("/api/v1/wear", { method: "POST", bearer: token, json: { itemIds: [itemId], date: addDays(base, -back) } });
    assert.equal(logged.status, 201, logged.text);
  }
  const sixth = await call("/api/v1/wear", { method: "POST", bearer: token, json: { itemIds: [itemId], date: addDays(base, -6) } });
  assert.equal(sixth.status, 403, sixth.text);
  assert.match(sixth.body.message, /穿着记录最多 5 条/);
  const repeated = await call("/api/v1/wear", { method: "POST", bearer: token, json: { itemIds: [itemId], date: addDays(base, -1) } });
  assert.equal(repeated.status, 200, "同一天同一套重复提交不新增，所以不受上限影响");
  assert.equal(repeated.body.data.duplicate, true);

  for (let index = 0; index < 2; index++) assert.equal((await call("/api/v1/assets", { method: "POST", bearer: token, raw: await tiny() })).status, 201);
  const photos = await call("/api/v1/assets", { method: "POST", bearer: token, raw: await tiny() });
  assert.equal(photos.status, 403, photos.text);
  assert.match(photos.body.message, /照片最多 2 张/);

  const other = await wechatUser("device-quota-0002");
  const noisy = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 60 } } }).png().toBuffer();
  const heavy = await call("/api/v1/assets", { method: "POST", bearer: other.token, raw: noisy });
  assert.equal(heavy.status, 403, heavy.text);
  assert.match(heavy.body.message, /照片占用的空间已经满了/);
});

test("登录令牌：库里只存哈希；每人最多 10 个；超过 90 天作废且续期不超过上限；退出其他设备只留当前", async () => {
  const { issueToken, sessionFromToken, hashToken, MAX_TOKENS_PER_USER, TOKEN_MAX_AGE_MS } = await import("../src/lib/token-session.js");
  const first = await wechatUser("device-token-0001");
  const stored = () => database.db.select().from(schema.session).where(eq(schema.session.userId, first.id)).all();
  assert.equal(stored().length, 1);
  assert.notEqual(stored()[0]?.token, first.token, "库里不是令牌本身");
  assert.equal(stored()[0]?.token, hashToken(first.token));
  assert.match(stored()[0]?.token ?? "", /^wxh_[0-9a-f]{64}$/);

  const later: string[] = [];
  for (let index = 0; index < 12; index++) later.push((await wechatUser("device-token-0001")).token);
  assert.equal(stored().length, MAX_TOKENS_PER_USER, "最多 10 个");
  assert.equal((await call("/api/v1/auth/me", { bearer: first.token })).status, 401, "最旧的被挤掉");
  assert.equal((await call("/api/v1/auth/me", { bearer: later[later.length - 1] })).status, 200, "最新的有效");

  const aged = issueToken(first.id);
  const ageRow = () => database.db.select().from(schema.session).where(eq(schema.session.token, hashToken(aged))).get();
  database.db.update(schema.session).set({ createdAt: new Date(Date.now() - TOKEN_MAX_AGE_MS - 86_400_000) }).where(eq(schema.session.token, hashToken(aged))).run();
  assert.equal(sessionFromToken(aged), null, "超过 90 天不管多勤都作废");
  assert.equal(ageRow(), undefined, "并且从库里删掉");

  const capped = issueToken(first.id);
  const createdAt = new Date(Date.now() - 89 * 86_400_000);
  database.db.update(schema.session).set({ createdAt, expiresAt: new Date(Date.now() + 3_600_000) }).where(eq(schema.session.token, hashToken(capped))).run();
  assert.ok(sessionFromToken(capped), "还差一天到期，当下仍然有效");
  const row = database.db.select().from(schema.session).where(eq(schema.session.token, hashToken(capped))).get();
  assert.ok((row?.expiresAt.getTime() ?? 0) <= createdAt.getTime() + TOKEN_MAX_AGE_MS, "续期不会超过 90 天的上限");

  const phoneA = await wechatUser("device-token-0002");
  const phoneB = await wechatUser("device-token-0002");
  assert.equal((await call("/api/v1/account/sessions/others", { method: "DELETE", bearer: phoneB.token })).body.data.revoked, 1);
  assert.equal((await call("/api/v1/auth/me", { bearer: phoneA.token })).status, 401, "另一台设备被踢下线");
  assert.equal((await call("/api/v1/auth/me", { bearer: phoneB.token })).status, 200, "当前这台保留");
  assert.equal((await call("/api/v1/account/sessions/others", { method: "DELETE" })).status, 401);
});

async function assetStatus(bearer: string, url: string, query = "") {
  const response = await fetch(`${baseUrl}${url}${query}`, { headers: { Authorization: `Bearer ${bearer}`, "X-Forwarded-For": `10.200.${(++counter) & 255}.9` } });
  await response.arrayBuffer();
  return { status: response.status, vary: response.headers.get("vary") ?? "" };
}

test("共享的隐私：设为“不共享”的衣物对方看不到、不能被选进建议、照片也读不到；查看者只能拿缩略图", async () => {
  const owner = await wechatUser("device-share-0001");
  const viewer = await wechatUser("device-share-0002");
  const uploaded = await call("/api/v1/assets", { method: "POST", bearer: owner.token, raw: await tiny() });
  assert.equal(uploaded.status, 201, uploaded.text);
  const url = uploaded.body.data.url as string;
  const shown = await addItem(owner.token, { category: "top", subCategory: "展示的衬衫", imageUrl: url });
  const secret = await addItem(owner.token, { category: "bottom", subCategory: "不想给人看的裤子" });
  assert.equal(shown.status, 201, shown.text);
  assert.equal(secret.status, 201, secret.text);
  const code = (await call("/api/v1/share/invite", { method: "POST", bearer: owner.token })).body.data.code as string;
  const joined = await call("/api/v1/share/join", { method: "POST", bearer: viewer.token, json: { code } });
  assert.equal(joined.status, 201, joined.text);
  const shareId = joined.body.data.id as number;

  const names = async () => ((await call(`/api/v1/share/${shareId}/items`, { bearer: viewer.token })).body.data.items as Array<{ name: string }>).map((entry) => entry.name).sort();
  assert.deepEqual(await names(), ["不想给人看的裤子", "展示的衬衫"]);
  assert.equal((await call(`/api/v1/wardrobe/items/${secret.body.data.id}`, { method: "PATCH", bearer: owner.token, json: { shareHidden: true } })).status, 200);
  assert.deepEqual(await names(), ["展示的衬衫"], "设成不共享后对方列表里没有了");
  const blocked = await call(`/api/v1/share/${shareId}/suggestions`, { method: "POST", bearer: viewer.token, json: { itemIds: [secret.body.data.id] } });
  assert.equal(blocked.status, 404, "也不能把它选进建议");

  const thumb = await assetStatus(viewer.token, url, "?size=thumb");
  assert.equal(thumb.status, 200);
  assert.match(thumb.vary, /Authorization/i, "缓存要区分登录方式");
  assert.equal((await assetStatus(viewer.token, url)).status, 404, "查看者拿不到原图");
  assert.equal((await assetStatus(owner.token, url)).status, 200, "本人能看原图");

  const sent = await call(`/api/v1/share/${shareId}/suggestions`, { method: "POST", bearer: viewer.token, json: { itemIds: [shown.body.data.id], message: "试试这件" } });
  assert.equal(sent.status, 201, sent.text);
  const sentBox = async () => (await call("/api/v1/share/suggestions?box=sent", { bearer: viewer.token })).body.data[0].items.length as number;
  assert.equal(await sentBox(), 1);
  await call(`/api/v1/wardrobe/items/${shown.body.data.id}`, { method: "PATCH", bearer: owner.token, json: { shareHidden: true } });
  assert.equal(await sentBox(), 0, "对方后来设成不共享，我发出去的建议里也看不到这件了");
  assert.equal((await assetStatus(viewer.token, url, "?size=thumb")).status, 404, "照片同样读不到了");
  const inbox = (await call("/api/v1/share/suggestions?box=inbox", { bearer: owner.token })).body.data[0];
  assert.equal(inbox.items.length, 1, "本人自己的收件箱不受影响");
});

test("屏蔽：屏蔽后双方都不能再加入对方、发建议，共享当场拆掉；取消屏蔽后恢复", async () => {
  const owner = await wechatUser("device-block-0001");
  const viewer = await wechatUser("device-block-0002");
  const invite = async () => (await call("/api/v1/share/invite", { method: "POST", bearer: owner.token })).body.data.code as string;
  const joined = await call("/api/v1/share/join", { method: "POST", bearer: viewer.token, json: { code: await invite() } });
  assert.equal(joined.status, 201, joined.text);
  const shareId = joined.body.data.id as number;

  assert.equal((await call(`/api/v1/share/${shareId}/block`, { method: "POST", bearer: owner.token })).status, 200);
  assert.equal((await call("/api/v1/share", { bearer: owner.token })).body.data.viewers.length, 0, "共享当场拆掉");
  assert.equal((await call("/api/v1/share", { bearer: viewer.token })).body.data.following.length, 0);
  assert.equal((await call(`/api/v1/share/${shareId}/suggestions`, { method: "POST", bearer: viewer.token, json: { itemIds: [1] } })).status, 404);
  const retry = await call("/api/v1/share/join", { method: "POST", bearer: viewer.token, json: { code: await invite() } });
  assert.equal(retry.status, 404, "被屏蔽的人再用新邀请码，只会看到“无效”，看不出是被屏蔽");
  const list = (await call("/api/v1/share/blocks", { bearer: owner.token })).body.data as Array<{ id: number; name: string }>;
  assert.equal(list.length, 1);
  assert.equal((await call("/api/v1/share/blocks", { bearer: viewer.token })).body.data.length, 0, "对方的屏蔽列表里不会出现");
  assert.equal((await call(`/api/v1/share/blocks/${list[0]?.id}`, { method: "DELETE", bearer: viewer.token })).status, 404, "别人不能替我取消屏蔽");

  assert.equal((await call(`/api/v1/share/blocks/${list[0]?.id}`, { method: "DELETE", bearer: owner.token })).status, 200);
  assert.equal((await call("/api/v1/share/join", { method: "POST", bearer: viewer.token, json: { code: await invite() } })).status, 201, "取消屏蔽后又能加入");
  assert.equal((await call("/api/v1/share/1/block", { method: "POST" })).status, 401);
});

test("举报：能举报共享里的对方或收到的建议，留言原文存下来；重复举报只算一次；可以同时屏蔽；原因必须合法", async () => {
  const owner = await wechatUser("device-report-0001");
  const viewer = await wechatUser("device-report-0002");
  const item = await addItem(owner.token, { category: "top", subCategory: "衬衫" });
  const code = (await call("/api/v1/share/invite", { method: "POST", bearer: owner.token })).body.data.code as string;
  const joined = await call("/api/v1/share/join", { method: "POST", bearer: viewer.token, json: { code } });
  const shareId = joined.body.data.id as number;
  const sent = await call(`/api/v1/share/${shareId}/suggestions`, { method: "POST", bearer: viewer.token, json: { itemIds: [item.body.data.id], message: "你好啊" } });
  assert.equal(sent.status, 201, sent.text);
  const suggestionId = sent.body.data.id as number;

  const rows = () => database.db.select().from(schema.report).where(eq(schema.report.reporterId, owner.id)).all();
  assert.equal((await call(`/api/v1/share/suggestions/${suggestionId}/report`, { method: "POST", bearer: owner.token, json: { reason: "bogus" } })).status, 400);
  assert.equal((await call(`/api/v1/share/suggestions/${suggestionId}/report`, { method: "POST", bearer: viewer.token, json: { reason: "spam" } })).status, 404, "只有收到建议的人能举报它");
  const done = await call(`/api/v1/share/suggestions/${suggestionId}/report`, { method: "POST", bearer: owner.token, json: { reason: "abuse", detail: "一直发" } });
  assert.equal(done.status, 200, done.text);
  assert.deepEqual([done.body.data.reported, done.body.data.blocked], [true, false]);
  assert.equal(rows().length, 1);
  assert.deepEqual([rows()[0]?.targetUserId, rows()[0]?.kind, rows()[0]?.reason, rows()[0]?.detail], [viewer.id, "suggestion", "abuse", "一直发"]);
  assert.equal(rows()[0]?.snapshot?.message, "你好啊", "留言原文存下来了");
  assert.equal((await call(`/api/v1/share/suggestions/${suggestionId}/report`, { method: "POST", bearer: owner.token, json: { reason: "abuse" } })).status, 200);
  assert.equal(rows().length, 1, "重复举报同一件事只算一次");

  const both = await call(`/api/v1/share/${shareId}/report`, { method: "POST", bearer: owner.token, json: { reason: "other", block: true } });
  assert.equal(both.status, 200, both.text);
  assert.equal(both.body.data.blocked, true);
  assert.equal(rows().length, 2);
  assert.equal(rows()[1]?.kind, "share");
  assert.equal((await call("/api/v1/share/blocks", { bearer: owner.token })).body.data.length, 1, "同时屏蔽了");
  assert.equal(database.db.select().from(schema.shareSuggestion).where(eq(schema.shareSuggestion.toUserId, owner.id)).all().length, 0, "屏蔽后两人之间的建议一并清掉（举报记录里留着原文）");
});

test("邀请码填错太多次会被拦住（按用户计，换 IP 也没用）", async () => {
  const guesser = await wechatUser("device-guess-0001");
  for (let index = 0; index < 10; index++) {
    const miss = await call("/api/v1/share/join", { method: "POST", bearer: guesser.token, json: { code: "ZZZZZZ" } });
    assert.equal(miss.status, 404, `第 ${index + 1} 次应是“无效”: ${miss.text}`);
  }
  const blocked = await call("/api/v1/share/join", { method: "POST", bearer: guesser.token, json: { code: "ZZZZZZ" } });
  assert.equal(blocked.status, 429, blocked.text);
  assert.ok(Number(blocked.headers.get("retry-after")) >= 1);
  const owner = await wechatUser("device-guess-0002");
  const real = (await call("/api/v1/share/invite", { method: "POST", bearer: owner.token })).body.data.code as string;
  assert.equal((await call("/api/v1/share/join", { method: "POST", bearer: guesser.token, json: { code: real } })).status, 429, "被拦期间连正确的码也先不让试");
  const innocent = await wechatUser("device-guess-0003");
  assert.equal((await call("/api/v1/share/join", { method: "POST", bearer: innocent.token, json: { code: real } })).status, 201, "别的用户不受影响");
});

test("该洗了：穿到次数才出现；点“洗好了”重新数；本来不在待洗里的不会被清零；删掉穿着记录会减回去", async () => {
  const { token } = await wechatUser("device-wash-0001");
  const { addDays } = await import("../src/services/insights.js");
  const base = await today();
  const shirt = (await addItem(token, { category: "top", subCategory: "衬衫" })).body.data.id as number;
  const jeans = (await addItem(token, { category: "bottom", subCategory: "牛仔裤" })).body.data.id as number;
  const wear = (itemId: number, back: number) => call("/api/v1/wear", { method: "POST", bearer: token, json: { itemIds: [itemId], date: addDays(base, -back) } });
  const due = async () => ((await call("/api/v1/insights/laundry", { bearer: token })).body.data.items as Array<{ id: number; wears: number; washAfter: number }>);

  const first = await wear(shirt, 1);
  assert.equal(first.status, 201, first.text);
  assert.deepEqual(await due(), [], "穿一次还不用洗");
  assert.equal((await wear(shirt, 2)).status, 201);
  assert.equal((await wear(jeans, 2)).status, 201);
  assert.deepEqual((await due()).map((entry) => [entry.id, entry.wears, entry.washAfter]), [[shirt, 2, 2]], "衬衫穿满 2 次该洗了，牛仔裤才 1 次");

  const state = (json: Record<string, unknown>) => call("/api/v1/wardrobe/items/state", { method: "POST", bearer: token, json: { ids: [shirt], ...json } });
  assert.equal((await state({ laundry: true })).status, 200);
  assert.deepEqual(await due(), [], "已经在待洗里的不再提醒");
  assert.equal((await state({ laundry: false })).status, 200);
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt}`, { bearer: token })).body.data.wearsSinceWash, 0, "洗好了，重新数");
  assert.deepEqual(await due(), []);

  const third = await wear(shirt, 3);
  assert.equal(third.status, 201);
  assert.equal((await state({ laundry: false })).status, 200);
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt}`, { bearer: token })).body.data.wearsSinceWash, 1, "本来就不在待洗里，不会被清零");
  assert.equal((await call(`/api/v1/wear/${third.body.data.id}`, { method: "DELETE", bearer: token })).status, 200);
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt}`, { bearer: token })).body.data.wearsSinceWash, 0, "删掉穿着记录，次数减回去");
  assert.equal((await call("/api/v1/insights/laundry")).status, 401);
});

test("按保留期限清理：太旧的穿着记录和举报记录被清掉，近的保留；衣物上累计的穿着次数不受影响", async () => {
  const { purgeByRetention } = await import("../src/lib/housekeeping.js");
  const { addDays } = await import("../src/services/insights.js");
  const { token, id } = await wechatUser("device-retain-0001");
  const item = (await addItem(token, { category: "top", subCategory: "衬衫" })).body.data.id as number;
  assert.equal((await call("/api/v1/wear", { method: "POST", bearer: token, json: { itemIds: [item] } })).status, 201);
  const base = await today();
  database.db.insert(schema.wearLog).values([{ userId: id, wearDate: addDays(base, -800), itemIds: [item] }, { userId: id, wearDate: addDays(base, -10), itemIds: [item] }]).run();
  database.db.insert(schema.report).values([
    { reporterId: id, targetUserId: "someone", kind: "share", refId: 1, reason: "spam", createdAt: new Date(Date.now() - 200 * 86_400_000) },
    { reporterId: id, targetUserId: "someone", kind: "share", refId: 2, reason: "spam", createdAt: new Date() },
  ]).run();
  assert.deepEqual(purgeByRetention(), { wearLogs: 1, reports: 1 });
  assert.deepEqual(database.db.select().from(schema.wearLog).where(eq(schema.wearLog.userId, id)).all().map((row) => row.wearDate).sort(), [addDays(base, -10), base].sort());
  assert.deepEqual(database.db.select().from(schema.report).where(eq(schema.report.reporterId, id)).all().map((row) => row.refId), [2], "只剩 200 天前之外的那条");
  assert.equal((await call(`/api/v1/wardrobe/items/${item}`, { bearer: token })).body.data.wearCount, 1, "累计次数不变");
  assert.deepEqual(purgeByRetention(), { wearLogs: 0, reports: 0 }, "再跑一次没有可清的了");
});

test("游客升级成正式账号时，屏蔽和举报跟着走，重复的屏蔽不会冲突", async () => {
  const { moveUserData } = await import("../src/lib/link-account.js");
  const make = (name: string) => {
    const id = randomUUID();
    database.db.insert(schema.user).values({ id, name, email: `${id}@x.test`, emailVerified: false, isAnonymous: false }).run();
    return id;
  };
  const [guest, formal, other] = [make("游客"), make("正式"), make("对方")] as [string, string, string];
  database.db.insert(schema.userBlock).values([{ blockerId: guest, blockedId: other }, { blockerId: formal, blockedId: other }]).run();
  database.db.insert(schema.report).values({ reporterId: guest, targetUserId: other, kind: "share", refId: 9, reason: "spam" }).run();
  assert.doesNotThrow(() => moveUserData(guest, formal));
  const mine = database.db.select().from(schema.userBlock).where(and(eq(schema.userBlock.blockerId, formal), eq(schema.userBlock.blockedId, other))).all();
  assert.equal(mine.length, 1, "没有变成两条");
  assert.equal(database.db.select().from(schema.report).where(eq(schema.report.reporterId, formal)).all().length, 1, "举报记录归到了正式账号");
});
