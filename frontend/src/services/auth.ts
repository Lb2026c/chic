import type { User } from "../types/api";
import { ApiError, apiRequest, authRequest, guestRequest, hasStoredSession, requestRaw, businessUrl, setToken, clearToken, getToken } from "./http";
import { deviceId } from "../utils/device";

export async function guestLogin(): Promise<User> {
  const result = await guestRequest<{ user: User }>();
  return result.user;
}
export async function signIn(email: string, password: string): Promise<User> {
  const result = await authRequest<{ user: User }>("/sign-in/email", { method: "POST", data: { email, password } });
  return result.user;
}
export async function signUp(name: string, email: string, password: string): Promise<User> {
  const result = await authRequest<{ user: User }>("/sign-up/email", { method: "POST", data: { name, email, password } });
  return result.user;
}
export async function currentUser(): Promise<User> {
  // 本地没有会话时直接判定未登录，避免控制台出现一条必然失败的 401 请求
  if (!hasStoredSession()) throw new ApiError("未登录", 401);
  return apiRequest<User>("/auth/me");
}
export async function signOut(): Promise<void> {
  // 微信登录的会话用令牌：先让服务端作废令牌，再清掉本地的
  if (getToken()) {
    try { await requestRaw(businessUrl("/auth/token"), { method: "DELETE" }); } catch { /* 离线也要能退出，本地清掉就行 */ }
    clearToken();
  }
  try { await authRequest<unknown>("/sign-out", { method: "POST" }); } catch (error) { if (!(error instanceof ApiError) || error.status !== 401) throw error; }
}

/** 微信一键登录：只有小程序里能用。游客状态下登录会把游客的衣橱并入微信账号。 */
export function wechatAvailable(): boolean {
  let available = false;
  // #ifdef MP-WEIXIN
  available = true;
  // #endif
  return available;
}
export async function wechatLogin(): Promise<User> {
  const code = await new Promise<string>((resolve, reject) => {
    uni.login({ provider: "weixin", success: (result) => (result.code ? resolve(result.code) : reject(new Error("微信没有返回登录凭证"))), fail: () => reject(new Error("无法调用微信登录")) });
  });
  const result = await apiRequest<{ token: string; user: User }>("/auth/wechat", { method: "POST", data: { code, deviceId: deviceId() } });
  setToken(result.token);
  return result.user;
}
