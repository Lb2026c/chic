import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { anonymous } from "better-auth/plugins";
import { db } from "./db/index.js";
import * as schema from "./db/schema.js";
import { emailSignupEnabled, env } from "./env.js";
import { moveUserData } from "./lib/link-account.js";

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "sqlite", schema }),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: [env.FRONTEND_ORIGIN],
  emailAndPassword: {
    enabled: true,
    // 生产环境且配了微信登录时，不再开放邮箱注册（没有邮箱验证，也没有找回密码）；已有邮箱账号仍可登录
    disableSignUp: !emailSignupEnabled,
    autoSignIn: true,
    minPasswordLength: 8,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: { enabled: env.NODE_ENV !== "test", window: 60, max: 60 },
  // 仅在确有可信反向代理时才读取 XFF；直连时信任它会让客户端伪造 IP 绕过限流
  ...(env.TRUST_PROXY > 0 ? { advanced: { ipAddress: { ipAddressHeaders: ["x-forwarded-for"] } } } : {}),
  plugins: [anonymous({
    onLinkAccount: async ({ anonymousUser, newUser }) => {
      const previousId = anonymousUser.user.id;
      const nextId = newUser.user.id;
      if (previousId === nextId || newUser.user.isAnonymous) return;
      // better-auth 随后会删除游客账号，外键是级联删除：迁移逻辑见 moveUserData，新增带 user_id 的表要同步加到那里。
      moveUserData(previousId, nextId);
    },
  })],
});

export type Session = typeof auth.$Infer.Session;