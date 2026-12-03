// 开发用：确保 backend/.env 里的登录密钥不是仓库里公开的那一个。
// 没有 .env 就用 .env.example 生成；密钥是公开的开发值（或为空）就换成随机的；已经是随机的就不动。
// 换密钥会让浏览器里（H5 / 邮箱登录）的旧登录失效，需要重新登录；小程序的微信登录不受影响。
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const target = resolve(".env");
const example = resolve(".env.example");
const source = existsSync(target) ? target : example;
if (!existsSync(source)) { console.error("找不到 .env 或 .env.example，请在 backend 目录下运行"); process.exit(1); }

const text = readFileSync(source, "utf8");
const lines = text.split(/\r?\n/);
const key = "BETTER_AUTH_SECRET";
const index = lines.findIndex((line) => line.startsWith(`${key}=`));
const current = index >= 0 ? (lines[index] ?? "").slice(key.length + 1).trim() : "";
const isPublic = current === "" || current.startsWith("dev-only-secret");

if (!isPublic && source === target) {
  console.log(".env 里已经是独立的登录密钥，没有改动");
} else {
  const secret = randomBytes(32).toString("hex");
  if (index >= 0) lines[index] = `${key}=${secret}`;
  else lines.push(`${key}=${secret}`);
  writeFileSync(target, lines.join("\n"), "utf8");
  console.log(isPublic ? ".env 已更新：登录密钥换成了随机值" : ".env 已创建");
}
