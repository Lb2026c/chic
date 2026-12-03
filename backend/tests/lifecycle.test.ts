import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, stat, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { listAutoBackups, runAutoBackup } from "../src/lib/auto-backup.js";
import { createContentChecker } from "../src/services/content-safety.js";
import { buildGuide } from "../src/services/guide.js";
import { addDays, dateInShanghai } from "../src/services/insights.js";
import { buildValueReport, costPerWear, type ValueItem } from "../src/services/value.js";

// ---------- 内容安全：服务层 ----------
const reply = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;

test("文字检测：87014 和 suggest=risky 算有风险，通过就是通过，其余错误只返回 error 不拦截", async () => {
  const check = (body: unknown) => createContentChecker(async () => "T", reply(body)).text({ openid: "o", scene: 1, content: "你好" });
  assert.equal(await check({ errcode: 0, result: { suggest: "pass" } }), "pass");
  assert.equal(await check({ errcode: 0, result: { suggest: "review" } }), "pass", "需要人工复审的不拦截");
  assert.equal(await check({ errcode: 0, result: { suggest: "risky", label: 20001 } }), "risky");
  assert.equal(await check({ errcode: 87014, errmsg: "risky content" }), "risky");
  assert.equal(await check({ errcode: 40001, errmsg: "invalid credential" }), "error");
  assert.equal(await check("not an object"), "error");
  const broken = createContentChecker(async () => "T", (async () => { throw new Error("offline"); }) as unknown as typeof fetch);
  assert.equal(await broken.text({ openid: "o", scene: 1, content: "你好" }), "error");
  const noToken = createContentChecker(async () => { throw new Error("no token"); }, reply({ errcode: 0 }));
  assert.equal(await noToken.text({ openid: "o", scene: 1, content: "你好" }), "error");
});

test("文字检测：空内容不请求；请求里带 openid、场景、版本 2，内容最多 2500 字", async () => {
  let calls = 0;
  let sent: Record<string, unknown> = {};
  const spy = (async (_url: string | URL | Request, init?: RequestInit) => { calls++; sent = JSON.parse(String(init?.body)); return new Response(JSON.stringify({ errcode: 0, result: { suggest: "pass" } })); }) as unknown as typeof fetch;
  const checker = createContentChecker(async () => "T", spy);
  assert.equal(await checker.text({ openid: "o", scene: 2, content: "   " }), "pass");
  assert.equal(calls, 0);
  await checker.text({ openid: "open-1", scene: 2, content: "字".repeat(3000) });
  assert.equal(calls, 1);
  assert.equal(sent.openid, "open-1");
  assert.equal(sent.scene, 2);
  assert.equal(sent.version, 2);
  assert.equal(String(sent.content).length, 2500);
});

test("图片检测：以表单上传 media 字段；87014 算有风险", async () => {
  let form: FormData | undefined;
  const spy = (async (_url: string | URL | Request, init?: RequestInit) => { form = init?.body as FormData; return new Response(JSON.stringify({ errcode: 87014 })); }) as unknown as typeof fetch;
  assert.equal(await createContentChecker(async () => "T", spy).image(Buffer.from([1, 2, 3])), "risky");
  assert.ok(form instanceof FormData);
  assert.ok(form?.get("media") instanceof Blob);
  assert.equal(await createContentChecker(async () => "T", reply({ errcode: 0 })).image(Buffer.from([1])), "pass");
  assert.equal(await createContentChecker(async () => "T", reply({ errcode: 40006 })).image(Buffer.from([1])), "error");
});

// ---------- 价值统计 ----------
const DAY = 86_400_000;
const TODAY = "2026-11-26";
const NOW = Date.parse(`${TODAY}T00:00:00+08:00`);
const dayStr = (ago: number) => new Date(NOW - ago * DAY + 8 * 3_600_000).toISOString().slice(0, 10);
let seq = 100;
const item = (over: Partial<ValueItem>): ValueItem => ({
  id: ++seq, category: "top", subCategory: "衬衫", colorName: "白色", brand: null, material: null, purchasePrice: null, purchaseDate: null,
  wearCount: 0, createdAt: NOW - 400 * DAY, stored: false, thumbUrl: null, imageUrl: null, ...over,
});

