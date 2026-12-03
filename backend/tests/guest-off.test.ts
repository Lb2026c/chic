import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

// 本文件在独立进程里运行：模拟“生产环境关闭游客体验和邮箱注册”，不影响其他测试。
const origin = "http://localhost:5173";
let directory: string;
let appServer: ReturnType<(typeof import("node:http"))["createServer"]>;
let baseUrl: string;
let database: typeof import("../src/db/index.js");

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "chic-guest-off-"));
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = join(directory, "test.db");
  process.env.BETTER_AUTH_SECRET = "test-secret-for-guest-off-tests-0123456789abcdef";
  process.env.BETTER_AUTH_URL = "http://localhost:0";
  process.env.FRONTEND_ORIGIN = origin;
  process.env.UPLOAD_DIR = join(directory, "uploads");
  process.env.ALLOW_GUEST = "0";
  process.env.ALLOW_EMAIL_SIGNUP = "0";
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

const post = (path: string, json?: unknown) => fetch(`${baseUrl}${path}`, {
  method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(json ?? {}),
});

test("关闭游客体验后：我们的游客接口和 better-auth 自带的匿名登录入口都被拒绝", async () => {
  const mine = await post("/api/v1/auth/guest");
  assert.equal(mine.status, 403, await mine.text());
  const builtin = await post("/api/auth/sign-in/anonymous");
  assert.equal(builtin.status, 403, "不能绕过：原生的匿名登录也要关");
});

test("关闭邮箱注册后：注册被拒绝；微信登录不受影响", async () => {
  const signUp = await post("/api/auth/sign-up/email", { name: "某人", email: "someone@example.test", password: "a-long-password-123" });
  assert.ok(signUp.status >= 400 && signUp.status < 500, `注册应被拒绝，实际 ${signUp.status}`);
  const login = await post("/api/v1/auth/wechat", { code: "c", deviceId: "device-guest-off-0001" });
  const responseText = await login.text();
  assert.equal(login.status, 200, responseText);
  const body = JSON.parse(responseText) as { data: { token: string; user: { isAnonymous: boolean } } };
  assert.match(body.data.token, /^wx_/);
  assert.equal(body.data.user.isAnonymous, false);
});
