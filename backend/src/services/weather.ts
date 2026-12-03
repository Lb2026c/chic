import { z } from "zod";

export interface TempBand {
  label: string;
  layers: string;
  items: string[];
}

export type ForecastDay = "today" | "tomorrow";
export type WeatherFailureReason =
  | "not_configured" | "upstream_http" | "upstream_error" | "invalid_response"
  | "target_date_missing" | "network_error" | "timeout" | "busy" | "unsupported_location";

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
  // 只有备用天气源（Open-Meteo）的结果会带这个字段；和风天气的结果保持原样
  provider?: "open-meteo";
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
  unsupported_location: "备用天气源只能使用当前位置或默认城市，请检查天气配置",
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
  // 备用天气源 Open-Meteo（不需要密钥）。没配和风天气，或和风这次失败时用它；坐标是没有传位置时用的默认城市。
  fallback?: { longitude: number; latitude: number } | false;
}

// ---------- 备用天气源：Open-Meteo ----------
const openMeteoSchema = z.object({
  daily: z.object({
    time: z.array(calendarDate),
    weather_code: z.array(numeric.nullable()),
    temperature_2m_max: z.array(numeric.nullable()),
    temperature_2m_min: z.array(numeric.nullable()),
    precipitation_sum: z.array(numeric.nullable()),
    wind_speed_10m_max: z.array(numeric.nullable()),
    uv_index_max: z.array(numeric.nullable()),
  }),
});

/** WMO 天气代码 → 中文。buildAdvice 靠“雨/雪/雾”这些字判断，所以措辞要含它们。 */
export function weatherCodeText(code: number | null): string {
  if (code === null) return "未知";
  if (code === 0) return "晴";
  if (code === 1) return "晴间多云";
  if (code === 2) return "多云";
  if (code === 3) return "阴";
  if (code === 45 || code === 48) return "雾";
  if (code >= 51 && code <= 57) return "小雨";
  if (code === 61 || code === 80) return "小雨";
  if (code === 63 || code === 81) return "中雨";
  if (code === 65 || code === 82) return "大雨";
  if (code === 66 || code === 67) return "冻雨";
  if (code === 71 || code === 77) return "小雪";
  if (code === 73) return "中雪";
  if (code === 75 || code === 86) return "大雪";
  if (code === 85) return "阵雪";
  if (code >= 95 && code <= 99) return "雷阵雨";
  return "未知";
}
/** 风速（公里/小时）→ 蒲福风级，和和风天气的“风力等级”一致 */
export function windScaleOf(kmh: number): number {
  return [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118].filter((limit) => kmh >= limit).length;
}
/** 「经度,纬度」→ 坐标；城市 ID（如 101091101）不是坐标，返回 undefined */
export function parseCoordinates(location: string): { longitude: number; latitude: number } | undefined {
  const match = /^(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(location);
  if (!match) return undefined;
  const longitude = Number(match[1]);
  const latitude = Number(match[2]);
  return Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90 ? { longitude, latitude } : undefined;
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

  async function requestFallback(location: string, city: string, date: string): Promise<WeatherForecast> {
    const point = parseCoordinates(location);
    if (!point && location !== config.defaultLocation) throw new ForecastError("unsupported_location");
    const fallbackPoint = point ?? (config.fallback || undefined);
    if (!fallbackPoint) throw new ForecastError("not_configured");
    const fallbackCity = point ? city : config.defaultCity ?? city;
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(fallbackPoint.latitude));
    url.searchParams.set("longitude", String(fallbackPoint.longitude));
    url.searchParams.set("daily", "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max,uv_index_max");
    url.searchParams.set("timezone", "Asia/Shanghai");
    url.searchParams.set("forecast_days", "3");
    url.searchParams.set("wind_speed_unit", "kmh");
    let response: Response;
    try { response = await fetchWeather(url.toString(), { signal: AbortSignal.timeout(8000) }); }
    catch (error) {
      const name = error instanceof Error ? error.name : "";
      throw new ForecastError(name === "AbortError" || name === "TimeoutError" ? "timeout" : "network_error");
    }
    if (!response.ok) throw new ForecastError("upstream_http");
    let json: unknown;
    try { json = await response.json(); } catch { throw new ForecastError("invalid_response"); }
    const parsed = openMeteoSchema.safeParse(json);
    if (!parsed.success) throw new ForecastError("invalid_response");
    const daily = parsed.data.daily;
    const index = daily.time.indexOf(date);
    if (index < 0) throw new ForecastError("target_date_missing");
    const low = daily.temperature_2m_min[index];
    const high = daily.temperature_2m_max[index];
    if (low == null || high == null || low > high) throw new ForecastError("invalid_response");
    const values: WeatherValues = {
      tempMin: Math.round(low), tempMax: Math.round(high),
      text: weatherCodeText(daily.weather_code[index] ?? null),
      windScale: windScaleOf(daily.wind_speed_10m_max[index] ?? 0),
      // 这个源的日预报没有湿度：用 0 参与“高温高湿”判断（即不触发），对外仍然给 null
      humidity: 0,
      uvIndex: Math.round(daily.uv_index_max[index] ?? 0),
      precipMm: Math.round((daily.precipitation_sum[index] ?? 0) * 10) / 10,
    };
    const band = temperatureBand((values.tempMin + values.tempMax) / 2);
    const advice = buildAdvice(values);
    const baseReason = `${values.tempMin}–${values.tempMax}℃，建议${band.layers}（${band.items.join("、")}）`;
    return {
      source: "live", provider: "open-meteo", city: fallbackCity, location: point ? location : config.defaultLocation ?? location, date, updatedAt: new Date(now()).toISOString(),
      ...values, humidity: null, band, advice, reason: advice.length ? `${baseReason}。${advice[0]}` : baseReason,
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
      ...data, advice: [...data.advice],
      band: data.band ? { ...data.band, items: [...data.band.items] } : null,
    });
    const hasPrimary = Boolean(config.apiHost?.trim() && config.apiKey?.trim());
    const fallback = config.fallback || undefined;
    if (!hasPrimary && !fallback) {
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
        data = hasPrimary
          ? await request(selectedLocation, selectedCity, date)
          : await requestFallback(selectedLocation, selectedCity, date);
        lastSuccess = data;
      } catch (error) {
        // 主天气源这次失败：换备用源再试一次；备用源也不行，才按原来的失败处理
        let recovered: WeatherForecast | undefined;
        let reason = error instanceof ForecastError ? error.reason : "invalid_response";
        if (hasPrimary && fallback) {
          try { recovered = await requestFallback(selectedLocation, selectedCity, date); }
          catch (fallbackError) {
            if (fallbackError instanceof ForecastError && fallbackError.reason === "unsupported_location") reason = fallbackError.reason;
          }
        }
        if (recovered) { data = recovered; lastSuccess = recovered; }
        else data = failure(selectedLocation, selectedCity, date, reason, lastSuccess);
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
      // 测试环境不访问外网
      fallback: env.WEATHER_FALLBACK && env.NODE_ENV !== "test" ? { longitude: env.WEATHER_LON, latitude: env.WEATHER_LAT } : false,
    } });
  }
  return defaultService.getForecast(location, city, day);
}