test("每次穿着成本：还没穿过按 1 次算，保留一位小数", () => {
  assert.equal(costPerWear(100, 0), 100);
  assert.equal(costPerWear(100, 3), 33.3);
  assert.equal(costPerWear(300, 30), 10);
});

test("价值报告：最划算（穿过 3 次以上）、最不划算、闲置清单、汇总", () => {
  const a = item({ purchasePrice: 300, wearCount: 30 });
  const b = item({ purchasePrice: 1000, wearCount: 1 });
  const c = item({ purchasePrice: 20, wearCount: 5 });
  const d = item({});
  const e = item({ purchasePrice: 500, wearCount: 0, createdAt: NOW - 100 * DAY });
  const f = item({ purchasePrice: 80, wearCount: 4 });
  const g = item({ stored: true });
  const h = item({ wearCount: 3 });
  const lastWorn = new Map<number, string>([[f.id, dayStr(200)], [h.id, dayStr(10)], [a.id, dayStr(1)], [c.id, dayStr(3)], [b.id, dayStr(5)]]);
  const report = buildValueReport([a, b, c, d, e, f, g, h], lastWorn, TODAY);
  assert.deepEqual([report.priced, report.unpriced, report.totalSpent, report.totalWears], [5, 3, 1900, 40]);
  assert.equal(report.averageCostPerWear, 47.5);
  assert.deepEqual(report.best.map((entry) => entry.id), [c.id, a.id, f.id], "穿过 3 次以上，按单次成本从低到高");
  assert.deepEqual(report.worst.map((entry) => entry.id), [b.id, e.id], "单价 50 元以上，成本最高的；已进“最划算”的不重复");
  assert.deepEqual(report.idle.map((entry) => entry.id), [e.id, f.id, d.id], "闲置的按价格从高到低；没有价格的排最后");
  assert.equal(report.idle.find((entry) => entry.id === e.id)?.neverWorn, true);
  assert.equal(report.idle.find((entry) => entry.id === f.id)?.idleDays, 200);
  assert.ok(!report.idle.some((entry) => entry.id === g.id), "已收纳的不算闲置");
  assert.ok(!report.idle.some((entry) => entry.id === h.id), "最近穿过的不算闲置");
});

test("价值报告：没有任何价格时不给平均值；买了不到 90 天、没穿过的不算闲置", () => {
  const fresh = item({ createdAt: NOW - 30 * DAY });
  const empty = buildValueReport([fresh], new Map(), TODAY);
  assert.equal(empty.averageCostPerWear, null);
  assert.deepEqual(empty.idle, []);
  assert.deepEqual(buildValueReport([], new Map(), TODAY).best, []);
  const bought = item({ purchaseDate: dayStr(40), createdAt: NOW - 400 * DAY });
  assert.deepEqual(buildValueReport([bought], new Map(), TODAY).idle, [], "以购买日期为准，买了才 40 天");
});

