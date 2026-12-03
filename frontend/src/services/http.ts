import type { Envelope } from "../types/api";
import { clearImageCache } from "./imageCache";
import { clearOfflineCache, offlineState, readCache, writeCache } from "./offline";

const API_BASE = (import.meta.env?.VITE_API_BASE as string | undefined)?.replace(/\/$/, "") || "";
const CLIENT_ORIGIN = import.meta.env?.VITE_CLIENT_ORIGIN || "http://localhost:5173";
let isH5 = false;
// #ifdef H5
isH5 = true;
// #endif

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: number, readonly traceId?: string) {
    super(message); this.name = "ApiError";
  }
}
// cache：读请求成功后存一份，连不上服务时用它兜底（只对 GET 生效）
export type RequestOptions = { method?: string; data?: unknown; headers?: Record<string, string>; timeout?: number; cache?: boolean };
const TOKEN_KEY = "chic.session.token";
// 微信登录得到的令牌；小程序里的 Cookie 靠自己维护，真机上不如令牌稳
export function getToken(): string {
  if (isH5) return ""; // 网页版用浏览器的 Cookie，不用令牌
  const value = uni.getStorageSync(TOKEN_KEY);
  return typeof value === "string" ? value : "";
}
export function setToken(token: string) { if (!isH5) uni.setStorageSync(TOKEN_KEY, token); }
export function clearToken() { if (!isH5) uni.removeStorageSync(TOKEN_KEY); }
export function isWebPlatform() { return isH5; }
export function businessUrl(path: string) { return `${API_BASE}/api/v1${path}`; }
export function assetUrl(path: string) { return `${API_BASE}${path}`; }
export function clientHeaders(): Record<string, string> {
  if (isH5) return {};
  const cookies = uni.getStorageSync("chic.session.cookies") as string | undefined;
  const token = getToken();
  return { Origin: CLIENT_ORIGIN, ...(token ? { Authorization: `Bearer ${token}` } : cookies ? { Cookie: cookies } : {}) };
}
// 是否有可能已登录。小程序/App 的会话 Cookie 存在本地，没有就必然是未登录，不必发请求；
// H5 的会话 Cookie 是 HttpOnly，读不到，只能请求后判断。
export function hasStoredSession(): boolean {
  if (isH5) return true;
  return hasCookieSession() || Boolean(getToken());
}
// 有没有 Cookie 会话（游客、邮箱登录）。微信登录只有令牌，没有 Cookie。
export function hasCookieSession(): boolean {
  if (isH5) return true;
  return Boolean(uni.getStorageSync("chic.session.cookies"));
}
export function clearCookies() {
  clearImageCache();
  clearOfflineCache();
  if (!isH5) { uni.removeStorageSync("chic.session.cookies"); clearToken(); }
}

function saveCookies(result: UniApp.RequestSuccessCallbackResult) {
  if (isH5) return;
  const raw = (result as UniApp.RequestSuccessCallbackResult & { cookies?: string[] }).cookies;
  const cookies = raw?.length ? raw : Object.entries(result.header ?? {}).filter(([key]) => key.toLowerCase() === "set-cookie").flatMap(([, value]) => String(value).split(/,(?=\s*[^;,=\s]+=)/));
  if (!cookies.length) return;
  const jar = new Map<string, string>();
  for (const value of String(uni.getStorageSync("chic.session.cookies") || "").split("; ")) {
    const index = value.indexOf("=");
    if (index > 0) jar.set(value.slice(0, index), value.slice(index + 1));
  }
  for (const value of cookies) {
    const [pair] = value.split(";");
    const index = pair.indexOf("=");
    if (index < 1) continue;
    const key = pair.slice(0, index).trim();
    if (/max-age=0(?:;|$)/i.test(value) || !pair.slice(index + 1)) jar.delete(key);
    else jar.set(key, pair.slice(index + 1));
  }
  uni.setStorageSync("chic.session.cookies", [...jar].map(([key, value]) => `${key}=${value}`).join("; "));
}

export async function requestRaw<T>(url: string, options: RequestOptions = {}): Promise<T> {
  let status: number;
  let data: unknown;
  // #ifdef H5
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeout ?? 15_000);
  try {
    const isBinary = options.data instanceof Blob || options.data instanceof ArrayBuffer;
    const response = await fetch(url, {
      method: options.method ?? "GET", credentials: "include", signal: controller.signal,
      headers: { ...(!isBinary && options.data !== undefined ? { "Content-Type": "application/json" } : {}), ...options.headers },
      body: options.data === undefined ? undefined : isBinary ? options.data as Blob | ArrayBuffer : JSON.stringify(options.data),
    });
    status = response.status;
    const text = await response.text();
    try { data = JSON.parse(text); } catch { throw new ApiError("服务器返回了无法识别的响应", status); }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(error instanceof Error && error.name === "AbortError" ? "请求超时，请重试" : "无法连接服务，请检查后端是否启动", 0);
  } finally { clearTimeout(timer); }
  // #endif
  // #ifndef H5
  if (!isH5) {
    const result = await new Promise<UniApp.RequestSuccessCallbackResult>((resolve, reject) => {
      uni.request({
        url, method: (options.method ?? "GET") as UniApp.RequestOptions["method"],
        data: options.data as UniApp.RequestOptions["data"],
        header: { "Content-Type": "application/json", ...clientHeaders(), ...options.headers },
        timeout: options.timeout ?? 15_000,
        success: resolve,
        fail: () => reject(new ApiError("无法连接服务，请检查 API 地址及网络", 0)),
      });
    });
    saveCookies(result);
    status = result.statusCode;
    data = result.data;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch { throw new ApiError("服务器响应格式错误", status); }
    }
  }
  // #endif
  const body = data as { message?: string; code?: number; traceId?: string } | undefined;
  if (status! < 200 || status! >= 300) {
    // 登录、退出这几个认证接口自己返回的 401（密码错误、令牌已失效）就是它们的正常结果，不代表“当前会话过期”：
    // 否则输错一次密码会把已登录的人踢下线，退出登录时还会触发一次静默重新登录
    const authEndpoint = /\/api\/auth\/|\/api\/v1\/auth\/(?:wechat|guest|token)(?:\?|$)/.test(url);
    if (status! === 401 && !authEndpoint) uni.$emit("chic:unauthorized");
    throw new ApiError(body?.message || `请求失败 (${status!})`, status!, body?.code, body?.traceId);
  }
  return data as T;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const cacheable = options.cache === true && (options.method ?? "GET") === "GET";
  try {
    const body = await requestRaw<Envelope<T>>(businessUrl(path), options);
    if (!body || body.code !== 0) throw new ApiError(body?.message || "服务返回格式错误", 200, body?.code, body?.traceId);
    if (cacheable) { writeCache(path, body.data); offlineState.value = false; }
    return body.data;
  } catch (error) {
    // status 0 才是「连不上服务」；服务器明确返回的错误（401、404……）不能用旧数据糊弄过去
    if (cacheable && error instanceof ApiError && error.status === 0) {
      const saved = readCache<T>(path);
      if (saved !== undefined) { offlineState.value = true; return saved; }
    }
    throw error;
  }
}
export const authRequest = <T>(path: string, options: RequestOptions = {}) => requestRaw<T>(`${API_BASE}/api/auth${path}`, options);
export const guestRequest = <T>() => requestRaw<T>(businessUrl("/auth/guest"), { method: "POST" });
