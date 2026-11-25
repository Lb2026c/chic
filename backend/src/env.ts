import "dotenv/config";
import { z } from "zod";

const developmentSecret = "dev-only-secret-please-change-me-0123456789";
const origin = z.string().url().refine((value) => {
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password &&
    url.pathname === "/" && !url.search && !url.hash;
}, "必须填写不含路径、凭证或参数的 HTTP(S) origin").transform((value) => new URL(value).origin);

export function parseEnv(input: NodeJS.ProcessEnv) {
  return z.object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.string().min(1).default("./data/app.db"),
    BETTER_AUTH_SECRET: z.string().min(16).default(developmentSecret),
    BETTER_AUTH_URL: origin.default("http://localhost:3000"),
    FRONTEND_ORIGIN: origin.default("http://localhost:5173"),
    QWEATHER_API_KEY: z.string().trim().default(""),
    QWEATHER_API_HOST: z.string().trim().default("").transform((value, ctx) => {
      if (!value) return "";
      try {
        const url = new URL(value.includes("://") ? value : `https://${value}`);
        if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.port) throw new Error();
        return url.origin;
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "须为 HTTPS API 根地址或裸域名" });
        return z.NEVER;
      }
    }),
    QWEATHER_LOCATION: z.string().trim().min(1).max(32).default("101091101"),
    DEFAULT_CITY: z.string().trim().min(1).max(32).default("秦皇岛"),
    // 微信小程序：登录（wx.login 换 openid）和早晨提醒（订阅消息）。
    // 不填 APPSECRET：开发环境的微信登录走本地调试模式（用设备号冒充 openid），生产环境会拒绝；提醒功能不可用。
    WECHAT_APPID: z.string().trim().default(""),
    WECHAT_APPSECRET: z.string().trim().default(""),
    WECHAT_REMINDER_TEMPLATE_ID: z.string().trim().default(""),
    // 订阅消息模板里的字段名，取决于你在微信后台选的模板：weather=天气，advice=穿搭建议，date=日期（可不要）
    WECHAT_REMINDER_FIELDS: z.string().trim().default('{"weather":"thing1","advice":"thing2"}').transform((value, ctx) => {
      try {
        return z.record(z.enum(["weather", "advice", "date"]), z.string().regex(/^[a-z]+\d+$/)).parse(JSON.parse(value));
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: '须为 JSON，例如 {"weather":"thing1","advice":"thing2"}' });
        return z.NEVER;
      }
    }),
    // 没配和风天气（或和风这次失败）时，用不需要密钥的 Open-Meteo 兜底；坐标是没传位置时的默认城市（默认秦皇岛）。
    // Open-Meteo 的免费额度仅限非商业使用，正式商用请配好和风天气，或购买它的商业授权。
    WEATHER_FALLBACK: z.enum(["0", "1"]).default("1").transform((value) => value === "1"),
    WEATHER_LON: z.coerce.number().min(-180).max(180).default(119.5996),
    WEATHER_LAT: z.coerce.number().min(-90).max(90).default(39.9354),
    UPLOAD_DIR: z.string().min(1).default("./data/uploads"),
    // 前面有几层反向代理（Nginx/云网关）；0 表示直连。填错会导致限流按代理 IP 计数或被伪造 XFF 绕过
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    // 每 IP 每分钟：游客创建次数 / 写操作（POST、PUT、PATCH、DELETE）次数
    GUEST_RATE_MAX: z.coerce.number().int().min(1).max(10_000).default(10),
    WRITE_RATE_MAX: z.coerce.number().int().min(1).max(10_000).default(60),
  }).superRefine((value, ctx) => {
    if (value.NODE_ENV !== "production") return;
    if (value.BETTER_AUTH_SECRET === developmentSecret || value.BETTER_AUTH_SECRET.length < 32) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["BETTER_AUTH_SECRET"], message: "生产环境必须使用至少32字符的独立随机密钥" });
    }
    for (const key of ["BETTER_AUTH_URL", "FRONTEND_ORIGIN"] as const) {
      if (!value[key].startsWith("https://")) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: "生产环境必须使用HTTPS" });
    }
  }).parse(input);
}

export const env = parseEnv(process.env);
export const isProd = env.NODE_ENV === "production";
