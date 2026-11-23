import type { Envelope } from "../types/api";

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
export type RequestOptions = { method?: string; data?: unknown; headers?: Record<string, string>; timeout?: number };
export function isWebPlatform() { return isH5; }
export function businessUrl(path: string) { return `${API_BASE}/api/v1${path}`; }
export function assetUrl(path: string) { return `${API_BASE}${path}`; }
export function clientHeaders(): Record<string, string> {
  if (isH5) return {};
  const cookies = uni.getStorageSync("chic.session.cookies") as string | undefined;
  return { Origin: CLIENT_ORIGIN, ...(cookies ? { Cookie: cookies } : {}) };
}
export function clearCookies() {
  if (!isH5) uni.removeStorageSync("chic.session.cookies");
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
    if (status! === 401) uni.$emit("chic:unauthorized");
    throw new ApiError(body?.message || `请求失败 (${status!})`, status!, body?.code, body?.traceId);
  }
  return data as T;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const body = await requestRaw<Envelope<T>>(businessUrl(path), options);
  if (!body || body.code !== 0) throw new ApiError(body?.message || "服务返回格式错误", 200, body?.code, body?.traceId);
  return body.data;
}
export const authRequest = <T>(path: string, options: RequestOptions = {}) => requestRaw<T>(`${API_BASE}/api/auth${path}`, options);
export const guestRequest = <T>() => requestRaw<T>(businessUrl("/auth/guest"), { method: "POST" });
