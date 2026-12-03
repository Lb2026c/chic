// 衣橱体检、换季、买前参考、出行打包、体感校准的纯逻辑。不依赖 env / db。
import { buildCombos, colorFamily, combosFor, compatible, type StyleItem } from "./style.js";
import { findDuplicates, normalizeColor } from "./wardrobe.js";

export const categoryNames: Readonly<Record<string, string>> = {
  top: "上装", bottom: "下装", dress: "连衣裙", outerwear: "外套", shoes: "鞋", bag: "包", accessory: "配饰",
};
export const seasonNames: Readonly<Record<string, string>> = { spring: "春", summer: "夏", autumn: "秋", winter: "冬" };
export type SeasonKey = "spring" | "summer" | "autumn" | "winter";

export interface InsightItem extends StyleItem {
  createdAt: number;
  laundry: boolean;
  stored: boolean;
  thumbUrl: string | null;
  imageUrl: string | null;
}
export interface WearStat { count: number; last: string | null }
export interface Brief { id: number; category: string; name: string; colorName: string | null; thumbUrl: string | null; imageUrl: string | null }

export function brief(item: InsightItem): Brief {
  return { id: item.id, category: item.category, name: item.subCategory || categoryNames[item.category] || item.category, colorName: item.colorName, thumbUrl: item.thumbUrl, imageUrl: item.imageUrl };
}

