import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import Database from "better-sqlite3";
import { asc, eq } from "drizzle-orm";
import { buildSnapshot, snapshotChanged } from "../src/services/outfits.js";

// 独立进程 + 独立临时库：覆盖搭配关联表（位置、快照、级联）、一件多搭、引用检查和旧数据回填。
const origin = "http://localhost:5173";
let directory: string;
let databasePath: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-outfit-items-"));
  databasePath = join(directory, "test.db");
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = databasePath;
  process.env.BETTER_AUTH_SECRET = "test-secret-for-outfit-items-0123456789abcdef";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = join(directory, "uploads");
  process.env.GUEST_RATE_MAX = "1000";
  process.env.WRITE_RATE_MAX = "1000";
  await import("../src/db/migrate.js");
  database = await import("../src/db/index.js");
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

async function call(path: string, init: { method?: string; cookie?: string; json?: unknown; origin?: boolean } = {}) {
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
async function guest(): Promise<string> {
  const result = await call("/api/v1/auth/guest", { method: "POST", origin: false });
  assert.equal(result.status, 200, result.text);
  return result.cookies.map((value) => value.split(";", 1)[0]).join("; ");
}
const relationRows = (outfitId: number) => database.db.select().from(database.schema.outfitItem)
  .where(eq(database.schema.outfitItem.outfitId, outfitId)).orderBy(asc(database.schema.outfitItem.position)).all();

test("快照：只记录可见字段，空字符串与 null 视为相同", () => {
  const base = { category: "top", subCategory: "衬衫", colorName: "白色", colorHex: null, material: null, brand: "", imageUrl: null, thumbUrl: null };
  const snapshot = buildSnapshot(base);
  assert.equal(snapshot.brand, null, "空字符串归一成 null");
  assert.equal(snapshotChanged(snapshot, base), false);
  assert.equal(snapshotChanged(snapshot, { ...base, brand: null, material: "" }), false);
  assert.equal(snapshotChanged(snapshot, { ...base, colorName: "蓝色" }), true);
  assert.equal(snapshotChanged(snapshot, { ...base, thumbUrl: "/api/v1/assets/x" }), false, "缩略图地址变化不算修改");
  assert.equal(snapshotChanged(snapshot, { ...base, category: "outerwear" }), true);
});

test("搭配关联表：位置、快照、替换单品、级联删除、一件多搭、引用检查", async () => {
  const cookie = await guest();
  const makeItem = async (json: Record<string, unknown>) => {
    const result = await call("/api/v1/wardrobe/items", { method: "POST", cookie, json });
    assert.equal(result.status, 201, result.text);
    return result.body.data as { id: number };
  };
  const shirt = await makeItem({ category: "top", subCategory: "衬衫", colorName: "白色" });
  const pants = await makeItem({ category: "bottom", subCategory: "西裤", colorName: "黑色" });
  const shoes = await makeItem({ category: "shoes", subCategory: "皮鞋" });

  // 创建：按传入顺序记录位置和快照；响应里 itemIds 顺序不变
  const created = await call("/api/v1/outfits", { method: "POST", cookie, json: { name: "通勤", itemIds: [pants.id, shirt.id] } });
  assert.equal(created.status, 201, created.text);
  const first = created.body.data;
  assert.deepEqual(first.itemIds, [pants.id, shirt.id]);
  assert.deepEqual(first.items.map((entry: { itemId: number; position: number }) => [entry.itemId, entry.position]), [[pants.id, 0], [shirt.id, 1]]);
  assert.equal(first.items[0].snapshot.subCategory, "西裤");
  assert.equal(first.items[0].changed, false);
  assert.equal(relationRows(first.id).length, 2);

  // 衣物后来被修改：快照保留当时的样子，并标出「已修改」
  const edited = await call(`/api/v1/wardrobe/items/${shirt.id}`, { method: "PATCH", cookie, json: { colorName: "蓝色" } });
  assert.equal(edited.status, 200, edited.text);
  const afterEdit = (await call(`/api/v1/outfits/${first.id}`, { cookie })).body.data;
  const shirtEntry = afterEdit.items.find((entry: { itemId: number }) => entry.itemId === shirt.id);
  assert.equal(shirtEntry.snapshot.colorName, "白色");
  assert.equal(shirtEntry.changed, true);
  assert.equal(afterEdit.items.find((entry: { itemId: number }) => entry.itemId === pants.id).changed, false);

  // 替换单品：留下的保留旧快照、更新位置；移除的消失；新增的记录当前快照
  const replaced = await call(`/api/v1/outfits/${first.id}`, { method: "PATCH", cookie, json: { itemIds: [shirt.id, shoes.id] } });
  assert.equal(replaced.status, 200, replaced.text);
  assert.deepEqual(replaced.body.data.itemIds, [shirt.id, shoes.id]);
  const rows = relationRows(first.id);
  assert.deepEqual(rows.map((row) => [row.itemId, row.position]), [[shirt.id, 0], [shoes.id, 1]]);
  assert.equal(rows[0].snapshot.colorName, "白色", "留下的单品不应被刷新快照");
  assert.equal(rows[1].snapshot.subCategory, "皮鞋");

  // 只改名字：不动单品，也不会重新校验未改动的字段
  const renamed = await call(`/api/v1/outfits/${first.id}`, { method: "PATCH", cookie, json: { name: "周一通勤" } });
  assert.equal(renamed.status, 200, renamed.text);
  assert.equal(relationRows(first.id).length, 2);
  assert.equal((await call(`/api/v1/outfits/${first.id}`, { method: "PATCH", cookie, json: { sceneId: null } })).status, 200, "sceneId 传 null 表示取消场景");

  // 一件多搭 + 数量 + 还没搭配过
  const second = await call("/api/v1/outfits", { method: "POST", cookie, json: { name: "周末", itemIds: [shirt.id] } });
  assert.equal(second.status, 201, second.text);
  const usedIn = await call(`/api/v1/wardrobe/items/${shirt.id}/outfits`, { cookie });
  assert.equal(usedIn.body.data.total, 2);
  assert.deepEqual(usedIn.body.data.outfits.map((value: { name: string }) => value.name), ["周末", "周一通勤"], "最新的搭配在前");
  assert.equal((await call(`/api/v1/wardrobe/items/${pants.id}/outfits`, { cookie })).body.data.total, 0);

  const listing = await call("/api/v1/wardrobe/items", { cookie });
  const counts = Object.fromEntries(listing.body.data.items.map((entry: { id: number; outfitCount: number }) => [entry.id, entry.outfitCount]));
  assert.deepEqual(counts, { [shirt.id]: 2, [pants.id]: 0, [shoes.id]: 1 });
  const unused = await call("/api/v1/wardrobe/items?unused=true", { cookie });
  assert.deepEqual(unused.body.data.items.map((entry: { id: number }) => entry.id), [pants.id]);
  assert.equal((await call("/api/v1/wardrobe/items/facets", { cookie })).body.data.unused, 1);

  // 搭配列表：最新在前，且带单品明细
  const outfitList = await call("/api/v1/outfits", { cookie });
  assert.deepEqual(outfitList.body.data.items.map((entry: { name: string }) => entry.name), ["周末", "周一通勤"]);
  assert.equal(outfitList.body.data.items[0].items.length, 1);

  // 引用检查走关联表：被搭配使用的不能归档，没被使用的可以
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt.id}`, { method: "DELETE", cookie })).status, 409);
  assert.equal((await call(`/api/v1/wardrobe/items/${pants.id}`, { method: "DELETE", cookie })).status, 200);
  // 归档后单品不能再加入新搭配
  assert.equal((await call("/api/v1/outfits", { method: "POST", cookie, json: { itemIds: [pants.id] } })).status, 404);

  // 删除搭配：关联行级联删除，单品随之可以归档
  assert.equal((await call(`/api/v1/outfits/${second.body.data.id}`, { method: "DELETE", cookie })).status, 200);
  assert.equal(relationRows(second.body.data.id).length, 0);
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt.id}/outfits`, { cookie })).body.data.total, 1);
  assert.equal((await call(`/api/v1/outfits/${first.id}`, { method: "DELETE", cookie })).status, 200);
  assert.equal(relationRows(first.id).length, 0);
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt.id}`, { method: "DELETE", cookie })).status, 200);
  // 已归档的衣物仍可查「出现在哪些搭配」
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt.id}/outfits`, { cookie })).status, 200);

  // 隔离与参数校验
  const stranger = await guest();
  assert.equal((await call(`/api/v1/wardrobe/items/${shoes.id}/outfits`, { cookie: stranger })).status, 404);
  assert.equal((await call("/api/v1/outfits", { method: "POST", cookie: stranger, json: { itemIds: [shoes.id] } })).status, 404);
  assert.equal((await call("/api/v1/outfits", { method: "POST", cookie, json: { itemIds: [shoes.id, shoes.id] } })).status, 400);
  assert.equal((await call("/api/v1/wardrobe/items?unused=maybe", { cookie })).status, 400);
});

