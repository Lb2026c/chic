import { Router } from "express";
import { asyncHandler } from "../lib/async-handler.js";
import { ok } from "../lib/response.js";
import { forecastQuerySchema, getForecast } from "../services/weather.js";

export function createWeatherRouter(forecast = getForecast) {
  const router = Router();
  router.get(
    "/forecast",
    asyncHandler(async (req, res) => {
      const { location, city, day } = forecastQuerySchema.parse(req.query);
      const data = await forecast(location, city, day);
      ok(res, data);
    }),
  );
  return router;
}

export const weatherRouter = createWeatherRouter();