// ---------- 指南：男女装、所有场合都有专门规则 ----------
test("指南：选了男装就不出现裙装公式，选了女装就不出现男装公式；没有别的可选时不会变成空", () => {
  const scene = (code: string) => ({ code, name: code, taboos: [] });
  const base = { wardrobe: [], pieces: [], anchorIds: [] };
  const hasDress = (guide: ReturnType<typeof buildGuide>) => guide.formulas.some((formula) => formula.slots.some((slot) => slot.category === "dress"));
  const male = buildGuide({ ...base, scene: scene("daily_commute"), temperature: 20, prefs: { styles: [], avoidColors: [], gender: "male" } });
  assert.equal(hasDress(male), false);
  const any = buildGuide({ ...base, scene: scene("daily_commute"), temperature: 20 });
  assert.equal(hasDress(any), true, "没选时都显示");
  const hot = (gender: "male" | "female") => buildGuide({ ...base, scene: scene("daily_commute"), temperature: 28, prefs: { styles: [], avoidColors: [], gender } }).formulas.map((formula) => formula.id);
  assert.deepEqual(hot("male"), ["dc-shirt", "dc-tee", "dc-polo"]);
  assert.deepEqual(hot("female"), ["dc-shirt", "dc-dress", "dc-tee"]);
  assert.equal(buildGuide({ ...base, scene: scene("wedding_guest"), temperature: 22, prefs: { styles: [], avoidColors: [], gender: "male" } }).formulas.map((formula) => formula.id).join(), "wd-suit");
  assert.equal(buildGuide({ ...base, scene: scene("pe-none-existing"), temperature: 22, prefs: { styles: [], avoidColors: [], gender: "male" } }).formulas.length >= 1, true);
});

test("指南：种子里的每个场合都有自己的规则，不会都落到“日常通勤”上", async () => {
  const seeds = (await import("../src/db/seeds/scenes.json", { with: { type: "json" } })).default as Array<{ code: string; name: string }>;
  assert.ok(seeds.length >= 16);
  const daily = buildGuide({ scene: { code: "daily_commute", name: "x" }, temperature: 20, wardrobe: [], pieces: [], anchorIds: [] }).silhouette;
  for (const seed of seeds) {
    const guide = buildGuide({ scene: seed, temperature: 20, wardrobe: [], pieces: [], anchorIds: [] });
    assert.ok(guide.formulas.length >= 2, `${seed.code} 至少有 2 条公式`);
    if (seed.code !== "daily_commute") assert.notEqual(guide.silhouette, daily, `${seed.code} 用了通勤的规则`);
    for (const gender of ["male", "female"] as const) {
      const filtered = buildGuide({ scene: seed, temperature: 20, wardrobe: [], pieces: [], anchorIds: [], prefs: { styles: [], avoidColors: [], gender } });
      assert.ok(filtered.formulas.length >= 1, `${seed.code} 选了${gender}后不能没有公式`);
    }
  }
});

