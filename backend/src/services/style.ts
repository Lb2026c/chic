// 配色与搭配组合的纯逻辑：判断两件衣物颜色是否搭得上，枚举可穿的组合。
// 不依赖 env / db，便于单元测试。

export type Family = "neutral" | "red" | "orange" | "yellow" | "green" | "blue" | "purple" | "pink" | "pattern" | "unknown";

export interface StyleItem {
  id: number;
  category: string;
  subCategory: string | null;
  colorName: string | null;
  colorHex: string | null;
  seasons?: string[] | null;
  styleTags?: string[] | null;
  material?: string | null;
}

const PATTERN = /花|格|条纹|印花|波点|豹纹|拼色|撞色|彩/;
const NEUTRAL = /黑|白|灰|银|米|奶|杏|卡其|驼|咖|棕|褐|藏青|深蓝|牛仔|丹宁|象牙|裸|焦糖|燕麦|沙/;
const HUES: ReadonlyArray<readonly [RegExp, Family]> = [
  [/红|砖/, "red"], [/橙|橘/, "orange"], [/黄|姜/, "yellow"], [/绿|青/, "green"], [/蓝/, "blue"], [/紫|丁香/, "purple"], [/粉|玫/, "pink"],
];

function hexFamily(hex: string): Family {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return "unknown";
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return "neutral";
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  if (saturation < 0.18 || lightness < 0.2 || lightness > 0.9) return "neutral";
  let hue = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  hue = (hue * 60 + 360) % 360;
  if (hue >= 15 && hue < 45 && lightness < 0.45) return "neutral"; // 棕色系
  if (hue < 15 || hue >= 345) return "red";
  if (hue < 40) return "orange";
  if (hue < 70) return "yellow";
  if (hue < 170) return "green";
  if (hue < 255) return "blue";
  if (hue < 290) return "purple";
  return "pink";
}

export function familyOfName(name: string | null | undefined): Family {
  const value = (name ?? "").trim();
  if (!value) return "unknown";
  if (PATTERN.test(value)) return "pattern";
  if (NEUTRAL.test(value)) return "neutral";
  for (const [pattern, family] of HUES) if (pattern.test(value)) return family;
  return "unknown";
}

export function colorFamily(item: Pick<StyleItem, "colorName" | "colorHex">): Family {
  const byName = familyOfName(item.colorName);
  if (byName !== "unknown") return byName;
  return item.colorHex ? hexFamily(item.colorHex) : "unknown";
}

/** 两种颜色系是否搭得上：中性色和未知色跟谁都行，同色系可以，花色只配中性色。 */
export function compatible(a: Family, b: Family): boolean {
  if (a === "neutral" || b === "neutral" || a === "unknown" || b === "unknown") return true;
  if (a === "pattern" || b === "pattern") return false;
  return a === b;
}

const CAP_PER_CATEGORY = 40;
const MAX_COMBOS = 60_000;
const MAX_OUTER_SCAN = 20_000;

export interface ComboResult {
  /** 不含外套的基础组合：上装+下装+鞋，或连衣裙+鞋 */
  combos: number[][];
  /** 每件衣物出现在几个基础组合里；外套是「能搭几个基础组合」 */
  counts: Map<number, number>;
  fits: (a: number, b: number) => boolean;
  truncated: boolean;
  /** 因每类最多取 40 件，超出的旧衣物不参与计算 */
  considered: Set<number>;
}

export function buildCombos(items: readonly StyleItem[]): ComboResult {
  const pick = (category: string) => items.filter((item) => item.category === category).sort((a, b) => b.id - a.id).slice(0, CAP_PER_CATEGORY);
  const tops = pick("top");
  const bottoms = pick("bottom");
  const dresses = pick("dress");
  const shoes = pick("shoes");
  const outers = pick("outerwear");
  const families = new Map<number, Family>();
  for (const item of items) families.set(item.id, colorFamily(item));
  const fits = (a: number, b: number) => compatible(families.get(a) ?? "unknown", families.get(b) ?? "unknown");

  const combos: number[][] = [];
  let truncated = false;
  const shoeChoices: Array<StyleItem | null> = shoes.length ? shoes : [null];
  separates: for (const top of tops) {
    for (const bottom of bottoms) {
      if (!fits(top.id, bottom.id)) continue;
      for (const shoe of shoeChoices) {
        if (shoe && !(fits(top.id, shoe.id) && fits(bottom.id, shoe.id))) continue;
        combos.push(shoe ? [top.id, bottom.id, shoe.id] : [top.id, bottom.id]);
        if (combos.length >= MAX_COMBOS) { truncated = true; break separates; }
      }
    }
  }
  dressed: for (const dress of dresses) {
    for (const shoe of shoeChoices) {
      if (shoe && !fits(dress.id, shoe.id)) continue;
      combos.push(shoe ? [dress.id, shoe.id] : [dress.id]);
      if (combos.length >= MAX_COMBOS) { truncated = true; break dressed; }
    }
  }

  const counts = new Map<number, number>();
  for (const combo of combos) for (const id of combo) counts.set(id, (counts.get(id) ?? 0) + 1);
  const scanned = combos.length > MAX_OUTER_SCAN ? combos.slice(0, MAX_OUTER_SCAN) : combos;
  for (const outer of outers) {
    counts.set(outer.id, scanned.reduce((sum, combo) => sum + (combo.every((id) => fits(outer.id, id)) ? 1 : 0), 0));
  }
  const considered = new Set<number>([...tops, ...bottoms, ...dresses, ...shoes, ...outers].map((item) => item.id));
  return { combos, counts, fits, truncated, considered };
}

/** 含这件衣物的基础组合（外套则是它能搭的组合）。 */
export function combosFor(result: ComboResult, item: Pick<StyleItem, "id" | "category">): number[][] {
  if (item.category === "outerwear") return result.combos.filter((combo) => combo.every((id) => result.fits(item.id, id)));
  return result.combos.filter((combo) => combo.includes(item.id));
}

/** 从一批组合里均匀取 limit 个，避免只看到排在最前面的几套。 */
export function spread<T>(values: readonly T[], limit: number): T[] {
  if (values.length <= limit) return [...values];
  const step = values.length / limit;
  return Array.from({ length: limit }, (_, index) => values[Math.floor(index * step)] as T);
}

export type VersatilityTag = "universal" | "island" | null;
/** 万能：在同类里明显更能搭；孤岛：同类参与计算却一套也搭不出。 */
export function classify(counts: ReadonlyMap<number, number>, items: readonly StyleItem[], considered: ReadonlySet<number>): Map<number, VersatilityTag> {
  const tags = new Map<number, VersatilityTag>();
  const byCategory = new Map<string, StyleItem[]>();
  for (const item of items) {
    if (!considered.has(item.id)) continue;
    byCategory.set(item.category, [...(byCategory.get(item.category) ?? []), item]);
  }
  for (const group of byCategory.values()) {
    const values = group.map((item) => counts.get(item.id) ?? 0);
    const average = values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
    for (const item of group) {
      const count = counts.get(item.id) ?? 0;
      tags.set(item.id, count === 0 && group.length >= 2 ? "island" : count >= 8 && count >= average * 1.3 && group.length >= 3 ? "universal" : null);
    }
  }
  return tags;
}
