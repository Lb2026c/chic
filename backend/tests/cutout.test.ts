import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { foregroundMask, makeCutout } from "../src/services/cutout.js";

// 抠图：纯函数（遮罩、裁剪）+ 接口（按需生成、缓存、抠不出来返回 404、删除时一并清理）。
const origin = "http://localhost:5173";
let directory: string;
let uploads: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-cutout-"));
  uploads = join(directory, "uploads");
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-cutout-0123456789abcdef";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = uploads;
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

/** 白墙上放一件红色“衣服”（矩形）。 */
async function flatLay(background: string, garment: string, width = 400, height = 500) {
  const garmentBox = await sharp({ create: { width: 200, height: 260, channels: 3, background: garment } }).png().toBuffer();
  return sharp({ create: { width, height, channels: 3, background } }).composite([{ input: garmentBox, left: 100, top: 120 }]).jpeg({ quality: 92 }).toBuffer();
}
async function guest(): Promise<string> {
  const response = await fetch(`${baseUrl}/api/v1/auth/guest`, { method: "POST" });
  assert.equal(response.status, 200, await response.text());
  return response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
}
async function upload(cookie: string, body: Buffer) {
  const response = await fetch(`${baseUrl}/api/v1/assets`, { method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "image/jpeg" }, body });
  const json = await response.json() as { data?: { id: string; url: string } };
  return { status: response.status, id: json.data?.id as string, url: json.data?.url as string };
}

test("纯色背景：衣物被抠出来，四周透明，并裁到衣物边缘", async () => {
  const png = await makeCutout(await flatLay("#f2f2f2", "#b03030"));
  assert.ok(png, "应该能抠出来");
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4);
  // 衣物 200x260，抠图后应该只比它略小（向内收了边），而不是整张图
  assert.ok(info.width >= 180 && info.width <= 205, `宽度 ${info.width}`);
  assert.ok(info.height >= 235 && info.height <= 265, `高度 ${info.height}`);
  const center = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * 4;
  assert.equal(data[center + 3], 255, "中心应不透明");
  assert.ok((data[center] ?? 0) > 150 && (data[center + 1] ?? 255) < 90, "中心应保留红色");
});

test("白衣服放在白背景上、背景是噪点：判定抠不出来，返回 null", async () => {
  assert.equal(await makeCutout(await flatLay("#f2f2f2", "#ececec")), null, "衣服和背景几乎同色");
  const noise = await sharp(randomBytes(300 * 300 * 3), { raw: { width: 300, height: 300, channels: 3 } }).jpeg().toBuffer();
  assert.equal(await makeCutout(noise), null, "背景不是纯色");
});

test("foregroundMask：太小的图和全是背景的图都不给遮罩", () => {
  assert.equal(foregroundMask(new Uint8Array(8 * 8 * 3), 8, 8), null);
  assert.equal(foregroundMask(new Uint8Array(100 * 100 * 3).fill(240), 100, 100), null);
});

test("接口：?size=cutout 返回透明 PNG 并缓存；抠不出来返回 404；删除图片时一并清理", async () => {
  const cookie = await guest();
  const good = await upload(cookie, await flatLay("#f2f2f2", "#2a4d8f"));
  const bad = await upload(cookie, await flatLay("#f2f2f2", "#ececec"));
  assert.equal(good.status, 201); assert.equal(bad.status, 201);

  const first = await fetch(`${baseUrl}${good.url}?size=cutout`, { headers: { Cookie: cookie } });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("content-type"), "image/png");
  assert.match(first.headers.get("cache-control") ?? "", /private/);
  assert.equal((await sharp(Buffer.from(await first.arrayBuffer())).metadata()).hasAlpha, true);
  assert.ok(existsSync(join(uploads, `${good.id}.cut.png`)), "第一次请求后应落盘缓存");

  const missing = await fetch(`${baseUrl}${bad.url}?size=cutout`, { headers: { Cookie: cookie } });
  assert.equal(missing.status, 404);
  assert.doesNotMatch(missing.headers.get("cache-control") ?? "", /max-age=3600/, "404 不能带一小时缓存");
  assert.ok(existsSync(join(uploads, `${bad.id}.cut.none`)), "抠不出来也要留记号，避免重复计算");
  assert.equal((await fetch(`${baseUrl}${bad.url}?size=cutout`, { headers: { Cookie: cookie } })).status, 404);

  // 原图不受影响
  assert.equal((await fetch(`${baseUrl}${bad.url}`, { headers: { Cookie: cookie } })).status, 200);
  // 别人看不到
  const other = await guest();
  assert.equal((await fetch(`${baseUrl}${good.url}?size=cutout`, { headers: { Cookie: other } })).status, 404);

  const removed = await fetch(`${baseUrl}${good.url}`, { method: "DELETE", headers: { Cookie: cookie, Origin: origin } });
  assert.equal(removed.status, 200);
  assert.ok(!existsSync(join(uploads, `${good.id}.cut.png`)), "删除图片要同时删掉抠图");
});
