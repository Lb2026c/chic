import cors from "cors";
import express from "express";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./auth.js";
import { env } from "./env.js";
import { fail } from "./lib/response.js";
import { errorHandler } from "./middleware/error-handler.js";
import { trace } from "./middleware/trace.js";
import { authRouter } from "./routes/auth.js";
import { assetsRouter } from "./routes/assets.js";
import { outfitsRouter } from "./routes/outfits.js";
import { recommendationsRouter } from "./routes/recommendations.js";
import { wardrobeRouter } from "./routes/wardrobe.js";
import { rateLimit } from "./middleware/rate-limit.js";
import { healthRouter } from "./routes/health.js";
import { scenesRouter } from "./routes/scenes.js";
import { weatherRouter } from "./routes/weather.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");

  app.use(cors({ origin: env.FRONTEND_ORIGIN, credentials: true }));
  app.use(trace);

  // better-auth 原生端点挂在 /api/auth/*，需在 body 解析之前接管原始请求。
  app.all("/api/auth/*", toNodeHandler(auth));

  app.use(express.json({ limit: "2mb" }));

  app.use("/api/v1/health", healthRouter);
  app.use("/api/v1/scenes", scenesRouter);
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/weather", rateLimit({ windowMs: 60_000, max: 60 }), weatherRouter);
  app.use("/api/v1/assets", rateLimit({ windowMs: 60_000, max: 20 }), assetsRouter);
  app.use("/api/v1/wardrobe", wardrobeRouter);
  app.use("/api/v1/outfits", outfitsRouter);
  app.use("/api/v1/recommendations", rateLimit({ windowMs: 60_000, max: 20 }), recommendationsRouter);

  app.use((_req, res) => {
    fail(res, 40401, "接口不存在", 404);
  });

  app.use(errorHandler);
  return app;
}