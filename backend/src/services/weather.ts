import { z } from "zod";

export interface TempBand {
  label: string;
  layers: string;
  items: string[];
}

export type ForecastDay = "today" | "tomorrow";
export type WeatherFailureReason =
  | "not_configured" | "upstream_http" | "upstream_error" | "invalid_response"
  | "target_date_missing" | "network_error" | "timeout" | "busy";

export interface WeatherForecast {
  source: "live" | "stale" | "unavailable";
  city: string;
  location: string;
  notice?: string;
  date: string;
  updatedAt: string | null;
  tempMin: number | null;
  tempMax: number | null;
  text: string | null;
  windScale: number | null;
  humidity: number | null;
  uvIndex: number | null;
  precipMm: number | null;
  band: TempBand | null;
  advice: string[];
  reason: string;
  failureReason?: WeatherFailureReason;
}

export function temperatureBand(feelsLike: number): TempBand {
  if (feelsLike >= 28) return { label: "≥28℃", layers: "单层轻薄", items: ["短袖", "短裤", "薄裙"] };
  if (feelsLike >= 22) return { label: "22–28℃", layers: "单层 + 可脱", items: ["衬衫", "薄针织", "长裤"] };
  if (feelsLike >= 15) return { label: "15–22℃", layers: "两层", items: ["薄外套 / 风衣", "内搭"] };
  if (feelsLike >= 8) return { label: "8–15℃", layers: "两层 + 保暖", items: ["大衣", "厚针织", "围巾"] };
  if (feelsLike >= 0) return { label: "0–8℃", layers: "三层", items: ["羽绒 / 棉服", "毛衣", "内搭"] };
  return { label: "<0℃", layers: "三层 + 防护", items: ["加厚羽绒", "保暖内衣", "手套"] };
}

function validLocation(value: string): boolean {
  if (/^[a-zA-Z0-9]{1,32}$/.test(value)) return true;
  if (!/^-?\d{1,3}(?:\.\d+)?,-?\d{1,3}(?:\.\d+)?$/.test(value)) return false;
  const [longitude, latitude] = value.split(",").map(Number);
  return Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90;
}

export const forecastQuerySchema = z.object({
  location: z.string().trim().min(1).max(32).refine(validLocation, "location 应为城市 ID 或有效经纬度").optional(),
  city: z.string().trim().min(1).max(32).regex(/^[^\u0000-\u001f\u007f]+$/, "city 不能包含控制字符").optional(),
  day: z.enum(["today", "tomorrow"]).default("tomorrow"),
}).strict();

const numeric = z.union([
  z.number(),
  z.string().regex(/^-?\d+(?:\.\d+)?$/).transform(Number),
]).pipe(z.number().finite());
const windScaleSchema = z.union([z.string(), z.number().int()])
  .transform(String)
  .refine((value) => /^\d{1,2}(?:-\d{1,2})?$/.test(value))
  .transform((value) => value.split("-").map(Number))
  .refine((values) => values.every((value) => value <= 17) && values[0] <= values[values.length - 1])
  .transform((values) => Math.max(...values));
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
});
const dailySchema = z.object({
  fxDate: calendarDate,
  tempMin: numeric.pipe(z.number().min(-100).max(70)),
  tempMax: numeric.pipe(z.number().min(-100).max(70)),
  textDay: z.string().trim().min(1).max(100),
  windScaleDay: windScaleSchema,
  windScaleNight: windScaleSchema,
  humidity: numeric.pipe(z.number().min(0).max(100)),
  uvIndex: numeric.pipe(z.number().min(0).max(30)),
  precip: numeric.pipe(z.number().nonnegative()),
}).refine((day) => day.tempMin <= day.tempMax, "最低温不能高于最高温");
const responseSchema = z.object({
  code: z.literal("200"),
  updateTime: z.string().datetime({ offset: true }),
  daily: z.array(dailySchema).min(1).max(30),
});

interface WeatherValues {
  tempMin: number;
  tempMax: number;
  text: string;
  windScale: number;
  humidity: number;
  uvIndex: number;
  precipMm: number;
}

