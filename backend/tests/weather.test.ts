import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createWeatherService, forecastQuerySchema, temperatureBand, type WeatherForecast } from "../src/services/weather.js";

describe("temperatureBand", () => {
  const cases: Array<[number, string]> = [
    [30, "≥28℃"], [28, "≥28℃"],
    [22, "22–28℃"],
    [15, "15–22℃"],
    [8, "8–15℃"],
    [0, "0–8℃"],
    [-5, "<0℃"],
  ];
  for (const [temperature, label] of cases) {
    it(`${temperature}℃ 归入 ${label}`, () => {
      assert.equal(temperatureBand(temperature).label, label);
    });
  }
});

describe("forecastQuerySchema", () => {
  it("接受城市 ID 与有效经纬度", () => {
    assert.equal(forecastQuerySchema.safeParse({ location: "101091101" }).success, true);
    assert.equal(forecastQuerySchema.safeParse({ location: "116.4,39.9" }).success, true);
    assert.equal(forecastQuerySchema.safeParse({ location: "-73.98,40.7", day: "today" }).success, true);
  });
  it("拒绝越界经纬度、控制字符与多余字段", () => {
    assert.equal(forecastQuerySchema.safeParse({ location: "200,39.9" }).success, false, "经度超界");
    assert.equal(forecastQuerySchema.safeParse({ location: "116,95" }).success, false, "纬度超界");
    assert.equal(forecastQuerySchema.safeParse({ city: "北\n京" }).success, false, "城市含控制字符");
    assert.equal(forecastQuerySchema.safeParse({ location: "101091101", extra: 1 }).success, false, "strict 拒绝未知字段");
    assert.equal(forecastQuerySchema.safeParse({ day: "weekend" }).success, false);
  });
  it("day 缺省为 tomorrow", () => {
    assert.equal(forecastQuerySchema.parse({}).day, "tomorrow");
  });
});

function shanghaiDate(at: number, offsetDays = 0): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const part = (type: string) => Number(parts.find((value) => value.type === type)!.value);
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day") + offsetDays)).toISOString().slice(0, 10);
}

function qweatherResponse(fxDate: string, overrides: Record<string, unknown> = {}) {
  return {
    code: "200",
    updateTime: "2026-01-01T08:00+08:00",
    daily: [{ fxDate, tempMin: "12", tempMax: "22", textDay: "小雨", windScaleDay: "3", windScaleNight: 4, humidity: 85, uvIndex: 3, precip: 1.2, ...overrides }],
  };
}

function jsonResponse(value: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => value } as Response;
}

describe("createWeatherService", () => {
  const fixedNow = Date.UTC(2026, 0, 1, 2, 0, 0);

  it("未配置密钥时返回 unavailable 且不发起请求", async () => {
    let calls = 0;
    const service = createWeatherService({ config: {}, fetch: async () => { calls++; return jsonResponse(qweatherResponse(shanghaiDate(fixedNow, 1))); }, now: () => fixedNow });
    const data = await service.getForecast();
    assert.equal(data.source, "unavailable");
    assert.equal(data.failureReason, "not_configured");
    assert.equal(calls, 0);
    assert.deepEqual(data.advice, []);
  });

  it("成功拉取预报并生成穿衣建议", async () => {
    const service = createWeatherService({
      config: { apiKey: "k", apiHost: "https://api.example.com" },
      fetch: async () => jsonResponse(qweatherResponse(shanghaiDate(fixedNow, 1))),
      now: () => fixedNow,
    });
    const data = await service.getForecast();
    assert.equal(data.source, "live");
    assert.equal(data.tempMin, 12);
    assert.equal(data.windScale, 4, "昼夜风力取较大值");
    assert.equal(data.band?.label, "15–22℃");
    assert.ok(data.advice.some((line) => line.includes("雨")), "降雨应触发防雨建议");
    assert.ok(data.advice.some((line) => line.includes("温差")), "昼夜温差 ≥8℃ 应触发叠穿建议");
  });

  it("同一日期 30 分钟内命中缓存，不重复请求", async () => {
    let calls = 0;
    const service = createWeatherService({
      config: { apiKey: "k", apiHost: "https://api.example.com" },
      fetch: async () => { calls++; return jsonResponse(qweatherResponse(shanghaiDate(fixedNow, 1))); },
      now: () => fixedNow,
    });
    const first = await service.getForecast();
    const second = await service.getForecast("101091101", "秦皇岛", "tomorrow");
    assert.equal(calls, 1);
    assert.equal(second.source, "live");
    assert.notEqual(first, second, "返回副本而非同一对象");
  });

  it("上游失败后返回 unavailable，过期成功缓存降级为 stale", async () => {
    let clock = fixedNow;
    let fail = false;
    const service = createWeatherService({
      config: { apiKey: "k", apiHost: "https://api.example.com" },
      fetch: async () => fail ? jsonResponse({ code: "500" }, 500) : jsonResponse(qweatherResponse(shanghaiDate(clock, 1))),
      now: () => clock,
    });
    const live = await service.getForecast();
    assert.equal(live.source, "live");

    clock = fixedNow + 60_000;
    fail = true;
    const withinTtl = await service.getForecast();
    assert.equal(withinTtl.source, "live", "TTL 内命中缓存");

    clock = fixedNow + 31 * 60_000;
    const stale = await service.getForecast();
    assert.equal(stale.source, "stale");
    assert.equal(stale.failureReason, "upstream_http");
    assert.ok(stale.notice?.includes("缓存"));
  });

  it("响应缺少目标日期时报 target_date_missing", async () => {
    const service = createWeatherService({
      config: { apiKey: "k", apiHost: "https://api.example.com" },
      fetch: async () => jsonResponse(qweatherResponse("2099-12-31")),
      now: () => fixedNow,
    });
    const data = await service.getForecast() as WeatherForecast;
    assert.equal(data.source, "unavailable");
    assert.equal(data.failureReason, "target_date_missing");
  });
});
