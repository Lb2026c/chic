import { ref } from "vue";

// 断网时的兜底：衣橱、搭配这类“读”请求成功后把结果存在本地，下次连不上服务就显示上一次的内容。
// 缓存按用户隔离；退出登录、换账号都会清掉。只缓存 GET，不缓存任何写操作。
export const offlineState = ref(false);

const INDEX_KEY = "chic.cache.index";
const MAX_ENTRIES = 24;
const MAX_BYTES = 300_000;
const MAX_AGE = 7 * 24 * 3_600_000;
let owner = "";

export function setCacheOwner(id: string) {
  if (id !== owner) { owner = id; offlineState.value = false; }
}
function keyOf(path: string) {
  let hash = 5381;
  for (let index = 0; index < path.length; index++) hash = ((hash << 5) + hash + path.charCodeAt(index)) | 0;
  return `chic.cache.${owner}.${(hash >>> 0).toString(36)}.${path.length}`;
}
function readIndex(): string[] {
  const value = uni.getStorageSync(INDEX_KEY);
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export function writeCache(path: string, data: unknown) {
  if (!owner) return;
  try {
    const text = JSON.stringify({ at: Date.now(), data });
    if (text.length > MAX_BYTES) return;
    const key = keyOf(path);
    uni.setStorageSync(key, text);
    const index = [key, ...readIndex().filter((entry) => entry !== key)];
    for (const old of index.slice(MAX_ENTRIES)) uni.removeStorageSync(old);
    uni.setStorageSync(INDEX_KEY, index.slice(0, MAX_ENTRIES));
  } catch { /* 存储满了或不可用：不缓存就是了，不影响正常使用 */ }
}
export function readCache<T>(path: string): T | undefined {
  if (!owner) return undefined;
  try {
    const raw = uni.getStorageSync(keyOf(path));
    if (typeof raw !== "string" || !raw) return undefined;
    const parsed = JSON.parse(raw) as { at?: number; data?: T };
    if (typeof parsed.at !== "number" || Date.now() - parsed.at > MAX_AGE) return undefined;
    return parsed.data;
  } catch { return undefined; }
}
export function clearOfflineCache() {
  try {
    for (const key of readIndex()) uni.removeStorageSync(key);
    uni.removeStorageSync(INDEX_KEY);
  } catch { /* 忽略 */ }
  offlineState.value = false;
}
