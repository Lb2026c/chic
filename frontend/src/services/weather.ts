import type { Weather } from "../types/api";
import { locationParam } from "../utils/location";
import { apiRequest } from "./http";

// 天气一律自动取：有位置就按位置，没有就用服务端的默认城市。不让用户自己填温度。
/** located：这次有没有拿到用户的位置。没有就是服务端的默认城市，页面要明说，免得用户以为是自己所在的城市。 */
export type Forecast = Weather & { located: boolean };
export async function getForecast(day: "today" | "tomorrow" = "tomorrow"): Promise<Forecast> {
  const where = await locationParam();
  const place = where ? `&location=${where}&city=${encodeURIComponent("当前位置")}` : "";
  const data = await apiRequest<Weather>(`/weather/forecast?day=${day}${place}`);
  return { ...data, located: Boolean(where) };
}

/** 白天看今天，晚上 8 点以后看明天 */
export function defaultForecastDay(now: Date = new Date()): "today" | "tomorrow" {
  return now.getHours() >= 20 ? "tomorrow" : "today";
}
