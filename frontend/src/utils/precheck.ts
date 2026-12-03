// 从“今天穿什么”点“买前参考”：把想买的那一件（类别、颜色、款式）带到衣橱页的“买前参考”里，打开就自动查。
// 用本地存储传，和 utils/segment.ts 一样的做法；取出后立即清除，只用一次。纯函数部分单独导出，方便测试。

export interface PrecheckSeed { category: string; color?: string; name?: string }
const KEY = "chic.precheck.seed";
const CATEGORIES = ["top", "bottom", "dress", "outerwear", "shoes", "bag", "accessory"];

/** 只收认得的类别；颜色和款式去掉首尾空格并限长，别的一律忽略。 */
export function sanitizeSeed(value: unknown): PrecheckSeed | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const category = typeof raw.category === "string" ? raw.category : "";
  if (!CATEGORIES.includes(category)) return null;
  const clean = (input: unknown, max: number) => (typeof input === "string" ? input.replace(/\s+/g, "").slice(0, max) : "");
  const color = clean(raw.color, 16);
  const name = clean(raw.name, 24);
  return { category, ...(color ? { color } : {}), ...(name ? { name } : {}) };
}

export function setPrecheckSeed(seed: PrecheckSeed) {
  const safe = sanitizeSeed(seed);
  if (safe) uni.setStorageSync(KEY, safe);
}
/** 有没有等着被取走的预填。 */
export const hasPrecheckSeed = (): boolean => Boolean(uni.getStorageSync(KEY));
export function takePrecheckSeed(): PrecheckSeed | null {
  const value = uni.getStorageSync(KEY);
  if (value) uni.removeStorageSync(KEY);
  return sanitizeSeed(value);
}