// ---------- 自动备份 ----------
test("自动备份：保留最近 N 份；图片只复制新的；数据库里已没有的才从镜像删；一天内不重复做", async () => {
  const dir = await mkdtemp(join(tmpdir(), "chic-backup-"));
  try {
    const databasePath = join(dir, "source.db");
    const sqlite = new Database(databasePath);
    sqlite.exec("create table t(x integer); insert into t values (42); create table upload_asset(file_name text); insert into upload_asset values ('a.jpg'), ('b.jpg')");
    sqlite.close();
    const uploads = join(dir, "uploads");
    await mkdir(uploads);
    for (const name of ["a.jpg", "b.jpg", "a.thumb.jpg", "readme.txt"]) await writeFile(join(uploads, name), name);
    const backupDir = join(dir, "backups");
    const options = { databasePath, uploadDir: uploads, backupDir, keep: 7, minIntervalMs: 0 };
    const setKnownFiles = (names: string[]) => {
      const source = new Database(databasePath);
      source.exec("delete from upload_asset");
      const insert = source.prepare("insert into upload_asset values (?)");
      for (const name of names) insert.run(name);
      source.close();
    };
    let first: Awaited<ReturnType<typeof runAutoBackup>> | undefined;
    for (let day = 0; day < 9; day++) {
      const result = await runAutoBackup({ ...options, now: new Date(Date.UTC(2026, 10, 1 + day, 3)) });
      first ??= result;
    }
    assert.equal(first?.copied, 2);
    const kept = await listAutoBackups(backupDir);
    assert.equal(kept.length, 7);
    assert.ok(kept[0]?.includes("2026-11-03"), "最早的两份被清理，留下 11 月 3 日起的");
    assert.deepEqual((await readdir(join(backupDir, "uploads"))).sort(), ["a.jpg", "b.jpg"], "缩略图和别的文件不备份");
    const copy = new Database(join(backupDir, kept.at(-1) as string), { readonly: true });
    assert.equal((copy.prepare("select x from t").get() as { x: number }).x, 42);
    copy.close();

    await rm(join(uploads, "b.jpg"));
    setKnownFiles(["a.jpg"]);
    const gone = await runAutoBackup({ ...options, now: new Date(Date.UTC(2026, 10, 20)) });
    assert.equal(gone.removedFromMirror, 1);
    assert.deepEqual(await readdir(join(backupDir, "uploads")), ["a.jpg"], "账号删除后，图片也会从镜像里清掉");
    await rm(join(uploads, "a.jpg"));
    await runAutoBackup({ ...options, now: new Date(Date.UTC(2026, 10, 21)) });
    assert.deepEqual(await readdir(join(backupDir, "uploads")), ["a.jpg"], "图片目录里的文件丢了，镜像不能跟着被清空");

    await writeFile(join(uploads, "new.jpg"), "new");
    setKnownFiles(["a.jpg", "new.jpg"]);
    const added = await runAutoBackup({ ...options, now: new Date(Date.UTC(2026, 10, 22)) });
    assert.equal(added.copied, 1);
    assert.ok((await readdir(join(backupDir, "uploads"))).includes("new.jpg"), "备份数据库里有的新图片必须保留");

    await writeFile(join(uploads, "during-backup.jpg"), "new");
    const racing = await runAutoBackup({ ...options, now: new Date(Date.UTC(2026, 10, 23)) });
    assert.equal(racing.copied, 1);
    assert.equal(racing.removedFromMirror, 0, "本轮新复制的文件不能立刻被当成旧孤儿删除");
    await rm(join(uploads, "during-backup.jpg"));
    const cleaned = await runAutoBackup({ ...options, now: new Date(Date.UTC(2026, 10, 24)) });
    assert.equal(cleaned.removedFromMirror, 1, "下一轮确认没有数据库记录后才清理");

    const skipped = await runAutoBackup({ ...options, minIntervalMs: 20 * 3_600_000, now: new Date() });
    assert.equal(skipped.skipped, true);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// ---------- 接口 ----------
const origin = "http://localhost:5173";
let directory: string;
let uploadsDir: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");
let schema: typeof import("../src/db/schema.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-lifecycle-"));
  uploadsDir = join(directory, "uploads");
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-lifecycle-tests-only-0123456789";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = uploadsDir;
  process.env.GUEST_RATE_MAX = "1000";
  process.env.WRITE_RATE_MAX = "1000";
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

interface Init { method?: string; bearer?: string; json?: unknown; raw?: Buffer; type?: string; noOrigin?: boolean }
async function call(path: string, init: Init = {}) {
  const headers: Record<string, string> = {};
  if (init.method && init.method !== "GET" && !init.noOrigin) headers.Origin = origin;
  if (init.bearer) headers.Authorization = `Bearer ${init.bearer}`;
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  if (init.raw) headers["Content-Type"] = init.type ?? "image/png";
  const body = init.raw ? new Uint8Array(init.raw) : init.json !== undefined ? JSON.stringify(init.json) : undefined;
  const response = await fetch(`${baseUrl}${path}`, { method: init.method ?? "GET", headers, body });
  const text = await response.text();
  let parsed: any;
  try { parsed = JSON.parse(text); } catch { parsed = undefined; }
  return { status: response.status, body: parsed, text };
}
async function wechatUser(device: string): Promise<{ token: string; id: string }> {
  const login = await call("/api/v1/auth/wechat", { method: "POST", json: { code: "c", deviceId: device } });
  assert.equal(login.status, 200, login.text);
  return { token: login.body.data.token, id: login.body.data.user.id };
}
const png = () => sharp({ create: { width: 64, height: 64, channels: 3, background: "#ffffff" } }).png().toBuffer();

test("内容安全（接口）：有风险的文字和图片被拒绝；检测服务出错时放行；没有微信身份的账号不检测", async () => {
  const { useContentChecker } = await import("../src/lib/content-check.js");
  let textCalls = 0;
  let mode: "pass" | "risky" | "error" = "pass";
  useContentChecker({
    text: async ({ content }) => { textCalls++; return content.includes("违规") ? "risky" : mode === "error" ? "error" : "pass"; },
    image: async () => (mode === "risky" ? "risky" : "pass"),
  });
  try {
    const { token } = await wechatUser("device-safe-0001");
    const risky = "内容可能包含不适合展示的信息，请修改后重试";
    // 搭配要求至少 1 件衣物，所以先建一件正常的；正常的内容当然能通过
    const good = await call("/api/v1/wardrobe/items", { method: "POST", bearer: token, json: { category: "top", subCategory: "衬衫", brand: "无印良品" } });
    assert.equal(good.status, 201, good.text);
    const outfit = await call("/api/v1/outfits", { method: "POST", bearer: token, json: { name: "违规的名字", itemIds: [good.body.data.id] } });
    assert.equal(outfit.status, 400, outfit.text);
    assert.equal(outfit.body.message, risky);
    const item = await call("/api/v1/wardrobe/items", { method: "POST", bearer: token, json: { category: "top", subCategory: "衬衫", brand: "违规品牌" } });
    assert.equal(item.status, 400, item.text);
    const patch = await call(`/api/v1/wardrobe/items/${good.body.data.id}`, { method: "PATCH", bearer: token, json: { material: "违规面料" } });
    assert.equal(patch.status, 400);
    const plan = await call("/api/v1/plans", { method: "POST", bearer: token, json: { date: "2026-12-01", title: "违规日程" } });
    assert.equal(plan.status, 400);
    assert.equal((await call("/api/v1/plans", { method: "POST", bearer: token, json: { date: "2026-12-01", title: "客户会议" } })).status, 201);

    mode = "error";
    assert.equal((await call("/api/v1/plans", { method: "POST", bearer: token, json: { date: "2026-12-02", title: "检测服务出错也不拦用户" } })).status, 201);

    const before = (await readdir(uploadsDir).catch(() => [])).length;
    mode = "risky";
    const bad = await call("/api/v1/assets", { method: "POST", bearer: token, raw: await png() });
    assert.equal(bad.status, 400, bad.text);
    assert.equal(bad.body.message, risky);
    assert.equal((await readdir(uploadsDir).catch(() => [])).length, before, "有风险的图片不落盘");
    assert.equal(database.db.select().from(schema.uploadAsset).all().length, 0);
    mode = "pass";
    assert.equal((await call("/api/v1/assets", { method: "POST", bearer: token, raw: await png() })).status, 201);

    const guest = await fetch(`${baseUrl}/api/v1/auth/guest`, { method: "POST" });
    const cookie = guest.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    const callsBefore = textCalls;
    const noOpenid = await fetch(`${baseUrl}/api/v1/plans`, { method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ date: "2026-12-03", title: "违规日程" }) });
    assert.equal(noOpenid.status, 201, "没有 openid 无法做文字检测，这是已知限制");
    assert.equal(textCalls, callsBefore);
  } finally { useContentChecker(undefined); }
});

