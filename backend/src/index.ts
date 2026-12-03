import { closeDatabase } from "./db/index.js";
import { createApp } from "./app.js";
import { env, usingDevSecret } from "./env.js";
import { cleanupOrphanAssets } from "./lib/assets.js";
import { purgeByRetention, purgeExpired, purgeExpiredSessions, purgeStaleGuests } from "./lib/housekeeping.js";
import { runAutoBackup } from "./lib/auto-backup.js";
import { dirname, resolve } from "node:path";
import { runReminders } from "./lib/reminder-job.js";
import { seedMissingScenes } from "./db/seed-scenes.js";
import { getForecast } from "./services/weather.js";
import { createSubscribeSender, createTokenProvider } from "./services/wechat.js";
import { reminderGaps } from "./services/reminder.js";

// 新版本新增的场合，启动时自动补进数据库
try {
  const added = seedMissingScenes();
  if (added) console.log(`已补充 ${added} 个新场合`);
} catch (error) { console.warn("补充新场合失败，可以手动运行 npm run db:seed", error); }

const app = createApp();
const server = app.listen(env.PORT, () => {
  console.log(`后端已启动: http://localhost:${env.PORT}`);
  console.log(`  健康检查  GET  /api/v1/health`);
  console.log(`  就绪检查  GET  /api/v1/health/ready`);
  console.log(`  场景列表  GET  /api/v1/scenes`);
  console.log(`  游客登录  POST /api/v1/auth/guest`);
  console.log(`  天气预报  GET  /api/v1/weather/forecast`);
  console.log(`  better-auth 原生端点  /api/auth/*`);
  if (usingDevSecret) console.warn("  ⚠ 正在使用仓库里公开的开发密钥：别人可以伪造登录状态。请先运行 npm run env:init，只在本机访问时可以忽略。");
});

// 定期清理：上传后超过 24 小时仍没被引用的图片、过期的邀请码和一个月前的日程
function maintenance() {
  cleanupOrphanAssets({ olderThanMs: 24 * 3_600_000 })
    .then((result) => { if (result.removed.length) console.log(`已清理 ${result.removed.length} 张未被引用的图片`); })
    .catch((error) => console.error("清理未引用图片失败", error));
  try {
    const removed = purgeExpired();
    if (removed.invites || removed.plans) console.log(`已清理过期邀请码 ${removed.invites} 个、旧日程 ${removed.plans} 条`);
    const retained = purgeByRetention();
    if (retained.wearLogs || retained.reports) console.log(`已按保留期限清理穿着记录 ${retained.wearLogs} 条、举报记录 ${retained.reports} 条`);
    const sessions = purgeExpiredSessions();
    if (sessions) console.log(`已清理 ${sessions} 个过期登录会话`);
  } catch (error) { console.error("清理过期数据失败", error); }
  purgeStaleGuests()
    .then((count) => { if (count) console.log(`已清理 ${count} 个久未使用的游客账号`); })
    .catch((error) => console.error("清理游客账号失败", error));
  if (env.BACKUP_ENABLED && env.NODE_ENV !== "test") {
    const databasePath = resolve(env.DATABASE_URL);
    runAutoBackup({ databasePath, uploadDir: resolve(env.UPLOAD_DIR), backupDir: resolve(dirname(databasePath), "backups"), keep: env.BACKUP_KEEP })
      .then((result) => { if (!result.skipped) console.log(`自动备份完成：新增 ${result.copied} 张图片，清理旧备份 ${result.removedOld} 份`); })
      .catch((error) => console.error("自动备份失败", error));
  }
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
    runReminders({ templateId: env.WECHAT_REMINDER_TEMPLATE_ID, fields: env.WECHAT_REMINDER_FIELDS, forecast: (day) => getForecast(undefined, undefined, day ?? "today"), send })
      .then((result) => { if (result.sent || result.failed) console.log(`早晨提醒：已发送 ${result.sent} 条，失败 ${result.failed} 条`); })
      .catch((error) => console.error("早晨提醒任务出错", error))
      .finally(() => { running = false; });
  };
  setTimeout(tick, 60_000).unref();
  setInterval(tick, 5 * 60_000).unref();
  console.log("  早晨提醒  已启用");
} else {
  // 没配就不会有人收到提醒：说清楚缺什么，别让它悄悄不工作
  const gaps = reminderGaps({ appid: env.WECHAT_APPID, secret: env.WECHAT_APPSECRET, templateId: env.WECHAT_REMINDER_TEMPLATE_ID });
  console.log(`  早晨提醒  未启用（还缺 ${gaps.join("、")}），配置方法见项目根目录的《微信提醒配置.md》`);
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
