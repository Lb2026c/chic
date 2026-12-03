import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createWeatherService, parseCoordinates, weatherCodeText, windScaleOf } from "../src/services/weather.js";

const NOW = Date.parse("2026-11-25T09:00:00+08:00");
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

function openMeteo(overrides: Record<string, unknown> = {}) {
  return {
    daily: {
      time: ["2026-11-25", "2026-11-26", "2026-11-27"],
      weather_code: [3, 61, 0],
      temperature_2m_max: [9.4, 12.6, 15],
      temperature_2m_min: [1.2, 4.5, 6],
      precipitation_sum: [0, 3.26, 0],
      wind_speed_10m_max: [14, 31, 4],
      uv_index_max: [1.4, 0.6, 3.2],
      ...overrides,
    },
  };
}
const calls: string[] = [];
function service(options: { primary?: boolean; fallback?: boolean; fetch: (url: string) => Response | Promise<Response> }) {
  return createWeatherService({
    config: {
      ...(options.primary ? { apiKey: "k", apiHost: "https://example.qweatherapi.com" } : {}),
      defaultLocation: "101091101", defaultCity: "秦皇岛",
      fallback: options.fallback === false ? false : { longitude: 119.5996, latitude: 39.9354 },
    },
    now: () => NOW,
    fetch: (async (url: string | URL | Request) => { calls.push(String(url)); return options.fetch(String(url)); }) as typeof fetch,
  });
}

