import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

// 独立进程 + 独立临时库：示例衣橱的导入/重复导入/清除，以及新增场合、体检门槛。
const origin = "http://localhost:5173";
let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-sample-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-sample-0123456789abcdef";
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
  await new Promise<void>((resolve) => appServer.once("listening", resolve));
  const address = appServer.address();
  if (!address || typeof address === "string") throw new Error("No test address");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (appServer) await new Promise<void>((resolve, reject) => appServer.close((error) => error ? reject(error) : resolve()));
  database?.closeDatabase();
  if (directory) await rm(directory, { recursive: true, force: true });
});

type Init = { method?: string; cookie?: string; json?: unknown; origin?: boolean };
async function call(path: string, init: Init = {}) {
  const headers: Record<string, string> = {};
  if (init.origin !== false && init.method && init.method !== "GET") headers.Origin = origin;
  if (init.cookie) headers.Cookie = init.cookie;
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, { method: init.method ?? "GET", headers, body: init.json !== undefined ? JSON.stringify(init.json) : undefined });
  const text = await response.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = undefined; }
  return { status: response.status, body, text, cookies: response.headers.getSetCookie() };
}
const cookieOf = (cookies: string[]) => cookies.map((value) => value.split(";", 1)[0]).join("; ");
async function guest() {
  const result = await call("/api/v1/auth/guest", { method: "POST", origin: false });
  assert.equal(result.status, 200, result.text);
  return cookieOf(result.cookies);
}

test("示例衣橱：导入、重复导入不重复、男装没有裙装、清除时被搭配用到的只归档", async () => {
  const cookie = await guest();
  const first = await call("/api/v1/starter/sample", { method: "POST", cookie, json: { gender: "any" } });
  assert.equal(first.status, 201, first.text);
  assert.ok(first.body.data.created.length >= 15, "至少导入 15 件");
  assert.equal(first.body.data.skipped, 0);

  const list = await call("/api/v1/wardrobe/items?pageSize=50", { cookie });
  assert.equal(list.status, 200, list.text);
  const items = list.body.data.items as Array<{ id: number; category: string; styleTags: string[] }>;
  assert.equal(items.length, first.body.data.created.length);
  assert.ok(items.every((item) => item.styleTags.includes("示例")));
  assert.ok(items.some((item) => item.category === "dress"));

  const again = await call("/api/v1/starter/sample", { method: "POST", cookie, json: { gender: "any" } });
  assert.equal(again.status, 201, again.text);
  assert.equal(again.body.data.created.length, 0, "再导入一次不会重复");
  assert.equal(again.body.data.skipped, first.body.data.created.length);

  // 用一件示例衣物建一套搭配，清除时这件应当被归档而不是删掉
  const used = items.find((item) => item.category === "top") as { id: number };
  const outfit = await call("/api/v1/outfits", { method: "POST", cookie, json: { name: "示例搭配", itemIds: [used.id] } });
  assert.equal(outfit.status, 201, outfit.text);

  const cleared = await call("/api/v1/starter/sample", { method: "DELETE", cookie });
  assert.equal(cleared.status, 200, cleared.text);
  assert.equal(cleared.body.data.archived, 1);
  assert.equal(cleared.body.data.removed, items.length - 1);

  const rest = await call("/api/v1/wardrobe/items?pageSize=50", { cookie });
  assert.equal(rest.body.data.items.length, 0, "在用的示例衣物都没了");
  const archived = await call("/api/v1/wardrobe/items?status=archived", { cookie });
  assert.equal(archived.body.data.items.length, 1);

  // 另一个人：男装不含裙装
  const other = await guest();
  const male = await call("/api/v1/starter/sample", { method: "POST", cookie: other, json: { gender: "male" } });
  assert.equal(male.status, 201, male.text);
  const maleItems = (await call("/api/v1/wardrobe/items?pageSize=50", { cookie: other })).body.data.items as Array<{ category: string; subCategory: string }>;
  assert.ok(maleItems.length >= 15);
  assert.ok(maleItems.every((item) => item.category !== "dress" && item.subCategory !== "半裙"));
});

