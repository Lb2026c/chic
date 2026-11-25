import { closeDatabase } from "./db/index.js";
import { createApp } from "./app.js";
import { env } from "./env.js";
import { cleanupOrphanAssets } from "./lib/assets.js";
import { purgeExpired, purgeExpiredSessions } from "./lib/housekeeping.js";
import { runReminders } from "./lib/reminder-job.js";
import { getForecast } from "./services/weather.js";
import { createSubscribeSender, createTokenProvider } from "./services/wechat.js";

const app = createApp();
const server = app.listen(env.PORT, () => {
  console.log(`后端已启动: http://localhost:${env.PORT}`);
  console.log(`  健康检查  GET  /api/v1/health`);
  console.log(`  就绪检查  GET  /api/v1/health/ready`);
  console.log(`  场景列表  GET  /api/v1/scenes`);
  console.log(`  游客登录  POST /api/v1/auth/guest`);
  console.log(`  天气预报  GET  /api/v1/weather/forecast`);
  console.log(`  better-auth 原生端点  /api/auth/*`);
});

// 定期清理：上传后超过 24 小时仍没被引用的图片、过期的邀请码和一个月前的日程
function maintenance() {
  cleanupOrphanAssets({ olderThanMs: 24 * 3_600_000 })
    .then((result) => { if (result.removed.length) console.log(`已清理 ${result.removed.length} 张未被引用的图片`); })
    .catch((error) => console.error("清理未引用图片失败", error));
  try {
    const removed = purgeExpired();
    if (removed.invites || removed.plans) console.log(`已清理过期邀请码 ${removed.invites} 个、旧日程 ${removed.plans} 条`);
    const sessions = purgeExpiredSessions();
    if (sessions) console.log(`已清理 ${sessions} 个过期登录会话`);
  } catch (error) { console.error("清理过期数据失败", error); }
}
setTimeout(maintenance, 30_000).unref();
const maintenanceTimer = setInterval(maintenance, 6 * 3_600_000);
maintenanceTimer.unref();

// 早晨提醒：只有配置了微信密钥和模板才启动，每 5 分钟看一次有没有到点的用户
if (env.WECHAT_APPID && env.WECHAT_APPSECRET && env.WECHAT_REMINDER_TEMPLATE_ID) {
  const send = createSubscribeSender(createTokenProvider({ appid: env.WECHAT_APPID, secret: env.WECHAT_APPSECRET }));
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    runReminders({ templateId: env.WECHAT_REMINDER_TEMPLATE_ID, fields: env.WECHAT_REMINDER_FIELDS, forecast: () => getForecast(undefined, undefined, "today"), send })
      .then((result) => { if (result.sent || result.failed) console.log(`早晨提醒：已发送 ${result.sent} 条，失败 ${result.failed} 条`); })
      .catch((error) => console.error("早晨提醒任务出错", error))
      .finally(() => { running = false; });
  };
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 5 * 60_000).unref();
  console.log("  早晨提醒  已启用");
}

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
// 某处漏掉 catch 的异步错误：记录下来，不让整个服务因此退出
process.on("unhandledRejection", (reason) => { console.error("未处理的异步错误", reason); });
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