describe("备用天气源 Open-Meteo", () => {
  it("没配和风天气也能给出预报：温度取整、天气文字、风级、降水", async () => {
    calls.length = 0;
    const result = await service({ fetch: () => json(openMeteo()) }).getForecast(undefined, undefined, "today");
    assert.equal(result.source, "live");
    assert.equal(result.provider, "open-meteo");
    assert.equal(result.date, "2026-11-25");
    assert.deepEqual([result.tempMin, result.tempMax], [1, 9]);
    assert.equal(result.text, "阴");
    assert.equal(result.windScale, 3);
    assert.equal(result.humidity, null, "这个源没有湿度，不能编一个");
    assert.equal(result.uvIndex, 1);
    assert.equal(result.band?.label, "0–8℃");
    assert.equal(result.city, "秦皇岛");
    assert.match(calls[0] ?? "", /latitude=39\.9354/);
    assert.match(calls[0] ?? "", /longitude=119\.5996/);
    assert.match(calls[0] ?? "", /timezone=Asia%2FShanghai/);
  });

  it("明天的预报按日期取；有雨时给出带伞的建议", async () => {
    const result = await service({ fetch: () => json(openMeteo()) }).getForecast(undefined, undefined, "tomorrow");
    assert.equal(result.date, "2026-11-26");
    assert.equal(result.text, "小雨");
    assert.equal(result.precipMm, 3.3);
    assert.ok(result.advice.some((line) => line.includes("带伞")));
    assert.equal(result.windScale, 5);
  });

  it("请求里传了「经度,纬度」就用它，不用默认城市", async () => {
    calls.length = 0;
    const result = await service({ fetch: () => json(openMeteo()) }).getForecast("121.47,31.23", "当前位置", "today");
    assert.match(calls[0] ?? "", /latitude=31\.23/);
    assert.match(calls[0] ?? "", /longitude=121\.47/);
    assert.equal(result.city, "当前位置");
  });

  it("备用源不能把无法解析的城市 ID 静默换成默认城市天气", async () => {
    calls.length = 0;
    const result = await service({ fetch: () => json(openMeteo()) }).getForecast("101020100", "上海", "today");
    assert.equal(result.source, "unavailable");
    assert.equal(result.failureReason, "unsupported_location");
    assert.equal(calls.length, 0, "不能拿秦皇岛天气冒充上海天气");
  });

  it("默认城市 ID 使用备用坐标时，返回配置里的默认城市名", async () => {
    const result = await service({ fetch: () => json(openMeteo()) }).getForecast("101091101", "错误城市名", "today");
    assert.equal(result.source, "live");
    assert.equal(result.city, "秦皇岛");
    assert.equal(result.location, "101091101");
  });

  it("没有备用源、也没配和风：还是原来的“未配置”", async () => {
    const result = await service({ fallback: false, fetch: () => json(openMeteo()) }).getForecast(undefined, undefined, "today");
    assert.equal(result.source, "unavailable");
    assert.equal(result.failureReason, "not_configured");
  });

  it("备用源出错时按真实原因报告：网络、HTTP、格式、日期缺失", async () => {
    const reason = async (fetch: () => Response | Promise<Response>) => (await service({ fetch }).getForecast(undefined, undefined, "today")).failureReason;
    assert.equal(await reason(() => { throw new Error("offline"); }), "network_error");
    assert.equal(await reason(() => json({}, 500)), "upstream_http");
    assert.equal(await reason(() => json({ nope: true })), "invalid_response");
    assert.equal(await reason(() => json(openMeteo({ time: ["2026-12-01"], temperature_2m_max: [1], temperature_2m_min: [0], weather_code: [0], precipitation_sum: [0], wind_speed_10m_max: [0], uv_index_max: [0] }))), "target_date_missing");
    assert.equal(await reason(() => json(openMeteo({ temperature_2m_max: [null, null, null] }))), "invalid_response", "没有温度就不算预报");
    assert.equal(await reason(() => json(openMeteo({ temperature_2m_max: [1, 1, 1], temperature_2m_min: [5, 5, 5] }))), "invalid_response", "最低温高于最高温");
  });

  it("配了和风天气时优先用它；它失败了才换备用源", async () => {
    calls.length = 0;
    const qweather = (date: string) => json({ code: "200", updateTime: "2026-11-25T08:00+08:00", daily: [{ fxDate: date, tempMin: "10", tempMax: "20", textDay: "晴", windScaleDay: "2", windScaleNight: "2", humidity: 40, uvIndex: 2, precip: 0 }] });
    const good = await service({ primary: true, fetch: (url) => (url.includes("qweatherapi") ? qweather("2026-11-25") : json(openMeteo())) }).getForecast(undefined, undefined, "today");
    assert.equal(good.provider, undefined, "和风的结果不带 provider");
    assert.equal(good.humidity, 40);
    assert.ok(calls.every((url) => url.includes("qweatherapi")), "和风成功就不会去请求备用源");

    calls.length = 0;
    const broken = await service({ primary: true, fetch: (url) => (url.includes("qweatherapi") ? json({}, 503) : json(openMeteo())) }).getForecast(undefined, undefined, "today");
    assert.equal(broken.source, "live");
    assert.equal(broken.provider, "open-meteo");
    assert.equal(calls.length, 2);

    const both = await service({ primary: true, fetch: (url) => (url.includes("qweatherapi") ? json({}, 503) : json({}, 500)) }).getForecast(undefined, undefined, "today");
    assert.equal(both.source, "unavailable");
    assert.equal(both.failureReason, "upstream_http");
  });

  it("同一地点、同一天 30 分钟内只请求一次", async () => {
    calls.length = 0;
    const one = service({ fetch: () => json(openMeteo()) });
    await Promise.all([one.getForecast(undefined, undefined, "today"), one.getForecast(undefined, undefined, "today"), one.getForecast(undefined, undefined, "today")]);
    await one.getForecast(undefined, undefined, "today");
    assert.equal(calls.length, 1);
  });
});

describe("天气辅助函数", () => {
  it("天气代码转中文", () => {
    assert.deepEqual([0, 2, 3, 45, 63, 75, 95, null, 999].map((code) => weatherCodeText(code)), ["晴", "多云", "阴", "雾", "中雨", "大雪", "雷阵雨", "未知", "未知"]);
  });
  it("风速换算成风级", () => {
    assert.deepEqual([0, 0.9, 1, 14, 31, 50, 61.9, 62, 150].map(windScaleOf), [0, 0, 1, 3, 5, 7, 7, 8, 12]);
  });
  it("只把「经度,纬度」当坐标，城市 ID 不是", () => {
    assert.deepEqual(parseCoordinates("119.60,39.94"), { longitude: 119.6, latitude: 39.94 });
    assert.deepEqual(parseCoordinates("-73.98,40.7"), { longitude: -73.98, latitude: 40.7 });
    assert.equal(parseCoordinates("101091101"), undefined);
    assert.equal(parseCoordinates("200,39"), undefined);
    assert.equal(parseCoordinates("119,95"), undefined);
  });
});