test("迁移 0003 会把旧搭配的 item_ids 回填进关联表，重复执行不产生重复行", async () => {
  const cookie = await guest();
  const makeItem = async (json: Record<string, unknown>) => (await call("/api/v1/wardrobe/items", { method: "POST", cookie, json })).body.data as { id: number; userId: string };
  const top = await makeItem({ category: "top", subCategory: "针织衫", colorName: "米白", brand: "Muji" });
  const skirt = await makeItem({ category: "bottom", subCategory: "半身裙" });
  // 模拟旧版本写入：只有 JSON 列，没有关联行；其中一个 id 对应的衣物并不存在
  const legacy = database.db.insert(database.schema.outfit).values({ userId: top.userId, name: "旧搭配", itemIds: [top.id, 999_999, skirt.id] }).returning().get();
  assert.equal(relationRows(legacy.id).length, 0);

  const sqlText = await readFile(resolve("src/db/migrations/0003_outfit_item.sql"), "utf8");
  const raw = new Database(databasePath);
  try {
    raw.exec(sqlText);
    const filled = relationRows(legacy.id);
    assert.deepEqual(filled.map((row) => [row.itemId, row.position]), [[top.id, 0], [skirt.id, 2]], "不存在的衣物被跳过，其余保持原来的位置");
    assert.equal(filled[0].snapshot.colorName, "米白");
    assert.equal(filled[0].snapshot.brand, "Muji");
    raw.exec(sqlText);
    assert.equal(relationRows(legacy.id).length, 2, "重复执行不应产生重复行");
  } finally { raw.close(); }

  // 回填后的旧搭配会被正常识别为引用
  assert.equal((await call(`/api/v1/wardrobe/items/${top.id}`, { method: "DELETE", cookie })).status, 409);
});
