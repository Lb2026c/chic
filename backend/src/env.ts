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
    UPLOAD_DIR: z.string().min(1).default("./data/uploads"),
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