function buildAdvice(w: WeatherValues): string[] {
  const advice: string[] = [];
  if (w.precipMm > 0 || /雨|雪/.test(w.text)) {
    advice.push("有雨雪或降水：换防滑防水鞋，带伞，避开拖地裤脚与浅色鞋");
  }
  if (w.windScale >= 4) advice.push("风力 ≥4 级：避开短裙、宽檐帽与易掀起的轻薄外套");
  if (w.uvIndex >= 7) advice.push("紫外线强：注意防晒，可备遮阳帽或墨镜");
  if (w.humidity >= 80 && w.tempMax >= 28) advice.push("高温高湿：选透气材质，避开厚重牛仔");
  if (w.tempMax - w.tempMin >= 8) advice.push("昼夜温差 ≥8℃：叠穿方案，白天单穿、早晚加外套");
  if (/雾|霾/.test(w.text)) advice.push("有雾霾：户外建议亮色或反光元素");
  return advice;
}

const shanghaiDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});

function targetDate(at: number, day: ForecastDay): string {
  const parts = shanghaiDate.formatToParts(at);
  const part = (type: string) => Number(parts.find((value) => value.type === type)!.value);
  // Date.UTC only performs calendar arithmetic after determining the Shanghai date.
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day") + (day === "tomorrow" ? 1 : 0)))
    .toISOString().slice(0, 10);
}

const failureMessages: Record<WeatherFailureReason, string> = {
  not_configured: "天气服务尚未配置，暂时无法获取预报",
  upstream_http: "天气服务暂时无法响应，请稍后重试",
  upstream_error: "天气服务未能提供有效预报，请稍后重试",
  invalid_response: "天气服务返回的数据不完整或格式有误，请稍后重试",
  target_date_missing: "天气服务未提供所选日期的预报，请稍后重试",
  network_error: "连接天气服务失败，请稍后重试",
  timeout: "获取天气预报超时，请稍后重试",
  busy: "天气查询繁忙，请稍后重试",
};

class ForecastError extends Error {
  constructor(readonly reason: WeatherFailureReason) {
    super(failureMessages[reason]);
  }
}

export interface WeatherServiceConfig {
  apiKey?: string;
  apiHost?: string;
  defaultLocation?: string;
  defaultCity?: string;
}

