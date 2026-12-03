import { categoryLabels } from "./wardrobe.js";

// 衣物的价值统计：每次穿着成本、最划算和最不划算的、该整理出去的闲置衣物。纯函数，不依赖 env / db。

export interface ValueItem {
  id: number; category: string; subCategory: string | null; colorName: string | null; brand: string | null; material: string | null;
  purchasePrice: number | null; purchaseDate: string | null; wearCount: number; createdAt: number; stored: boolean;
  thumbUrl: string | null; imageUrl: string | null;
}
const DAY = 86_400_000;
const round1 = (value: number) => Math.round(value * 10) / 10;

/** 每次穿着成本：还没穿过按 1 次算，等于价格本身，不会出现除以 0 */
export function costPerWear(price: number, wears: number): number {
  return round1(price / Math.max(1, wears));
}

export interface ValueEntry {
  id: number; name: string; colorName: string | null; price: number; wears: number; costPerWear: number; thumbUrl: string | null; imageUrl: string | null;
}
export interface IdleEntry {
  id: number; name: string; category: string; colorName: string | null; brand: string | null; material: string | null;
  price: number | null; wears: number; idleDays: number; neverWorn: boolean; thumbUrl: string | null; imageUrl: string | null;
}
export interface ValueReport {
  priced: number; unpriced: number; totalSpent: number; totalWears: number; averageCostPerWear: number | null;
  best: ValueEntry[]; worst: ValueEntry[]; idle: IdleEntry[];
}

const nameOf = (item: ValueItem) => item.subCategory || categoryLabels[item.category as keyof typeof categoryLabels] || item.category;
const dayStart = (date: string) => Date.parse(`${date}T00:00:00+08:00`);

/**
 * lastWorn：衣物编号 → 最近一次穿的日期（YYYY-MM-DD）；today：今天（上海时区）。
 * 闲置：180 天没穿过；或者从没穿过、而且买下（或添加）已经超过 90 天。已收纳的不算闲置（本来就是不穿）。
 */
export function buildValueReport(items: readonly ValueItem[], lastWorn: ReadonlyMap<number, string>, today: string): ValueReport {
  const priced = items.filter((item) => item.purchasePrice != null && item.purchasePrice > 0);
  const entries: ValueEntry[] = priced.map((item) => ({
    id: item.id, name: nameOf(item), colorName: item.colorName, price: item.purchasePrice as number, wears: item.wearCount,
    costPerWear: costPerWear(item.purchasePrice as number, item.wearCount), thumbUrl: item.thumbUrl, imageUrl: item.imageUrl,
  }));
  const totalSpent = Math.round(entries.reduce((sum, entry) => sum + entry.price, 0) * 100) / 100;
  const totalWears = entries.reduce((sum, entry) => sum + entry.wears, 0);
  // 穿过至少 3 次才有资格评“最划算”，避免刚买的便宜东西占榜
  const best = entries.filter((entry) => entry.wears >= 3).sort((a, b) => a.costPerWear - b.costPerWear || b.wears - a.wears).slice(0, 3);
  const worst = entries.filter((entry) => entry.price >= 50).sort((a, b) => b.costPerWear - a.costPerWear || b.price - a.price).slice(0, 5)
    .filter((entry) => !best.some((good) => good.id === entry.id));

  const now = dayStart(today);
  const idle: IdleEntry[] = [];
  for (const item of items) {
    if (item.stored) continue;
    const last = lastWorn.get(item.id);
    const since = last ? dayStart(last) : item.purchaseDate ? dayStart(item.purchaseDate) : item.createdAt;
    if (!Number.isFinite(since)) continue;
    const idleDays = Math.max(0, Math.floor((now - since) / DAY));
    const neverWorn = !last && item.wearCount === 0;
    if (!(idleDays >= 180 || (neverWorn && idleDays >= 90))) continue;
    idle.push({
      id: item.id, name: nameOf(item), category: item.category, colorName: item.colorName, brand: item.brand, material: item.material,
      price: item.purchasePrice, wears: item.wearCount, idleDays, neverWorn, thumbUrl: item.thumbUrl, imageUrl: item.imageUrl,
    });
  }
  idle.sort((a, b) => (b.price ?? -1) - (a.price ?? -1) || b.idleDays - a.idleDays);
  return {
    priced: priced.length, unpriced: items.length - priced.length, totalSpent, totalWears,
    averageCostPerWear: priced.length ? costPerWear(totalSpent, totalWears) : null,
    best, worst, idle: idle.slice(0, 20),
  };
}