test("示例衣橱：用户补了照片的当作自己的衣服，清除时保留", async () => {
  const cookie = await guest();
  await call("/api/v1/starter/sample", { method: "POST", cookie, json: {} });
  const items = (await call("/api/v1/wardrobe/items?pageSize=50", { cookie })).body.data.items as Array<{ id: number }>;
  const { db } = database;
  const { clothingItem } = await import("../src/db/schema.js");
  const { eq } = await import("drizzle-orm");
  const kept = items[0] as { id: number };
  db.update(clothingItem).set({ imageUrl: "/api/v1/assets/test-photo" }).where(eq(clothingItem.id, kept.id)).run();
  const cleared = await call("/api/v1/starter/sample", { method: "DELETE", cookie });
  assert.equal(cleared.status, 200, cleared.text);
  assert.equal(cleared.body.data.removed, items.length - 1);
  const rest = (await call("/api/v1/wardrobe/items?pageSize=50", { cookie })).body.data.items as Array<{ id: number }>;
  assert.deepEqual(rest.map((item) => item.id), [kept.id]);
});

test("体检：只有 1 件衣物也能出报告和缺口建议", async () => {
  const cookie = await guest();
  const added = await call("/api/v1/wardrobe/items", { method: "POST", cookie, json: { category: "top", subCategory: "T恤", colorName: "白色" } });
  assert.equal(added.status, 201, added.text);
  const health = await call("/api/v1/insights/health", { cookie });
  assert.equal(health.status, 200, health.text);
  assert.equal(health.body.data.total, 1);
  assert.ok(health.body.data.score > 0, "1 件也有评分");
  assert.ok(health.body.data.gaps.length > 0, "给出缺口建议");
});

test("场合：新增后至少 40 个，名称不重复，每个都有穿搭公式和独立的轮廓规则", async () => {
  const cookie = await guest();
  const list = await call("/api/v1/scenes", { cookie });
  assert.equal(list.status, 200, list.text);
  const scenes = list.body.data as Array<{ code: string; name: string; category: string }>;
  assert.ok(scenes.length >= 40, `只有 ${scenes.length} 个场合`);
  assert.equal(new Set(scenes.map((scene) => scene.name)).size, scenes.length, "名称不能重复");
  assert.equal(new Set(scenes.map((scene) => scene.code)).size, scenes.length);
  // 指南接口有限流，这里直接调用纯函数核对每个场合
  const { buildGuide } = await import("../src/services/guide.js");
  const silhouettes = new Set<string>();
  for (const entry of scenes) {
    const result = buildGuide({ scene: { code: entry.code, name: entry.name }, temperature: 20, wardrobe: [], pieces: [], anchorIds: [] });
    assert.ok(result.formulas.length >= 2, `${entry.code} 公式不足`);
    silhouettes.add(result.silhouette);
  }
  assert.ok(silhouettes.size >= scenes.length - 1, "每个场合都有自己的轮廓规则");
});

test("场合：启动时只补缺的，已有的（包括被手动改过的）不覆盖", async () => {
  const { seedMissingScenes } = await import("../src/db/seed-scenes.js");
  const { scene } = await import("../src/db/schema.js");
  const { eq } = await import("drizzle-orm");
  const { db } = database;
  assert.equal(seedMissingScenes(), 0, "都已经在库里，不应再写");
  db.update(scene).set({ name: "我改过的名字" }).where(eq(scene.code, "daily_commute")).run();
  db.delete(scene).where(eq(scene.code, "rainy_day")).run();
  assert.equal(seedMissingScenes(), 1, "只补回被删掉的那一个");
  const renamed = db.select().from(scene).where(eq(scene.code, "daily_commute")).get();
  assert.equal(renamed?.name, "我改过的名字");
  assert.ok(db.select().from(scene).where(eq(scene.code, "rainy_day")).get());
});

test("衣橱：按“穿得最少”排序，从没穿过的在最前，同样多的先买的在前", async () => {
  const cookie = await guest();
  const ids: number[] = [];
  for (const subCategory of ["衬衫", "T恤", "牛仔裤"]) {
    const added = await call("/api/v1/wardrobe/items", { method: "POST", cookie, json: { category: "top", subCategory, colorName: subCategory === "牛仔裤" ? "蓝色" : "白色" } });
    assert.equal(added.status, 201, added.text);
    ids.push(added.body.data.id);
  }
  const { db } = database;
  const { clothingItem } = await import("../src/db/schema.js");
  const { eq } = await import("drizzle-orm");
  db.update(clothingItem).set({ wearCount: 5 }).where(eq(clothingItem.id, ids[0] as number)).run();
  db.update(clothingItem).set({ wearCount: 1 }).where(eq(clothingItem.id, ids[2] as number)).run();
  const listed = await call("/api/v1/wardrobe/items?sort=least", { cookie });
  assert.equal(listed.status, 200, listed.text);
  assert.deepEqual(listed.body.data.items.map((item: { id: number }) => item.id), [ids[1], ids[2], ids[0]]);
  const bad = await call("/api/v1/wardrobe/items?sort=nonsense", { cookie });
  assert.equal(bad.status, 400);
});
