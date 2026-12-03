// 衣橱的纯逻辑：分类/部位映射、搜索词解析、重复录入判断。
// 刻意不依赖 env / db，便于单元测试。

export const categories = ["top", "bottom", "dress", "outerwear", "shoes", "bag", "accessory"] as const;
export const seasons = ["spring", "summer", "autumn", "winter"] as const;
export type Category = (typeof categories)[number];
export type Season = (typeof seasons)[number];

// 「按上下身」：把 7 个类别归并成 5 个部位。
export const groupKeys = ["upper", "lower", "full", "shoes", "accessory"] as const;
export type GroupKey = (typeof groupKeys)[number];
export const groupCategories: Readonly<Record<GroupKey, readonly Category[]>> = {
  upper: ["top", "outerwear"],
  lower: ["bottom"],
  full: ["dress"],
  shoes: ["shoes"],
  accessory: ["bag", "accessory"],
};
export function groupOf(category: string): GroupKey | undefined {
  return groupKeys.find((key) => (groupCategories[key] as readonly string[]).includes(category));
}

export const categoryLabels: Readonly<Record<Category, string>> = {
  top: "上装", bottom: "下装", dress: "连衣裙", outerwear: "外套", shoes: "鞋", bag: "包", accessory: "配饰",
};
const categoryAliases: Readonly<Record<string, readonly Category[]>> = {
  上衣: ["top"], 外衣: ["outerwear"], 鞋子: ["shoes"], 裙子: ["dress"], 裙: ["dress"],
};
const seasonAliases: Readonly<Record<Season, readonly string[]>> = {
  spring: ["春", "春季", "春天", "spring"],
  summer: ["夏", "夏季", "夏天", "summer"],
  autumn: ["秋", "秋季", "秋天", "autumn", "fall"],
  winter: ["冬", "冬季", "冬天", "winter"],
};

const MAX_TERMS = 5;
// 常见的颜色词，长的在前（「深蓝」要先于「蓝」）。用来把「白衬衫」「黑色外套」拆成「白」+「衬衫」。
const COLOR_WORDS = [
  "咖啡色", "咖啡", "深蓝", "浅蓝", "天蓝", "藏蓝", "藏青", "深灰", "浅灰", "深棕", "浅棕", "深绿", "浅绿", "墨绿", "酒红", "卡其", "驼色", "杏色",
  "黑色", "白色", "灰色", "红色", "蓝色", "绿色", "黄色", "紫色", "粉色", "棕色", "米色", "橙色",
  "黑", "白", "灰", "红", "蓝", "绿", "黄", "紫", "粉", "棕", "米", "橙", "咖", "驼", "杏",
];
/** 以颜色词开头、后面还有内容的词，拆成两个；其余原样返回。颜色和品类分别存在不同的列里，不拆就搜不到「白衬衫」。 */
function splitColorPrefix(term: string): string[] {
  for (const color of COLOR_WORDS) {
    if (!term.startsWith(color)) continue;
    // 「深蓝色外套」：颜色词后面可能还跟一个「色」字
    const rest = term.slice(color.length).replace(/^色/, "");
    return rest ? [color, rest] : [term];
  }
  return [term];
}
/** 把搜索框内容拆成多个关键词（空格/逗号分隔，AND 关系；「白衬衫」会再拆成「白」「衬衫」），统一小写并去重。 */
export function searchTerms(input: string | undefined): string[] {
  if (!input) return [];
  const terms = input.toLowerCase().split(/[\s,，、;；]+/).map((term) => term.trim()).filter(Boolean).flatMap(splitColorPrefix);
  return [...new Set(terms)].slice(0, MAX_TERMS);
}
/** 关键词可能是类别名（如「鞋」「上衣」），命中则同时按类别匹配。 */
export function aliasCategories(term: string): Category[] {
  const found = new Set<Category>();
  for (const category of categories) if (categoryLabels[category].includes(term)) found.add(category);
  for (const [alias, values] of Object.entries(categoryAliases)) if (alias === term) values.forEach((value) => found.add(value));
  return [...found];
}
export function aliasSeasons(term: string): Season[] {
  return seasons.filter((season) => seasonAliases[season].includes(term));
}

/**
 * 颜色归一：小写、去空格、去掉「纯」和「色」。
 * 注意：routes/wardrobe.ts 里按颜色筛选的 SQL 用 replace() 实现了同一规则，两处必须保持一致。
 */
export function normalizeColor(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/\s+/g, "").replace(/纯/g, "").replace(/色/g, "");
}
function normalizeName(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/[\s·・\-_/\\()（）]+/g, "");
}
function normalizeBrand(value: string | null | undefined): string {
  return (value ?? "").toLowerCase().replace(/\s+/g, "");
}