test("偏好里的穿搭类型：默认 any；不传就保持原来的；只能是 female / male / any", async () => {
  const { token } = await wechatUser("device-gender-0002");
  assert.equal((await call("/api/v1/prefs", { bearer: token })).body.data.gender, "any");
  const put = (json: unknown) => call("/api/v1/prefs", { method: "PUT", bearer: token, json });
  assert.equal((await put({ scenes: [], styles: [], avoidColors: [], gender: "male" })).body.data.gender, "male");
  assert.equal((await put({ scenes: [], styles: ["简约"], avoidColors: [] })).body.data.gender, "male", "没传就不改");
  assert.equal((await put({ scenes: [], styles: [], avoidColors: [], gender: "other" })).status, 400);
  const guide = await call("/api/v1/guide", { method: "POST", bearer: token, json: { sceneCode: "daily_commute", temperature: 20 } });
  assert.ok(guide.body.data.formulas.every((formula: { slots: Array<{ category: string }> }) => !formula.slots.some((slot) => slot.category === "dress")), "选了男装，接口也不给裙装公式");
});

test("价值接口：登录后能取到；价格、穿着次数和闲置清单都对", async () => {
  const { token, id } = await wechatUser("device-value-0003");
  const add = async (json: Record<string, unknown>) => (await call("/api/v1/wardrobe/items", { method: "POST", bearer: token, json })).body.data as { id: number };
  const shirt = await add({ category: "top", subCategory: "衬衫", purchasePrice: 200 });
  await add({ category: "bottom", subCategory: "西裤", purchasePrice: 500, purchaseDate: "2025-01-01" });
  await add({ category: "shoes", subCategory: "皮鞋" });
  const today = dateInShanghai();
  for (const date of [addDays(today, -3), addDays(today, -2), addDays(today, -1)]) assert.equal((await call("/api/v1/wear", { method: "POST", bearer: token, json: { itemIds: [shirt.id], date } })).status, 201);
  const report = (await call("/api/v1/insights/value", { bearer: token })).body.data;
  assert.deepEqual([report.priced, report.unpriced, report.totalSpent, report.totalWears], [2, 1, 700, 3]);
  assert.deepEqual(report.best.map((entry: { name: string }) => entry.name), ["衬衫"]);
  assert.equal(report.best[0].costPerWear, 66.7);
  assert.ok(report.idle.some((entry: { name: string; neverWorn: boolean }) => entry.name === "西裤" && entry.neverWorn), "买了一年多一次没穿的西裤是闲置");
  assert.equal((await call("/api/v1/insights/value")).status, 401);
  void id;
});

