import { closeDatabase } from "./db/index.js";
import { createApp } from "./app.js";
import { env } from "./env.js";

const app = createApp();
const server = app.listen(env.PORT, () => {
  console.log(`「穿对」后端已启动: http://localhost:${env.PORT}`);
  console.log(`  健康检查  GET  /api/v1/health`);
  console.log(`  就绪检查  GET  /api/v1/health/ready`);
  console.log(`  场景列表  GET  /api/v1/scenes`);
  console.log(`  游客登录  POST /api/v1/auth/guest`);
  console.log(`  天气预报  GET  /api/v1/weather/forecast`);
  console.log(`  better-auth 原生端点  /api/auth/*`);
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`收到 ${signal}，正在关闭服务`);
  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
