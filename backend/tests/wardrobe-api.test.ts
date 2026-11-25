import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

// 独立进程 + 独立临时库：覆盖衣橱的筛选/搜索/排序/统计/重复提示/归档恢复删除/批量。
const origin = "http://localhost:5173";
let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-wardrobe-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-wardrobe-0123456789abcdef";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = join(directory, "uploads");
  process.env.GUEST_RATE_MAX = "1000";
  process.env.WRITE_RATE_MAX = "1000";
  await import("../src/db/migrate.js");
  database = await import("../src/db/index.js");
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

type Init = { method?: string; cookie?: string; json?: unknown; raw?: Buffer; contentType?: string; origin?: boolean };
async function call(path: string, init: Init = {}) {
  const headers: Record<string, string> = {};
  if (init.origin !== false && init.method && init.method !== "GET") headers.Origin = origin;
  if (init.cookie) headers.Cookie = init.cookie;
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  if (init.raw) headers["Content-Type"] = init.contentType ?? "image/png";
  const response = await fetch(`${baseUrl}${path}`, { method: init.method ?? "GET", headers, body: init.raw ?? (init.json !== undefined ? JSON.stringify(init.json) : undefined) });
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
const pixelPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADklEQVQImWP4DwYMEAoAU7oL9W/sIDEAAAAASUVORK5CYII=", "base64");

test("衣橱：筛选、多关键词搜索、排序、统计、重复提示、归档/恢复/永久删除、批量", async () => {
  const cookie = await guest();
  const create = async (json: Record<string, unknown>) => {
    const result = await call("/api/v1/wardrobe/items", { method: "POST", cookie, json });
    assert.equal(result.status, 201, result.text);
    return result.body.data as { id: number };
  };
  const list = async (query = "") => {
    const result = await call(`/api/v1/wardrobe/items${query ? `?${query}` : ""}`, { cookie });
    assert.equal(result.status, 200, result.text);
    return { ids: result.body.data.items.map((value: { id: number }) => value.id) as number[], total: result.body.data.total as number };
  };

  const shirt = await create({ category: "top", subCategory: "衬衫", colorName: "白色", seasons: ["autumn", "spring"], brand: "Uniqlo", styleTags: ["简约"] });
  const knit = await create({ category: "top", subCategory: "针织衫", colorName: "米白", seasons: ["winter"], brand: "Muji", styleTags: ["简约", "通勤"] });
  const pants = await create({ category: "bottom", subCategory: "西裤", colorName: "黑色", seasons: ["autumn", "winter"], brand: "Uniqlo" });
  const sneaker = await create({ category: "shoes", subCategory: "小白鞋", colorName: "白", seasons: ["spring", "summer"] });
  const coat = await create({ category: "outerwear", subCategory: "风衣", colorName: "卡其色", seasons: ["spring", "autumn"] });

  // 排序：默认最新在前
  assert.deepEqual((await list()).ids, [coat.id, sneaker.id, pants.id, knit.id, shirt.id]);
  assert.deepEqual((await list("sort=oldest")).ids, [shirt.id, knit.id, pants.id, sneaker.id, coat.id]);
  const byName = await call("/api/v1/wardrobe/items?sort=name", { cookie });
  const names: string[] = byName.body.data.items.map((value: { subCategory: string }) => value.subCategory);
  assert.deepEqual(names, [...names].sort());

  // 按部位（上下身）、类别、季节
  assert.equal((await list("group=upper")).total, 3);
  assert.deepEqual((await list("group=lower")).ids, [pants.id]);
  assert.deepEqual((await list("group=shoes")).ids, [sneaker.id]);
  assert.equal((await list("group=accessory")).total, 0);
  assert.equal((await list("category=top&group=upper")).total, 2);
  assert.deepEqual((await list("season=winter")).ids, [pants.id, knit.id]);

  // 多关键词搜索：空格表示「并且」；类别名、季节名可直接搜
  assert.equal((await list(`q=${encodeURIComponent("白")}`)).total, 3);
  assert.deepEqual((await list(`q=${encodeURIComponent("白 衬衫")}`)).ids, [shirt.id]);
  assert.deepEqual((await list(`q=${encodeURIComponent("鞋")}`)).ids, [sneaker.id]);
  assert.equal((await list(`q=${encodeURIComponent("春")}`)).total, 3);
  assert.equal((await list(`q=${encodeURIComponent("上衣")}`)).total, 2);
  assert.equal((await list("q=uniqlo")).total, 2);
  assert.equal((await list("q=_")).total, 0, "下划线按字面匹配");

  // 颜色/风格/品牌筛选
  assert.deepEqual((await list(`color=${encodeURIComponent("白色")}`)).ids, [sneaker.id, shirt.id]);
  assert.deepEqual((await list(`color=${encodeURIComponent("卡其")}`)).ids, [coat.id]);
  assert.equal((await list(`style=${encodeURIComponent("简约")}`)).total, 2);
  assert.equal((await list("brand=UNIQLO")).total, 2);
  assert.equal((await call("/api/v1/wardrobe/items?foo=1", { cookie })).status, 400, "未知参数应被拒绝");

  // 统计
  const facets = (await call("/api/v1/wardrobe/items/facets", { cookie })).body.data;
  assert.equal(facets.total, 5);
  assert.equal(facets.archived, 0);
  assert.equal(facets.categories.top, 2);
  assert.equal(facets.groups.upper, 3);
  assert.equal(facets.seasons.autumn, 3);
  assert.equal(facets.colors[0].count, 2);
  assert.equal(facets.brands[0].count, 2);
  assert.deepEqual(facets.styles[0], { name: "简约", count: 2 });

  // 重复提示
  const probe = (query: string) => call(`/api/v1/wardrobe/items/duplicates?${query}`, { cookie });
  const same = await probe(`category=top&subCategory=${encodeURIComponent("衬衫")}&colorName=${encodeURIComponent("白")}`);
  assert.equal(same.status, 200, same.text);
  assert.equal(same.body.data.duplicates.length, 1);
  assert.equal(same.body.data.duplicates[0].level, "high");
  assert.equal(same.body.data.duplicates[0].item.id, shirt.id);
  assert.equal((await probe(`category=top&subCategory=${encodeURIComponent("衬衫")}&colorName=${encodeURIComponent("黑")}`)).body.data.duplicates.length, 0);
  assert.equal((await probe(`category=top&subCategory=${encodeURIComponent("衬衫")}&brand=Zara`)).body.data.duplicates.length, 0);
  assert.equal((await probe("category=top")).body.data.duplicates.length, 0);

  // 同一张照片
  const uploaded = await call("/api/v1/assets", { method: "POST", cookie, raw: pixelPng });
  assert.equal(uploaded.status, 201, uploaded.text);
  const photoUrl: string = uploaded.body.data.url;
  const withPhoto = await create({ category: "bag", subCategory: "托特包", imageUrl: photoUrl });
  const photoProbe = await probe(`category=top&imageUrl=${encodeURIComponent(photoUrl)}`);
  assert.deepEqual(photoProbe.body.data.duplicates.map((value: { level: string; item: { id: number } }) => [value.level, value.item.id]), [["same_photo", withPhoto.id]]);

  // 归档 → 已归档列表 → 恢复
  const archive = await call(`/api/v1/wardrobe/items/${shirt.id}`, { method: "DELETE", cookie });
  assert.equal(archive.status, 200, archive.text);
  assert.equal(archive.body.data.archived, true);
  assert.equal((await list()).total, 5);
  assert.deepEqual((await list("status=archived")).ids, [shirt.id]);
  assert.equal((await call("/api/v1/wardrobe/items/facets", { cookie })).body.data.archived, 1);
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt.id}`, { cookie })).status, 404, "已归档的衣物不能按在用衣物读取");
  const restored = await call(`/api/v1/wardrobe/items/${shirt.id}/restore`, { method: "POST", cookie });
  assert.equal(restored.status, 200, restored.text);
  assert.equal(restored.body.data.status, 1);
  assert.equal((await list()).total, 6);
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt.id}/restore`, { method: "POST", cookie })).status, 404, "已在用的衣物不能再次恢复");

  // 被搭配引用的衣物不能归档
  const outfit = await call("/api/v1/outfits", { method: "POST", cookie, json: { name: "通勤", itemIds: [knit.id] } });
  assert.equal(outfit.status, 201, outfit.text);
  const blocked = await call(`/api/v1/wardrobe/items/${knit.id}`, { method: "DELETE", cookie });
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.message, /搭配/);

  // 永久删除：必须先归档；照片没人用时一并回收
  const early = await call(`/api/v1/wardrobe/items/${withPhoto.id}?permanent=true`, { method: "DELETE", cookie });
  assert.equal(early.status, 409);
  assert.match(early.body.message, /归档/);
  assert.equal((await call(`/api/v1/wardrobe/items/${withPhoto.id}`, { method: "DELETE", cookie })).status, 200);
  assert.equal((await call(photoUrl, { cookie })).status, 200, "只是归档，照片仍保留");
  const purge = await call(`/api/v1/wardrobe/items/${withPhoto.id}?permanent=true`, { method: "DELETE", cookie });
  assert.equal(purge.status, 200, purge.text);
  assert.equal(purge.body.data.deleted, true);
  assert.equal((await call(photoUrl, { cookie })).status, 404, "永久删除后无人引用的照片应被回收");
  assert.equal((await list("status=archived")).total, 0);

  // 批量：单件失败不影响其他件
  const batch = await call("/api/v1/wardrobe/items/batch", { method: "POST", cookie, json: { action: "archive", ids: [pants.id, knit.id, 999_999, pants.id] } });
  assert.equal(batch.status, 200, batch.text);
  assert.deepEqual(batch.body.data.succeeded, [pants.id]);
  assert.deepEqual(batch.body.data.skipped, [{ id: knit.id, reason: "referenced" }, { id: 999_999, reason: "not_found" }]);
  const batchRestore = await call("/api/v1/wardrobe/items/batch", { method: "POST", cookie, json: { action: "restore", ids: [pants.id] } });
  assert.deepEqual(batchRestore.body.data.succeeded, [pants.id]);
  await call("/api/v1/wardrobe/items/batch", { method: "POST", cookie, json: { action: "archive", ids: [sneaker.id, coat.id] } });
  const batchDelete = await call("/api/v1/wardrobe/items/batch", { method: "POST", cookie, json: { action: "delete", ids: [sneaker.id, coat.id, pants.id] } });
  assert.deepEqual(batchDelete.body.data.succeeded, [sneaker.id, coat.id]);
  assert.deepEqual(batchDelete.body.data.skipped, [{ id: pants.id, reason: "not_archived" }]);
  assert.equal((await call("/api/v1/wardrobe/items/batch", { method: "POST", cookie, json: { action: "archive", ids: [] } })).status, 400);
  assert.equal((await call("/api/v1/wardrobe/items/batch", { method: "POST", cookie, json: { action: "archive", ids: [1], extra: true } })).status, 400);

  // 隔离与 CSRF
  const stranger = await guest();
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt.id}`, { method: "DELETE", cookie: stranger })).status, 404);
  assert.equal((await call(`/api/v1/wardrobe/items/${shirt.id}/restore`, { method: "POST", cookie: stranger })).status, 404);
  assert.equal((await call("/api/v1/wardrobe/items/batch", { method: "POST", cookie: stranger, json: { action: "archive", ids: [shirt.id] } })).body.data.succeeded.length, 0);
  assert.equal((await call("/api/v1/wardrobe/items/batch", { method: "POST", cookie, origin: false, json: { action: "archive", ids: [shirt.id] } })).status, 403);
  assert.equal((await call("/api/v1/wardrobe/items/facets", { cookie: stranger })).body.data.total, 0);
});
