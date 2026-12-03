import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import { WechatError, type SubscribeMessage } from "../src/services/wechat.js";

const origin = "http://localhost:5173";
let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");
let schema: typeof import("../src/db/schema.js");
let issueToken: typeof import("../src/lib/token-session.js").issueToken;
let runReminders: typeof import("../src/lib/reminder-job.js").runReminders;

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-reminder-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-reminder-tests-only-0123456789";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = join(directory, "uploads");
  process.env.GUEST_RATE_MAX = "1000";
  process.env.WRITE_RATE_MAX = "1000";
  // 配齐微信参数，提醒功能才算「已配置」；登录在这个文件里不走接口，直接建账号、直接发令牌
  process.env.WECHAT_APPID = "wx-test-appid";
  process.env.WECHAT_APPSECRET = "test-wechat-secret";
  process.env.WECHAT_REMINDER_TEMPLATE_ID = "tmpl-1";
  await import("../src/db/migrate.js");
  database = await import("../src/db/index.js");
  schema = await import("../src/db/schema.js");
  await (await import("./helpers/seed-scenes.js")).seedScenes();
  issueToken = (await import("../src/lib/token-session.js")).issueToken;
  runReminders = (await import("../src/lib/reminder-job.js")).runReminders;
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

function createWechatUser(openid: string): { id: string; token: string } {
  const id = randomUUID();
  const now = new Date();
  database.db.insert(schema.user).values({ id, name: "微信用户", email: `${id}@wechat.invalid`, emailVerified: false, isAnonymous: false }).run();
  database.db.insert(schema.account).values({ id: randomUUID(), accountId: openid, providerId: "wechat", userId: id, createdAt: now, updatedAt: now }).run();
  return { id, token: issueToken(id) };
}
async function call(path: string, init: { method?: string; bearer?: string; json?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (init.method && init.method !== "GET") headers.Origin = origin;
  if (init.bearer) headers.Authorization = `Bearer ${init.bearer}`;
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, { method: init.method ?? "GET", headers, body: init.json !== undefined ? JSON.stringify(init.json) : undefined });
  const text = await response.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = undefined; }
  return { status: response.status, body, text };
}

test("提醒设置接口：要登录；没用微信登录的账号不能开；时间只能选早晨；授权一次加一条，最多 10 条", async () => {
  assert.equal((await call("/api/v1/reminder")).status, 401);
  const guestCookie = await fetch(`${baseUrl}/api/v1/auth/guest`, { method: "POST" });
  const cookie = guestCookie.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const asGuest = await fetch(`${baseUrl}/api/v1/reminder`, { headers: { Cookie: cookie } });
  const guestState = (await asGuest.json() as { data: { bound: boolean; configured: boolean } }).data;
  assert.deepEqual([guestState.bound, guestState.configured], [false, true]);
  const refused = await fetch(`${baseUrl}/api/v1/reminder`, { method: "PUT", headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true }) });
  assert.equal(refused.status, 400, "游客没有微信身份，收不到订阅消息");

  const { token } = createWechatUser("openid-settings");
  const initial = (await call("/api/v1/reminder", { bearer: token })).body.data;
  assert.deepEqual(initial, { configured: true, templateId: "tmpl-1", bound: true, enabled: false, time: "07:30", quota: 0, lastSent: null });
  const saved = await call("/api/v1/reminder", { method: "PUT", bearer: token, json: { enabled: true, time: "07:45" } });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual([saved.body.data.enabled, saved.body.data.time], [true, "07:45"]);
  assert.equal((await call("/api/v1/reminder", { method: "PUT", bearer: token, json: { enabled: false } })).body.data.time, "07:45", "不传时间就保留原来的");
  assert.equal((await call("/api/v1/reminder", { method: "PUT", bearer: token, json: { enabled: true, time: "12:00" } })).status, 400);
  assert.equal((await call("/api/v1/reminder", { method: "PUT", bearer: token, json: { enabled: true, time: "04:59" } })).status, 400);
  assert.equal((await call("/api/v1/reminder", { method: "PUT", bearer: token, json: { enabled: "yes" } })).status, 400);

  assert.equal((await call("/api/v1/reminder/granted", { method: "POST", bearer: token, json: {} })).body.data.quota, 1);
  assert.equal((await call("/api/v1/reminder/granted", { method: "POST", bearer: token, json: {} })).body.data.quota, 2);
  for (let index = 0; index < 12; index++) await call("/api/v1/reminder/granted", { method: "POST", bearer: token, json: {} });
  assert.equal((await call("/api/v1/reminder", { bearer: token })).body.data.quota, 10, "额度最多累积 10 条");
});

const forecast = (day: string, overrides: Record<string, unknown> = {}) => async () =>
  ({ source: "live", date: day, tempMin: 8, tempMax: 16, text: "多云", ...overrides }) as unknown as Awaited<ReturnType<Parameters<typeof runReminders>[0]["forecast"]>>;

function arrange(openid: string, quota: number, extra: { remindAt?: string } = {}) {
  const { id } = createWechatUser(openid);
  database.db.insert(schema.reminder).values({ userId: id, enabled: true, remindAt: extra.remindAt ?? "07:30", quota }).run();
  return id;
}
const stateOf = (id: string) => database.db.select().from(schema.reminder).where(eq(schema.reminder.userId, id)).get();
const at = (day: string, time: string) => Date.parse(`${day}T${time}:00+08:00`);