export interface DuplicateProbe {
  category: string;
  subCategory?: string | null;
  colorName?: string | null;
  colorHex?: string | null;
  brand?: string | null;
  imageUrl?: string | null;
  excludeId?: number;
}
export interface DuplicateCandidateItem {
  id: number;
  category: string;
  subCategory: string | null;
  colorName: string | null;
  colorHex: string | null;
  brand: string | null;
  imageUrl: string | null;
  thumbUrl: string | null;
}
export type DuplicateLevel = "same_photo" | "high" | "medium";
export interface DuplicateMatch<T extends DuplicateCandidateItem = DuplicateCandidateItem> {
  item: T;
  level: DuplicateLevel;
  reasons: string[];
}

function hexDistance(a: string, b: string): number | undefined {
  const parse = (hex: string) => /^#[0-9a-f]{6}$/i.test(hex) ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : undefined;
  const left = parse(a);
  const right = parse(b);
  if (!left || !right) return undefined;
  return Math.hypot(left[0] - right[0], left[1] - right[1], left[2] - right[2]);
}
type Relation = "same" | "different" | "unknown";
// near：只能靠色值判断出“很接近”，不如名称一致那么确定
type ColorRelation = Relation | "near";
function colorRelation(probe: DuplicateProbe, item: DuplicateCandidateItem): ColorRelation {
  const left = normalizeColor(probe.colorName);
  const right = normalizeColor(item.colorName);
  if (left && right) return left === right ? "same" : "different";
  if (probe.colorHex && item.colorHex) {
    const distance = hexDistance(probe.colorHex, item.colorHex);
    if (distance !== undefined) return distance === 0 ? "same" : distance <= 48 ? "near" : "different";
  }
  return "unknown";
}
function brandRelation(probe: DuplicateProbe, item: DuplicateCandidateItem): Relation {
  const left = normalizeBrand(probe.brand);
  const right = normalizeBrand(item.brand);
  if (!left || !right) return "unknown";
  return left === right ? "same" : "different";
}

const levelOrder: Record<DuplicateLevel, number> = { same_photo: 0, high: 1, medium: 2 };

/**
 * 判断「正在录入的衣物」是否可能与已有衣物重复。只给出提示，不做任何拦截。
 * - 同一张照片：无论类别，直接判重复。
 * - 同类别 + 名称相同 + 颜色相同：高度疑似；名称相同但颜色/品牌未知：疑似。
 * - 颜色或品牌明确不同，不算重复；名称只是互相包含时，必须颜色相同才提示。
 */
export function findDuplicates<T extends DuplicateCandidateItem>(probe: DuplicateProbe, items: readonly T[], limit = 5): DuplicateMatch<T>[] {
  const probeName = normalizeName(probe.subCategory);
  const matches: DuplicateMatch<T>[] = [];
  for (const item of items) {
    if (item.id === probe.excludeId) continue;
    if (probe.imageUrl && (item.imageUrl === probe.imageUrl || item.thumbUrl === probe.imageUrl)) {
      matches.push({ item, level: "same_photo", reasons: ["使用了同一张照片"] });
      continue;
    }
    if (item.category !== probe.category || !probeName) continue;
    const itemName = normalizeName(item.subCategory);
    if (!itemName) continue;
    const nameMatch = probeName === itemName ? "equal"
      : Math.min(probeName.length, itemName.length) >= 2 && (probeName.includes(itemName) || itemName.includes(probeName)) ? "contains" : "none";
    if (nameMatch === "none") continue;
    const color = colorRelation(probe, item);
    const brand = brandRelation(probe, item);
    if (color === "different" || brand === "different") continue;
    if (nameMatch === "contains" && color !== "same" && color !== "near") continue;
    const reasons = [nameMatch === "equal" ? "名称相同" : "名称相近"];
    if (color === "same") reasons.push("颜色相同");
    else if (color === "near") reasons.push("颜色相近");
    if (brand === "same") reasons.push("品牌相同");
    matches.push({ item, level: nameMatch === "equal" && color === "same" ? "high" : "medium", reasons });
  }
  return matches
    .sort((a, b) => levelOrder[a.level] - levelOrder[b.level] || b.item.id - a.item.id)
    .slice(0, limit);
}

/** 统计：按出现次数降序，同次数按名称排序；最多返回 limit 项。 */
export function topCounts(values: Iterable<string>, limit = 12): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-Hans-CN"))
    .slice(0, limit);
}
