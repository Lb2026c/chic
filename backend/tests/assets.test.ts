import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";

// 独立进程 + 独立临时库：覆盖缩略图、缓存、隔离、懒生成、并发排队、删除与孤儿清理。
const origin = "http://localhost:5173";
let directory: string;
let uploads: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");
let assets: typeof import("../src/lib/assets.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-assets-"));
  uploads = join(directory, "uploads");
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-assets-0123456789abcdef";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = uploads;
  process.env.GUEST_RATE_MAX = "1000";
  process.env.WRITE_RATE_MAX = "1000";
  await import("../src/db/migrate.js");
  database = await import("../src/db/index.js");
  assets = await import("../src/lib/assets.js");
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

async function guest(): Promise<string> {
  const response = await fetch(`${baseUrl}/api/v1/auth/guest`, { method: "POST" });
  assert.equal(response.status, 200, await response.text());
  return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
}
// 随机噪点图：不可压缩，原图明显大于缩略图
async function noisyJpeg(width = 1200, height = 900) {
  return sharp(randomBytes(width * height * 3), { raw: { width, height, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
}
async function upload(cookie: string, body: Buffer) {
  const response = await fetch(`${baseUrl}/api/v1/assets`, { method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "image/jpeg" }, body });
  const json = await response.json() as { data?: { id: string; url: string } };
  return { status: response.status, id: json.data?.id as string, url: json.data?.url as string };
}
const get = (path: string, cookie?: string, headers: Record<string, string> = {}) => fetch(`${baseUrl}${path}`, { headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } });

test("上传同时生成缩略图；缩略图更小、带缓存头，304 校验，隔离与参数校验", async () => {
  const cookie = await guest();
  const source = await noisyJpeg();
  const created = await upload(cookie, source);
  assert.equal(created.status, 201);
  assert.ok(existsSync(join(uploads, `${created.id}.jpg`)));
  assert.ok(existsSync(join(uploads, `${created.id}.thumb.jpg`)), "上传时应同时写入缩略图");

  const original = await get(created.url, cookie);
  assert.equal(original.status, 200);
  assert.equal(original.headers.get("content-type"), "image/jpeg");
  assert.match(original.headers.get("cache-control") ?? "", /private, max-age=\d+/);
  assert.match(original.headers.get("vary") ?? "", /Cookie/i);
  assert.ok(original.headers.get("etag"));
  const originalBytes = Buffer.from(await original.arrayBuffer());
  assert.equal(Number(original.headers.get("content-length")), originalBytes.length);
  assert.equal((await sharp(originalBytes).metadata()).width, 1200);

  const thumb = await get(`${created.url}?size=thumb`, cookie);
  assert.equal(thumb.status, 200);
  const thumbBytes = Buffer.from(await thumb.arrayBuffer());
  const meta = await sharp(thumbBytes).metadata();
  assert.equal(Math.max(meta.width ?? 0, meta.height ?? 0), assets.THUMB_SIZE);
  assert.ok(thumbBytes.length < originalBytes.length / 2, `缩略图 ${thumbBytes.length}B 应明显小于原图 ${originalBytes.length}B`);
  assert.notEqual(thumb.headers.get("etag"), original.headers.get("etag"), "缩略图与原图的 ETag 不能相同");

  const etag = thumb.headers.get("etag")!;
  const revalidated = await get(`${created.url}?size=thumb`, cookie, { "If-None-Match": etag });
  assert.equal(revalidated.status, 304);
  assert.equal((await revalidated.arrayBuffer()).byteLength, 0);
  assert.equal((await get(`${created.url}?size=thumb`, cookie, { "If-None-Match": `W/${etag}` })).status, 304);
  assert.equal((await get(created.url, cookie, { "If-None-Match": etag })).status, 200, "用缩略图的 ETag 不能命中原图");

  assert.equal((await get(`${created.url}?size=huge`, cookie)).status, 400);
  assert.equal((await get(`${created.url}?foo=1`, cookie)).status, 400);
  assert.equal((await get(created.url)).status, 401);
  const stranger = await guest();
  assert.equal((await get(`${created.url}?size=thumb`, stranger)).status, 404);
  assert.equal((await get(created.url, stranger, { "If-None-Match": etag })).status, 404, "他人带着 ETag 也不能得到 304");
});

test("旧图片没有缩略图时按需生成；原图丢失返回 404", async () => {
  const cookie = await guest();
  const created = await upload(cookie, await noisyJpeg(900, 1200));
  const thumbPath = join(uploads, `${created.id}.thumb.jpg`);
  await rm(thumbPath);
  const responses = await Promise.all([1, 2, 3].map(() => get(`${created.url}?size=thumb`, cookie)));
  for (const response of responses) {
    assert.equal(response.status, 200);
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    assert.equal(Math.max(meta.width ?? 0, meta.height ?? 0), assets.THUMB_SIZE);
  }
  assert.ok(existsSync(thumbPath), "按需生成后应落盘，下次直接读取");

  await rm(join(uploads, `${created.id}.jpg`));
  await rm(thumbPath);
  assert.equal((await get(`${created.url}?size=thumb`, cookie)).status, 404);
  assert.equal((await get(created.url, cookie)).status, 404);
});

test("同时上传多张图片会排队处理，而不是直接 429", async () => {
  const cookie = await guest();
  const body = await noisyJpeg(800, 600);
  const results = await Promise.all(Array.from({ length: 6 }, () => upload(cookie, body)));
  assert.deepEqual(results.map((value) => value.status), [201, 201, 201, 201, 201, 201]);
  assert.equal(new Set(results.map((value) => value.id)).size, 6);
});

test("删除图片同时删掉缩略图；仍被引用时不能删", async () => {
  const cookie = await guest();
  const { id, url } = await upload(cookie, await noisyJpeg(600, 600));
  const item = await fetch(`${baseUrl}/api/v1/wardrobe/items`, { method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ category: "top", imageUrl: url }) });
  assert.equal(item.status, 201);
  const blocked = await fetch(`${baseUrl}${url}`, { method: "DELETE", headers: { Origin: origin, Cookie: cookie } });
  assert.equal(blocked.status, 409);
  assert.ok(existsSync(join(uploads, `${id}.thumb.jpg`)));

  const free = await upload(cookie, await noisyJpeg(600, 600));
  const removed = await fetch(`${baseUrl}${free.url}`, { method: "DELETE", headers: { Origin: origin, Cookie: cookie } });
  assert.equal(removed.status, 200);
  assert.equal(existsSync(join(uploads, `${free.id}.jpg`)), false);
  assert.equal(existsSync(join(uploads, `${free.id}.thumb.jpg`)), false, "缩略图也要删除");
});