export interface WeatherServiceOptions {
  config?: WeatherServiceConfig;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

interface CacheEntry {
  checkedAt: number;
  data: WeatherForecast;
  // Retained separately so repeated refresh failures never renew a successful forecast.
  lastSuccess?: WeatherForecast;
}

const CACHE_LIMIT = 200;
const CACHE_TTL = 30 * 60 * 1000;
const FAILURE_TTL = 30 * 1000;
const MAX_CONCURRENT = 4;

export function createWeatherService(options: WeatherServiceOptions = {}) {
  const config = { ...options.config };
  const fetchWeather = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const cache = new Map<string, CacheEntry>();
  const inFlight = new Map<string, Promise<WeatherForecast>>();
  let active = 0;

  function remember(key: string, entry: CacheEntry): void {
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  }

  function failure(
    location: string, city: string, date: string, why: WeatherFailureReason, lastSuccess?: WeatherForecast,
  ): WeatherForecast {
    if (lastSuccess?.date === date && lastSuccess.location === location) {
      const notice = `${failureMessages[why]}；正在使用 ${lastSuccess.updatedAt} 更新的 ${date} 预报缓存（已过期），请谨慎参考`;
      return { ...lastSuccess, source: "stale", city, failureReason: why, notice, reason: `${notice}。${lastSuccess.reason}` };
    }
    const notice = failureMessages[why];
    return {
      source: "unavailable", city, location, date, updatedAt: null,
      tempMin: null, tempMax: null, text: null, windScale: null, humidity: null,
      uvIndex: null, precipMm: null, band: null, advice: [], failureReason: why,
      notice, reason: `${date}：${notice}，暂无可靠天气与穿衣建议`,
    };
  }

  async function request(location: string, city: string, date: string): Promise<WeatherForecast> {
    const host = config.apiHost!.trim().replace(/\/+$/, "");
    const url = new URL("/v7/weather/3d", host.startsWith("https://") ? host : `https://${host}`);
    url.searchParams.set("location", location);
    let response: Response;
    try {
      response = await fetchWeather(url.toString(), {
        headers: { "X-QW-Api-Key": config.apiKey! }, signal: AbortSignal.timeout(8000),
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      throw new ForecastError(name === "AbortError" || name === "TimeoutError" ? "timeout" : "network_error");
    }
    if (!response.ok) throw new ForecastError("upstream_http");
    let json: unknown;
    try { json = await response.json(); } catch (error) {
      const name = error instanceof Error ? error.name : "";
      throw new ForecastError(name === "AbortError" || name === "TimeoutError" ? "timeout" : "invalid_response");
    }
    if (json && typeof json === "object" && "code" in json && typeof json.code === "string" && json.code !== "200") {
      throw new ForecastError("upstream_error");
    }
    const parsed = responseSchema.safeParse(json);
    if (!parsed.success) throw new ForecastError("invalid_response");
    const matches = parsed.data.daily.filter((value) => value.fxDate === date);
    if (matches.length === 0) throw new ForecastError("target_date_missing");
    if (matches.length !== 1) throw new ForecastError("invalid_response");
    const d = matches[0];
    const values: WeatherValues = {
      tempMin: d.tempMin, tempMax: d.tempMax, text: d.textDay,
      windScale: Math.max(d.windScaleDay, d.windScaleNight),
      humidity: d.humidity, uvIndex: d.uvIndex, precipMm: d.precip,
    };
    const band = temperatureBand((values.tempMin + values.tempMax) / 2);
    const advice = buildAdvice(values);
    const baseReason = `${values.tempMin}–${values.tempMax}℃，建议${band.layers}（${band.items.join("、")}）`;
    return {
      source: "live", city, location, date, updatedAt: parsed.data.updateTime,
      ...values, band, advice, reason: advice.length ? `${baseReason}。${advice[0]}` : baseReason,
    };
  }

  async function getForecast(location?: string, city?: string, day: ForecastDay = "tomorrow"): Promise<WeatherForecast> {
    const args = forecastQuerySchema.parse({
      location: location ?? config.defaultLocation ?? "101091101",
      city: city ?? config.defaultCity ?? "秦皇岛", day,
    });
    const selectedLocation = args.location!;
    const selectedCity = args.city!;
    const at = now();
    const date = targetDate(at, args.day);
    const present = (data: WeatherForecast): WeatherForecast => ({
      ...data, city: selectedCity, advice: [...data.advice],
      band: data.band ? { ...data.band, items: [...data.band.items] } : null,
    });
    if (!config.apiHost?.trim() || !config.apiKey?.trim()) {
      return failure(selectedLocation, selectedCity, date, "not_configured");
    }
    // The concrete target date allows today's and tomorrow's requests to share only the same forecast date.
    const key = JSON.stringify([selectedLocation, date]);
    const hit = cache.get(key);
    if (hit) {
      const ttl = hit.data.source === "live" ? CACHE_TTL : FAILURE_TTL;
      if (at >= hit.checkedAt && at - hit.checkedAt < ttl) {
        remember(key, hit);
        return present(hit.data);
      }
    }
    const pending = inFlight.get(key);
    if (pending) return present(await pending);
    if (active >= MAX_CONCURRENT) {
      const data = failure(selectedLocation, selectedCity, date, "busy", hit?.lastSuccess);
      remember(key, { checkedAt: at, data, lastSuccess: hit?.lastSuccess });
      return present(data);
    }
    active++;
    const work = (async () => {
      let data: WeatherForecast;
      let lastSuccess = hit?.lastSuccess;
      try {
        data = await request(selectedLocation, selectedCity, date);
        lastSuccess = data;
      } catch (error) {
        data = failure(selectedLocation, selectedCity, date,
          error instanceof ForecastError ? error.reason : "invalid_response", lastSuccess);
      }
      remember(key, { checkedAt: now(), data, lastSuccess });
      return data;
    })();
    inFlight.set(key, work);
    try { return present(await work); } finally {
      active--;
      inFlight.delete(key);
    }
  }

  return { getForecast };
}

// Lazy production configuration keeps the factory independent of dotenv and app startup during tests.
let defaultService: ReturnType<typeof createWeatherService> | undefined;
export async function getForecast(location?: string, city?: string, day: ForecastDay = "tomorrow"): Promise<WeatherForecast> {
  if (!defaultService) {
    const { env } = await import("../env.js");
    defaultService ??= createWeatherService({ config: {
      apiKey: env.QWEATHER_API_KEY, apiHost: env.QWEATHER_API_HOST,
      defaultLocation: env.QWEATHER_LOCATION, defaultCity: env.DEFAULT_CITY,
    } });
  }
  return defaultService.getForecast(location, city, day);
}
