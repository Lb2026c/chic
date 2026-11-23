import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const project = resolve(frontend, "../wx_object");
const config = JSON.parse(readFileSync(resolve(project, "project.config.json"), "utf8"));
if (config.miniprogramRoot !== "miniprogram/") {
  throw new Error("wx_object 的小程序代码目录必须为 miniprogram/，请先检查项目配置。");
}
const once = process.argv.includes("--once");
const args = once
  ? ["build", "-p", "mp-weixin", "--mode", "wechat-local"]
  : ["-p", "mp-weixin", "--mode", "wechat-local"];
const child = spawn(process.execPath, [resolve(frontend, "node_modules/@dcloudio/vite-plugin-uni/bin/uni.js"), ...args], {
  cwd: frontend,
  env: { ...process.env, UNI_OUTPUT_DIR: resolve(project, "miniprogram") },
  stdio: "inherit",
});
child.on("error", error => { console.error(error.message); process.exitCode = 1; });
child.on("exit", code => { process.exitCode = code ?? 1; });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