const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" });
/** 上海时区的 YYYY-MM-DD。 */
export function dateInShanghai(at: number = Date.now()): string {
  // 用 formatToParts 自己拼：不依赖某个语言环境的输出格式（精简版 ICU 的 Node 里 en-CA 会输出 11/27/2026）
  const parts = dateFormat.formatToParts(at);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function seasonOfMonth(month: number): SeasonKey {
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  if (month >= 9 && month <= 11) return "autumn";
  return "winter";
}
const DAY = 86_400_000;

// ---------- 衣橱体检 ----------
export interface HealthReport {
  total: number;
  score: number;
  byCategory: Array<{ category: string; label: string; count: number }>;
  colors: Array<{ name: string; count: number }>;
  dominantColor: { name: string; share: number } | null;
  sameKind: Array<{ name: string; count: number }>;
  seasons: Record<SeasonKey, number>;
  idleCount: number;
  idle: Brief[];
  gaps: string[];
  suggestions: string[];
}

export function healthReport(items: readonly InsightItem[], outfitCount: ReadonlyMap<number, number>, wear: ReadonlyMap<number, WearStat>, now: number = Date.now()): HealthReport {
  const total = items.length;
  const byCategory = Object.keys(categoryNames).map((category) => ({ category, label: categoryNames[category] as string, count: items.filter((item) => item.category === category).length })).filter((row) => row.count > 0);
  const colorCounts = new Map<string, { label: string; count: number }>();
  for (const item of items) {
    const key = normalizeColor(item.colorName);
    if (!key) continue;
    const entry = colorCounts.get(key) ?? { label: item.colorName as string, count: 0 };
    entry.count += 1;
    colorCounts.set(key, entry);
  }
  const colors = [...colorCounts.values()].sort((a, b) => b.count - a.count).slice(0, 6).map((entry) => ({ name: entry.label, count: entry.count }));
  const colored = [...colorCounts.values()].reduce((sum, entry) => sum + entry.count, 0);
  const top = colors[0];
  const dominantColor = top && colored >= 5 ? { name: top.name, share: Math.round((top.count / colored) * 100) } : null;

  const kinds = new Map<string, { label: string; count: number }>();
  for (const item of items) {
    const name = (item.subCategory ?? "").trim();
    if (!name) continue;
    const key = `${item.category}|${name.toLowerCase()}|${normalizeColor(item.colorName)}`;
    const entry = kinds.get(key) ?? { label: `${item.colorName ?? ""}${name}`, count: 0 };
    entry.count += 1;
    kinds.set(key, entry);
  }
  const sameKind = [...kinds.values()].filter((entry) => entry.count >= 3).sort((a, b) => b.count - a.count).slice(0, 4).map((entry) => ({ name: entry.label, count: entry.count }));

  const seasons: Record<SeasonKey, number> = { spring: 0, summer: 0, autumn: 0, winter: 0 };
  for (const item of items) for (const season of item.seasons ?? []) if (season in seasons) seasons[season as SeasonKey] += 1;

  const idleAll = items.filter((item) => !item.stored && (outfitCount.get(item.id) ?? 0) === 0 && (wear.get(item.id)?.count ?? 0) === 0 && now - item.createdAt > 30 * DAY);
  const idle = idleAll.slice(0, 6).map(brief);

  const count = (category: string) => items.filter((item) => item.category === category).length;
  const gaps: string[] = [];
  if (total >= 1) {
    if (count("top") + count("dress") < 3) gaps.push("上装偏少，至少备 3 件能换着穿的");
    if (count("bottom") + count("dress") < 2) gaps.push("下装偏少，至少备 2 条");
    if (count("shoes") < 2) gaps.push("鞋偏少，通勤和休闲各一双更方便");
    if (count("outerwear") < 1) gaps.push("还没有外套，换季和降温时没得穿");
    if (!items.some((item) => item.category === "top" && colorFamily(item) === "neutral")) gaps.push("缺少黑白灰、米色这类百搭的上装");
    if (!items.some((item) => item.category === "bottom" && colorFamily(item) === "neutral")) gaps.push("缺少深色或百搭的下装，如牛仔裤、黑色长裤");
  }

  const suggestions: string[] = [];
  if (dominantColor && dominantColor.share >= 50) suggestions.push(`${dominantColor.name}占了 ${dominantColor.share}%，颜色比较单一，可以补一两件不同色的`);
  for (const group of sameKind.slice(0, 2)) suggestions.push(`${group.name}有 ${group.count} 件，再买之前先想想是否真的需要`);
  if (idleAll.length >= 3 && total > 0 && idleAll.length / total >= 0.3) suggestions.push(`${idleAll.length} 件衣物从没搭配或穿过，可以先从这些里选`);
  if (!suggestions.length && !gaps.length && total >= 3) suggestions.push("衣橱结构比较均衡，继续保持");

  let score = 100;
  score -= Math.min(40, gaps.length * 8);
  if (dominantColor && dominantColor.share >= 50) score -= 10;
  if (total > 0 && idleAll.length / total >= 0.4) score -= 15;
  score -= Math.min(15, sameKind.length * 5);
  if (total < 1) score = 0;

  return { total, score: Math.max(0, score), byCategory, colors, dominantColor, sameKind, seasons, idleCount: idleAll.length, idle, gaps, suggestions };
}

// ---------- 换季整理 ----------
export interface SeasonPlan { current: SeasonKey; upcoming: SeasonKey; currentLabel: string; upcomingLabel: string; store: Brief[]; bringOut: Brief[] }
export function seasonPlan(items: readonly InsightItem[], today: string): SeasonPlan {
  const month = Number(today.slice(5, 7));
  const current = seasonOfMonth(month);
  const upcoming = seasonOfMonth(month === 12 ? 1 : month + 1);
  const fitsNow = (item: InsightItem) => (item.seasons ?? []).some((season) => season === current || season === upcoming);
  const limited = (item: InsightItem) => (item.seasons ?? []).length > 0 && (item.seasons ?? []).length < 4;
  return {
    current, upcoming, currentLabel: seasonNames[current] as string, upcomingLabel: seasonNames[upcoming] as string,
    store: items.filter((item) => !item.stored && limited(item) && !fitsNow(item)).map(brief),
    bringOut: items.filter((item) => item.stored && limited(item) && fitsNow(item)).map(brief),
  };
}

// ---------- 买前参考 ----------
export interface Probe { category: string; subCategory?: string | null; colorName?: string | null; colorHex?: string | null }
export interface PrecheckResult {
  similar: Array<Brief & { outfitCount: number; wearCount: number }>;
  similarCount: number;
  newCombos: number | null;
  verdict: "buy" | "think" | "skip";
  reasons: string[];
}
const VIRTUAL_ID = Number.MAX_SAFE_INTEGER;
export function precheck(items: readonly InsightItem[], probe: Probe, outfitCount: ReadonlyMap<number, number>, wear: ReadonlyMap<number, WearStat>): PrecheckResult {
  const probeFamily = colorFamily({ colorName: probe.colorName ?? null, colorHex: probe.colorHex ?? null });
  const probeColor = normalizeColor(probe.colorName);
  const matches = findDuplicates({ category: probe.category, subCategory: probe.subCategory, colorName: probe.colorName, colorHex: probe.colorHex },
    items.map((item) => ({ id: item.id, category: item.category, subCategory: item.subCategory, colorName: item.colorName, colorHex: item.colorHex, brand: null, imageUrl: item.imageUrl, thumbUrl: item.thumbUrl })), 50);
  const byId = new Map(items.map((item) => [item.id, item]));
  const similarItems = new Map<number, InsightItem>();
  for (const match of matches) { const found = byId.get(match.item.id); if (found) similarItems.set(found.id, found); }
  // 名称没填或对不上时，退一步：同类别且颜色一致（非中性色按色系，中性色按具体颜色名）
  for (const item of items) {
    if (item.category !== probe.category || similarItems.has(item.id)) continue;
    if (probe.subCategory && item.subCategory && !item.subCategory.includes(probe.subCategory) && !probe.subCategory.includes(item.subCategory)) continue;
    const sameColor = probeColor ? normalizeColor(item.colorName) === probeColor : probeFamily !== "unknown" && probeFamily !== "neutral" && colorFamily(item) === probeFamily;
    if (sameColor) similarItems.set(item.id, item);
  }
  const similarAll = [...similarItems.values()];
  const similar = similarAll.slice(0, 6).map((item) => ({ ...brief(item), outfitCount: outfitCount.get(item.id) ?? 0, wearCount: wear.get(item.id)?.count ?? 0 }));
  const unusedSimilar = similarAll.filter((item) => (outfitCount.get(item.id) ?? 0) === 0 && (wear.get(item.id)?.count ?? 0) === 0).length;

  const evaluable = ["top", "bottom", "dress", "outerwear", "shoes"].includes(probe.category);
  let newCombos: number | null = null;
  if (evaluable) {
    const virtual: InsightItem = { id: VIRTUAL_ID, category: probe.category, subCategory: probe.subCategory ?? null, colorName: probe.colorName ?? null, colorHex: probe.colorHex ?? null, createdAt: 0, laundry: false, stored: false, thumbUrl: null, imageUrl: null };
    const result = buildCombos([...items, virtual]);
    newCombos = combosFor(result, virtual).length;
  }

  const reasons: string[] = [];
  let verdict: PrecheckResult["verdict"] = "think";
  if (items.length < 6) reasons.push("衣橱里的衣物还少，下面的判断参考价值有限");
  else if (!evaluable) reasons.push("包和配饰没法按搭配数评估，看看自己是否真的会用");
  if (similarAll.length) reasons.push(`已有 ${similarAll.length} 件类似的${unusedSimilar ? `，其中 ${unusedSimilar} 件还没搭配或穿过` : ""}`);
  if (newCombos !== null && items.length >= 6) reasons.push(newCombos === 0 ? "和现有衣物都不太好搭" : `买了能多搭出 ${newCombos} 套基础组合`);
  if (items.length >= 6 && evaluable) {
    if (similarAll.length >= 3 || newCombos === 0) verdict = "skip";
    else if (unusedSimilar >= 1) verdict = "think";
    else if ((newCombos ?? 0) >= 8) verdict = "buy";
  }
  return { similar, similarCount: similarAll.length, newCombos, verdict, reasons };
}

// ---------- 出行打包 ----------
export interface PackingParams { days: number; tempMin: number; tempMax: number; rain: boolean; purpose: "trip" | "business" | "outdoor" }
export interface PackingGroup { category: string; label: string; need: number; items: Brief[]; missing: number }
export interface PackingResult { groups: PackingGroup[]; outfits: number; notes: string[]; seasons: string[] }

export function seasonsForTemperature(tempMin: number, tempMax: number): SeasonKey[] {
  const average = (tempMin + tempMax) / 2;
  if (average < 8) return ["winter"];
  if (average < 16) return ["autumn", "winter", "spring"];
  if (average < 24) return ["spring", "autumn", "summer"];
  return ["summer"];
}
const purposeBonus: Record<PackingParams["purpose"], RegExp> = {
  trip: /休闲|舒适|百搭/,
  business: /衬衫|西裤|西装|皮鞋|乐福|正装|通勤/,
  outdoor: /运动|冲锋|速干|户外|跑|登山|防水/,
};
function tagsOf(item: StyleItem): string { return [item.subCategory, ...(item.styleTags ?? [])].filter(Boolean).join(" "); }

export function buildPacking(items: readonly InsightItem[], params: PackingParams): PackingResult {
  const allowed = seasonsForTemperature(params.tempMin, params.tempMax);
  const usable = items.filter((item) => !item.laundry && !item.stored && ((item.seasons ?? []).length === 0 || (item.seasons ?? []).some((season) => (allowed as string[]).includes(season))));
  const { counts } = buildCombos(usable);
  const bonus = purposeBonus[params.purpose];
  const score = (item: InsightItem) => (counts.get(item.id) ?? 0) + (bonus.test(tagsOf(item)) ? 20 : 0) + (colorFamily(item) === "neutral" ? 2 : 0);

  const days = params.days;
  const needTops = days <= 4 ? days : Math.min(8, 4 + Math.ceil((days - 4) / 3));
  const needBottoms = days <= 2 ? 1 : days <= 6 ? 2 : 3;
  const needShoes = days <= 2 ? 1 : 2;
  const needOuter = params.tempMin < 20 ? (days > 5 && params.tempMax - params.tempMin >= 10 ? 2 : 1) : 0;

  const chosen: InsightItem[] = [];
  const fitsAll = (item: InsightItem) => chosen.every((other) => compatible(colorFamily(item), colorFamily(other)));
  const fitsAny = (item: InsightItem) => !chosen.length || chosen.some((other) => compatible(colorFamily(item), colorFamily(other)));
  const choose = (category: string, need: number): InsightItem[] => {
    const pool = usable.filter((item) => item.category === category).sort((a, b) => score(b) - score(a) || b.id - a.id);
    const picked: InsightItem[] = [];
    for (const test of [fitsAll, fitsAny, () => true]) {
      for (const item of pool) {
        if (picked.length >= need) break;
        if (!picked.includes(item) && test(item)) picked.push(item);
      }
    }
    chosen.push(...picked);
    return picked;
  };
  // 先定下装（最难搭配），再选能和它们都合得来的上装、鞋、外套
  const bottoms = choose("bottom", needBottoms);
  const tops = choose("top", needTops);
  const shoes = choose("shoes", needShoes);
  const outers = choose("outerwear", needOuter);
  const groups: PackingGroup[] = [
    { category: "top", label: "上装", need: needTops, items: tops.map(brief), missing: Math.max(0, needTops - tops.length) },
    { category: "bottom", label: "下装", need: needBottoms, items: bottoms.map(brief), missing: Math.max(0, needBottoms - bottoms.length) },
    { category: "shoes", label: "鞋", need: needShoes, items: shoes.map(brief), missing: Math.max(0, needShoes - shoes.length) },
  ];
  if (needOuter > 0) groups.push({ category: "outerwear", label: "外套", need: needOuter, items: outers.map(brief), missing: Math.max(0, needOuter - outers.length) });

  const notes: string[] = [];
  if (params.rain) notes.push("有雨：带伞，鞋尽量选防水或好干的");
  if (params.tempMax - params.tempMin >= 10) notes.push(`早晚温差约 ${Math.round(params.tempMax - params.tempMin)}°，上装可以叠穿`);
  if (params.tempMin < 5) notes.push("气温较低：外套选厚一些，加围巾或手套");
  if (days > 7) notes.push("超过一周的行程，可以中途洗一次，数量已按此估算");
  if (items.length - usable.length > 0) notes.push(`有 ${items.length - usable.length} 件因待洗、收纳或季节不合适没有列入`);
  const outfits = buildCombos([...tops, ...bottoms, ...shoes]).combos.length;
  return { groups, outfits, notes, seasons: allowed.map((season) => seasonNames[season] as string) };
}

// ---------- 个性化体感 ----------
export interface Feeling { feel: number | null; temperature: number | null }
/**
 * feel：-1 冷了、0 刚好、1 热了。至少 3 条记录才生效。
 * 偏冷的人偏移为负，推荐时把温度往低算，给出更厚的搭配。
 */
export function comfortOffset(logsNewestFirst: readonly Feeling[]): { offset: number; samples: number } {
  const usable = logsNewestFirst.filter((log) => log.feel !== null && log.temperature !== null).slice(0, 30);
  if (usable.length < 3) return { offset: 0, samples: usable.length };
  const mean = usable.reduce((sum, log) => sum + (log.feel as number), 0) / usable.length;
  const raw = Math.max(-5, Math.min(5, mean * 4));
  return { offset: Math.round(raw * 2) / 2, samples: usable.length };
}