test("提醒任务：到点发一条，扣一次额度；同一天不重复发；第二天再发；额度用完不再发", async () => {
  database.db.delete(schema.reminder).run();
  const id = arrange("openid-job-1", 2);
  database.db.insert(schema.clothingItem).values({ userId: id, category: "top", subCategory: "白衬衫", colorName: "白色" }).run();
  const sent: SubscribeMessage[] = [];
  const base = { templateId: "tmpl-1", fields: { weather: "thing1", advice: "thing2" }, send: async (message: SubscribeMessage) => { sent.push(message); } };

  const early = await runReminders({ ...base, now: at("2026-11-25", "07:10"), forecast: forecast("2026-11-25") });
  assert.deepEqual(early, { sent: 0, failed: 0, skipped: 0 }, "没到点");
  const first = await runReminders({ ...base, now: at("2026-11-25", "07:40"), forecast: forecast("2026-11-25") });
  assert.deepEqual(first, { sent: 1, failed: 0, skipped: 0 });
  assert.equal(sent[0]?.openid, "openid-job-1");
  assert.equal(sent[0]?.templateId, "tmpl-1");
  assert.equal(sent[0]?.page, "pages/guide/index");
  assert.equal(sent[0]?.data.thing1?.value, "多云 8~16°");
  assert.ok(sent[0]?.data.thing2?.value.includes("白衬衫"), `建议里要用上衣橱里的衣服：${sent[0]?.data.thing2?.value}`);
  assert.deepEqual([stateOf(id)?.quota, stateOf(id)?.lastSent], [1, "2026-11-25"]);

  assert.equal((await runReminders({ ...base, now: at("2026-11-25", "08:00"), forecast: forecast("2026-11-25") })).sent, 0, "同一天不重复发");
  assert.equal((await runReminders({ ...base, now: at("2026-11-26", "07:35"), forecast: forecast("2026-11-26") })).sent, 1);
  assert.equal(stateOf(id)?.quota, 0);
  assert.equal((await runReminders({ ...base, now: at("2026-11-27", "07:35"), forecast: forecast("2026-11-27") })).sent, 0, "额度用完不再发");
  assert.equal(sent.length, 2);
});

test("提醒任务：用户拒收就清零额度；其他失败保留额度以便重试；天气不可用整批跳过", async () => {
  const silence = console.error;
  console.error = () => {};
  try {
    const day = "2026-12-01";
    database.db.delete(schema.reminder).run();
    const refusing = arrange("openid-job-refuse", 3);
    const refuse = { templateId: "t", fields: { advice: "thing2" }, now: at(day, "07:40"), forecast: forecast(day), send: async () => { throw new WechatError("refused", 43101); } };
    assert.deepEqual(await runReminders(refuse), { sent: 0, failed: 1, skipped: 0 });
    assert.equal(stateOf(refusing)?.quota, 0, "用户拒收，不再尝试");

    database.db.delete(schema.reminder).run();
    const flaky = arrange("openid-job-flaky", 3);
    const failing = { ...refuse, send: async () => { throw new WechatError("busy", 45009); } };
    assert.equal((await runReminders(failing)).failed, 1);
    assert.deepEqual([stateOf(flaky)?.quota, stateOf(flaky)?.lastSent], [3, null], "临时失败不扣额度，也不标记已发，下一轮会重试");

    const ok = { ...refuse, send: async () => {} };
    for (const weather of [forecast(day, { source: "unavailable" }), forecast("2026-11-30"), forecast(day, { tempMin: null }), async () => { throw new Error("down"); }]) {
      assert.deepEqual(await runReminders({ ...ok, forecast: weather as typeof ok.forecast }), { sent: 0, failed: 0, skipped: 1 });
    }
    assert.equal(stateOf(flaky)?.quota, 3, "没有天气依据就不发，也不扣额度");

    database.db.delete(schema.reminder).run();
    const orphan = (() => { const id = randomUUID(); database.db.insert(schema.user).values({ id, name: "无微信", email: `${id}@x.test`, emailVerified: false, isAnonymous: false }).run(); return id; })();
    database.db.insert(schema.reminder).values({ userId: orphan, enabled: true, remindAt: "07:30", quota: 2 }).run();
    assert.deepEqual(await runReminders({ ...ok, now: at(day, "07:40") }), { sent: 0, failed: 0, skipped: 1 }, "没有微信身份的账号跳过");
  } finally { console.error = silence; }
});

test("令牌会话：到期后无效，用得多会续期，过期会话会被清理", async () => {
  const { issueToken: issue, sessionFromToken, purgeExpiredSessions, TOKEN_TTL_MS, hashToken } = await import("../src/lib/token-session.js");
  const { id } = createWechatUser("openid-session");
  const now = Date.now();
  const token = issue(id, now);
  assert.ok(sessionFromToken(token, now + 1000));
  assert.equal(sessionFromToken(token, now + TOKEN_TTL_MS + 1000), null, "过了 30 天就失效");
  // 库里存的是令牌的哈希，不是令牌本身
  const stored = () => database.db.select().from(schema.session).where(eq(schema.session.token, hashToken(token))).get();
  const before = stored()?.expiresAt.getTime() ?? 0;
  assert.ok(sessionFromToken(token, now + 2 * 24 * 3_600_000));
  assert.ok((stored()?.expiresAt.getTime() ?? 0) > before, "两天后再用，到期时间往后推");
  assert.equal(purgeExpiredSessions(now + 365 * 24 * 3_600_000) >= 1, true);
  assert.equal(stored(), undefined);
});
