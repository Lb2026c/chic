import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

// 本文件由 `tsx --test` 在独立进程中运行：这里调低限额并开启一层可信代理，不影响其他测试。
const GUEST_MAX = 3;
const WRITE_MAX = 5;
const origin = "http://localhost:5173";

let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-rate-limit-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-rate-limit-0123456789abcdef";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = join(directory, "uploads");
  process.env.TRUST_PROXY = "1";
  process.env.GUEST_RATE_MAX = String(GUEST_MAX);
  process.env.WRITE_RATE_MAX = String(WRITE_MAX);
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

type CallInit = { method?: string; headers?: Record<string, string>; body?: string };

// 通过 X-Forwarded-For 模拟不同客户端 IP（TRUST_PROXY=1 时取最后一跳）。
async function call(path: string, ip: string, init: CallInit = {}) {
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers: { "X-Forwarded-For": ip, Origin: origin, ...init.headers } });
  const text = await response.text();
  return { response, text, cookies: response.headers.getSetCookie() };
}

const cookieHeader = (cookies: string[]) => cookies.map((value) => value.split(";", 1)[0]).join("; ");
const guest = (ip: string) => call("/api/v1/auth/guest", ip, { method: "POST" });

test("游客接口按客户端 IP 限流，超限返回 429 与 Retry-After，其他 IP 不受影响", async () => {
  for (let i = 0; i < GUEST_MAX; i++) {
    const result = await guest("10.0.0.1");
    assert.equal(result.response.status, 200, `第 ${i + 1} 次应成功: ${result.text}`);
  }
  const blocked = await guest("10.0.0.1");
  assert.equal(blocked.response.status, 429);
  assert.ok(Number(blocked.response.headers.get("retry-after")) >= 1, "应返回 Retry-After");

  const other = await guest("10.0.0.2");
  assert.equal(other.response.status, 200, "不同 IP 应使用独立计数");
});

test("衣橱写操作限流：已登录的按用户计数（换 IP 也躲不掉），同一个 IP 下的别人不受影响，读操作不受限", async () => {
  const created = await guest("10.0.1.1");
  assert.equal(created.response.status, 200, created.text);
  const cookie = cookieHeader(created.cookies);
  const write = (ip: string, as: string) => call("/api/v1/wardrobe/items", ip, {
    method: "POST",
    headers: { Cookie: as, "Content-Type": "application/json" },
    body: JSON.stringify({ category: "top" }),
  });

  for (let i = 0; i < WRITE_MAX; i++) {
    const result = await write("10.0.1.1", cookie);
    assert.equal(result.response.status, 201, `第 ${i + 1} 次写入应成功: ${result.text}`);
  }
  const blocked = await write("10.0.1.1", cookie);
  assert.equal(blocked.response.status, 429);
  assert.ok(Number(blocked.response.headers.get("retry-after")) >= 1);

  const read = await call("/api/v1/wardrobe/items", "10.0.1.1", { headers: { Cookie: cookie } });
  assert.equal(read.response.status, 200, "写限流打满后读取仍应可用");

  assert.equal((await write("10.0.1.2", cookie)).response.status, 429, "同一个用户换 IP 也还是同一个计数");

  const other = await guest("10.0.1.3");
  const otherCookie = cookieHeader(other.cookies);
  assert.equal((await write("10.0.1.1", otherCookie)).response.status, 201, "同一个 IP（比如同一个 WiFi）下的另一个用户有自己的计数");
});

test("搭配写操作同样被限流（未登录请求也会先计数）", async () => {
  for (let i = 0; i < WRITE_MAX; i++) {
    const result = await call("/api/v1/outfits", "10.0.2.1", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal(result.response.status, 401, `第 ${i + 1} 次应由鉴权拒绝而不是限流`);
  }
  const blocked = await call("/api/v1/outfits", "10.0.2.1", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  assert.equal(blocked.response.status, 429);
});

test("响应带基础安全头，且不暴露 X-Powered-By", async () => {
  const result = await call("/api/v1/health", "10.0.3.1");
  assert.equal(result.response.status, 200);
  const header = (name: string) => result.response.headers.get(name);
  assert.equal(header("x-content-type-options"), "nosniff");
  assert.equal(header("x-frame-options"), "DENY");
  assert.equal(header("referrer-policy"), "no-referrer");
  assert.equal(header("cross-origin-resource-policy"), "cross-origin");
  assert.match(header("content-security-policy") ?? "", /default-src 'none'/);
  assert.equal(header("x-powered-by"), null);
  assert.equal(header("strict-transport-security"), null, "非生产环境不应发送 HSTS");
});
