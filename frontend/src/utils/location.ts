// 取大致位置，只用来查天气：不保存到服务器，也不用于别的。
// 拿不到（没授权、账号没有这个权限、开发者工具里）就返回空，后端会用默认城市，不影响使用。
const KEY = "chic.location";
const FRESH_MS = 6 * 3_600_000;
const RETRY_MS = 3_600_000;
interface Saved { at: number; value?: string; failedAt?: number }
let pending: Promise<string | undefined> | undefined;

function readSaved(): Saved | undefined {
  const raw = uni.getStorageSync(KEY);
  return raw && typeof raw === "object" && typeof (raw as Saved).at === "number" ? (raw as Saved) : undefined;
}

/** 形如「119.60,39.94」（经度,纬度，保留两位小数，约 1 公里）；没有位置时返回 undefined */
export function locationParam(): Promise<string | undefined> {
  // #ifdef MP-WEIXIN
  const saved = readSaved();
  const now = Date.now();
  if (saved?.value && now - saved.at < FRESH_MS) return Promise.resolve(saved.value);
  // 刚失败过就先别再弹授权了，过一小时再试；期间继续用上次的位置（如果有）
  if (saved?.failedAt && now - saved.failedAt < RETRY_MS) return Promise.resolve(saved.value);
  pending ??= new Promise<string | undefined>((resolve) => {
    const api = (uni as unknown as { getFuzzyLocation?: (options: Record<string, unknown>) => void }).getFuzzyLocation;
    if (typeof api !== "function") { resolve(saved?.value); return; }
    api.call(uni, {
      type: "wgs84",
      success: (result: { longitude: number; latitude: number }) => {
        const value = `${result.longitude.toFixed(2)},${result.latitude.toFixed(2)}`;
        uni.setStorageSync(KEY, { at: Date.now(), value } satisfies Saved);
        resolve(value);
      },
      fail: () => {
        uni.setStorageSync(KEY, { at: saved?.at ?? 0, value: saved?.value, failedAt: Date.now() } satisfies Saved);
        resolve(saved?.value);
      },
    });
  }).finally(() => { pending = undefined; });
  return pending;
  // #endif
  // #ifndef MP-WEIXIN
  return Promise.resolve(undefined);
  // #endif
}
