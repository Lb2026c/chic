// 游客体验和邮箱注册要不要开放。纯逻辑，不依赖 env。
export type Toggle = "auto" | "0" | "1";
export function featureToggles(input: { production: boolean; wechatConfigured: boolean; allowGuest: Toggle; allowEmailSignup: Toggle }) {
  // auto：生产环境并且配好了微信登录，就只留微信登录；其余情况（本地开发、没配微信）保持开放，不然谁都进不来
  const on = (value: Toggle) => value === "1" || (value === "auto" && !(input.production && input.wechatConfigured));
  return { guest: on(input.allowGuest), emailSignup: on(input.allowEmailSignup) };
}
