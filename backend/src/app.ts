import cors from "cors";
import express, { type Request } from "express";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./auth.js";
import { env, guestEnabled } from "./env.js";
import { fail } from "./lib/response.js";
import { attachSession } from "./middleware/require-auth.js";
import { errorHandler } from "./middleware/error-handler.js";
import { trace } from "./middleware/trace.js";
import { accountRouter } from "./routes/account.js";
import { authRouter } from "./routes/auth.js";
import { assetsRouter } from "./routes/assets.js";
import { wearRouter, plansRouter } from "./routes/activity.js";
import { guideRouter, prefsRouter } from "./routes/guide.js";
import { insightsRouter } from "./routes/insights.js";
import { outfitsRouter } from "./routes/outfits.js";
import { recommendationsRouter } from "./routes/recommendations.js";
import { reminderRouter } from "./routes/reminder.js";
import { wardrobeRouter } from "./routes/wardrobe.js";
import { rateLimit } from "./middleware/rate-limit.js";
import { securityHeaders } from "./middleware/security.js";
import { healthRouter } from "./routes/health.js";
import { scenesRouter } from "./routes/scenes.js";
import { shareRouter } from "./routes/share.js";
import { starterRouter } from "./routes/starter.js";
import { studioRouter } from "./routes/studio.js";
import { weatherRouter } from "./routes/weather.js";

const isRead = (req: Request) => req.method === "GET" || req.method === "HEAD";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  // 反向代理后必须设置，否则 req.ip 全是代理地址，限流会把所有用户算成同一个人
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(securityHeaders);

  app.use(cors({ origin: env.FRONTEND_ORIGIN, credentials: true }));
  app.use(trace);

  // better-auth 原生端点挂在 /api/auth/*，需在 body 解析之前接管原始请求。
  // better-auth 自带一个匿名登录入口，也要跟着游客开关一起关
  app.use("/api/auth/sign-in/anonymous", (_req, res, next) => {
    if (!guestEnabled) { fail(res, 40301, "当前不开放游客体验，请用微信登录", 403); return; }
    next();
  });
  app.all("/api/auth/*", toNodeHandler(auth));

  app.use(express.json({ limit: "2mb" }));

  // 接口返回的都是个人数据，不允许浏览器或中间代理缓存；图片路由会自己改成 private 缓存
  app.use("/api/v1", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });

  app.use("/api/v1/health", healthRouter);
  app.use("/api/v1/scenes", scenesRouter);
  // 游客登录不经过 better-auth 的 HTTP 限流，单独限制，防止批量刷匿名账号
  app.use("/api/v1/auth/guest", rateLimit({ windowMs: 60_000, max: env.GUEST_RATE_MAX }));
  // 微信登录同样限制，防止批量造账号
  app.use("/api/v1/auth/wechat", rateLimit({ windowMs: 60_000, max: env.GUEST_RATE_MAX }));
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/weather", rateLimit({ windowMs: 60_000, max: 60 }), weatherRouter);
  // 上传/删除每分钟 20 次；读取图片另设宽松上限（一页衣橱就有几十张图，不能和上传共用 20 次）
  app.use("/api/v1/assets", attachSession, rateLimit({ windowMs: 60_000, max: 20, skip: isRead }), rateLimit({ windowMs: 60_000, max: 600, skip: (req) => !isRead(req) }), assetsRouter);
  app.use("/api/v1/wardrobe", attachSession, rateLimit({ windowMs: 60_000, max: env.WRITE_RATE_MAX, skip: isRead }), wardrobeRouter);
  app.use("/api/v1/outfits", attachSession, rateLimit({ windowMs: 60_000, max: env.WRITE_RATE_MAX, skip: isRead }), outfitsRouter);
  // 穿搭指南不要求登录（新用户没有衣橱也能用），按 IP 限速
  app.use("/api/v1/guide", rateLimit({ windowMs: 60_000, max: 30 }), guideRouter);
  // 试搭评分：不用登录，不存任何东西，按 IP 限速（一次评分要试很多种改法，比普通接口费一点算力）
  // “推荐几套”要试几百种组合，算得最多，单独收紧
  app.use("/api/v1/studio/suggest", rateLimit({ windowMs: 60_000, max: 12 }));
  app.use("/api/v1/studio", rateLimit({ windowMs: 60_000, max: 40 }), studioRouter);
  app.use("/api/v1/prefs", attachSession, rateLimit({ windowMs: 60_000, max: env.WRITE_RATE_MAX, skip: isRead }), prefsRouter);
  app.use("/api/v1/starter", attachSession, rateLimit({ windowMs: 60_000, max: env.WRITE_RATE_MAX, skip: isRead }), starterRouter);
  app.use("/api/v1/insights", attachSession, rateLimit({ windowMs: 60_000, max: 60 }), insightsRouter);
  app.use("/api/v1/wear", attachSession, rateLimit({ windowMs: 60_000, max: env.WRITE_RATE_MAX, skip: isRead }), wearRouter);
  app.use("/api/v1/plans", attachSession, rateLimit({ windowMs: 60_000, max: env.WRITE_RATE_MAX, skip: isRead }), plansRouter);
  // 邀请码只有 6 位，加入接口按 IP 限速，防止被穷举
  app.use("/api/v1/share/join", rateLimit({ windowMs: 60_000, max: 10 }));
  app.use("/api/v1/share", attachSession, rateLimit({ windowMs: 60_000, max: env.WRITE_RATE_MAX, skip: isRead }), shareRouter);
  // 导出和注销账号：次数很少，限得严一些
  app.use("/api/v1/account", attachSession, rateLimit({ windowMs: 60_000, max: 10 }), accountRouter);
  app.use("/api/v1/reminder", attachSession, rateLimit({ windowMs: 60_000, max: env.WRITE_RATE_MAX, skip: isRead }), reminderRouter);
  app.use("/api/v1/recommendations", attachSession, rateLimit({ windowMs: 60_000, max: 20 }), recommendationsRouter);

  app.use((_req, res) => {
    fail(res, 40401, "接口不存在", 404);
  });

  app.use(errorHandler);
  return app;
}