test("导出：只含本人数据，没有账号凭证；要登录", async () => {
  const a = await wechatUser("device-export-0004");
  const b = await wechatUser("device-export-0005");
  await call("/api/v1/wardrobe/items", { method: "POST", bearer: a.token, json: { category: "top", subCategory: "衬衫", colorName: "白色" } });
  await call("/api/v1/wardrobe/items", { method: "POST", bearer: b.token, json: { category: "top", subCategory: "别人的外套" } });
  assert.equal((await call("/api/v1/account/export")).status, 401);
  const data = (await call("/api/v1/account/export", { bearer: a.token })).body.data;
  assert.equal(data.counts.items, 1);
  assert.equal(data.clothingItems[0].subCategory, "衬衫");
  assert.ok(!JSON.stringify(data).includes("别人的外套"));
  const text = JSON.stringify(data);
  for (const forbidden of ["userId", "wx_", "password", "accessToken", "openid"]) assert.ok(!text.includes(forbidden), `导出里不该出现 ${forbidden}`);
  assert.equal(data.user.id, a.id);
});

test("注销账号：必须带确认文字和可信来源；删除后数据、图片文件、登录令牌都没了，别人不受影响", async () => {
  const a = await wechatUser("device-delete-0006");
  const b = await wechatUser("device-delete-0007");
  await call("/api/v1/wardrobe/items", { method: "POST", bearer: a.token, json: { category: "top", subCategory: "衬衫" } });
  await call("/api/v1/prefs", { method: "PUT", bearer: a.token, json: { scenes: [], styles: ["简约"], avoidColors: [] } });
  const kept = await call("/api/v1/wardrobe/items", { method: "POST", bearer: b.token, json: { category: "top", subCategory: "留下的衬衫" } });
  assert.equal(kept.status, 201);
  const uploaded = await call("/api/v1/assets", { method: "POST", bearer: a.token, raw: await png() });
  assert.equal(uploaded.status, 201, uploaded.text);
  const fileName = `${uploaded.body.data.id}.jpg`;
  await stat(join(uploadsDir, fileName));

  assert.equal((await call("/api/v1/account", { method: "DELETE", bearer: a.token, json: { confirm: "删除账号" }, noOrigin: true })).status, 403);
  assert.equal((await call("/api/v1/account", { method: "DELETE", bearer: a.token, json: { confirm: "确认" } })).status, 400);
  assert.equal((await call("/api/v1/account", { method: "DELETE", bearer: a.token, json: {} })).status, 400);
  assert.equal((await call("/api/v1/account/export", { bearer: a.token })).status, 200, "确认文字不对时账号还在");

  const done = await call("/api/v1/account", { method: "DELETE", bearer: a.token, json: { confirm: "删除账号" } });
  assert.equal(done.status, 200, done.text);
  assert.deepEqual([done.body.data.deleted, done.body.data.files, done.body.data.filesFailed], [true, 1, 0]);
  assert.equal((await call("/api/v1/auth/me", { bearer: a.token })).status, 401, "令牌随账号一起没了");
  await assert.rejects(stat(join(uploadsDir, fileName)), "图片文件被删除");
  await assert.rejects(stat(join(uploadsDir, fileName.replace(".jpg", ".thumb.jpg"))), "缩略图也被删除");
  const owned = [
    database.db.select().from(schema.clothingItem).all(), database.db.select().from(schema.userPref).all(), database.db.select().from(schema.uploadAsset).all(),
    database.db.select().from(schema.session).all(), database.db.select().from(schema.account).all(),
  ];
  for (const rows of owned) assert.ok(!rows.some((row) => row.userId === a.id), "名下数据全部级联删除");
  assert.equal(database.db.select().from(schema.user).where(eq(schema.user.id, a.id)).get(), undefined);
  assert.equal((await call("/api/v1/wardrobe/items", { bearer: b.token })).body.data.total, 1, "别人的数据不受影响");
});