test("删除图片与新增引用并发时，不会留下指向已删文件的衣物", async () => {
  const cookie = await guest();
  const body = await noisyJpeg(64, 64);
  for (let index = 0; index < 5; index++) {
    const created = await upload(cookie, body);
    const [item, removed] = await Promise.all([
      fetch(`${baseUrl}/api/v1/wardrobe/items`, { method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ category: "top", imageUrl: created.url }) }),
      fetch(`${baseUrl}${created.url}`, { method: "DELETE", headers: { Origin: origin, Cookie: cookie } }),
    ]);
    assert.ok((item.status === 201 && removed.status === 409) || (item.status === 404 && removed.status === 200), `衣物 ${item.status}，删除 ${removed.status}`);
    assert.equal((await get(created.url, cookie)).status, item.status === 201 ? 200 : 404);
  }
});

test("孤儿图片清理：只删超时且无人引用的；预览模式不删除", async () => {
  const cookie = await guest();
  const body = await noisyJpeg(600, 600);
  const kept = await upload(cookie, body);
  const orphan = await upload(cookie, body);
  const fresh = await upload(cookie, body);
  const created = await fetch(`${baseUrl}/api/v1/wardrobe/items`, { method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ category: "top", imageUrl: kept.url }) });
  assert.equal(created.status, 201);
  // 把 kept 和 orphan 改成 48 小时前上传；fresh 保持刚上传
  const { uploadAsset } = database.schema;
  const { inArray } = await import("drizzle-orm");
  database.db.update(uploadAsset).set({ createdAt: new Date(Date.now() - 48 * 3_600_000) }).where(inArray(uploadAsset.id, [kept.id, orphan.id])).run();

  const preview = await assets.cleanupOrphanAssets({ olderThanMs: 24 * 3_600_000, dryRun: true });
  assert.ok(preview.removed.includes(orphan.id));
  assert.ok(!preview.removed.includes(kept.id));
  assert.ok(existsSync(join(uploads, `${orphan.id}.jpg`)), "预览模式不能删除文件");

  const result = await assets.cleanupOrphanAssets({ olderThanMs: 24 * 3_600_000 });
  assert.ok(result.removed.includes(orphan.id));
  assert.deepEqual(result.failedFiles, []);
  assert.equal(existsSync(join(uploads, `${orphan.id}.jpg`)), false);
  assert.equal(existsSync(join(uploads, `${orphan.id}.thumb.jpg`)), false);
  assert.equal((await get(orphan.url, cookie)).status, 404);
  assert.ok(existsSync(join(uploads, `${kept.id}.jpg`)), "被衣物引用的图片必须保留");
  assert.equal((await get(kept.url, cookie)).status, 200);
  assert.ok(existsSync(join(uploads, `${fresh.id}.jpg`)), "刚上传的图片还在宽限期内");

  // 衣物归档后图片仍算被引用
  const archivedItem = await (await fetch(`${baseUrl}/api/v1/wardrobe/items?status=active`, { headers: { Cookie: cookie } })).json() as { data: { items: { id: number }[] } };
  const archive = await fetch(`${baseUrl}/api/v1/wardrobe/items/${archivedItem.data.items[0].id}`, { method: "DELETE", headers: { Origin: origin, Cookie: cookie } });
  assert.equal(archive.status, 200);
  const again = await assets.cleanupOrphanAssets({ olderThanMs: 24 * 3_600_000 });
  assert.ok(!again.removed.includes(kept.id), "已归档衣物的图片不能被当成孤儿");
});