test("久未使用的游客账号会被清掉（含图片），最近用过的、正式账号不动", async () => {
  const { purgeStaleGuests } = await import("../src/lib/housekeeping.js");
  const now = Date.now();
  const make = (name: string, anonymous: boolean, createdAgo: number, sessionExpiredAgo: number | null) => {
    const id = randomUUID();
    database.db.insert(schema.user).values({ id, name, email: `${id}@x.test`, emailVerified: false, isAnonymous: anonymous, createdAt: new Date(now - createdAgo * DAY), updatedAt: new Date(now - createdAgo * DAY) }).run();
    if (sessionExpiredAgo !== null) {
      database.db.insert(schema.session).values({ id: randomUUID(), token: randomUUID(), userId: id, expiresAt: new Date(now - sessionExpiredAgo * DAY), createdAt: new Date(now - 90 * DAY), updatedAt: new Date(now - 90 * DAY) }).run();
    }
    return id;
  };
  const stale = make("过期游客", true, 200, 60);
  const neverLoggedIn = make("没有会话的旧游客", true, 100, null);
  const recent = make("最近的游客", true, 200, 5);
  const fresh = make("刚创建的游客", true, 1, null);
  const regular = make("老用户", false, 400, 200);
  await mkdir(uploadsDir, { recursive: true });
  database.db.insert(schema.uploadAsset).values({ id: "stale-asset", userId: stale, fileName: "stale-asset.jpg", mimeType: "image/jpeg", byteSize: 1, width: 1, height: 1 }).run();
  await writeFile(join(uploadsDir, "stale-asset.jpg"), "x");
  assert.equal(await purgeStaleGuests(now), 2);
  const exists = (id: string) => !!database.db.select().from(schema.user).where(eq(schema.user.id, id)).get();
  assert.deepEqual([stale, neverLoggedIn, recent, fresh, regular].map(exists), [false, false, true, true, true]);
  await assert.rejects(stat(join(uploadsDir, "stale-asset.jpg")), "游客的图片文件一并删除");
  assert.equal(await purgeStaleGuests(now), 0, "再跑一次没有可清的了");
});
