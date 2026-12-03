// 「勾选式建衣橱」的常见单品清单，以及「再添哪三件」的补衣建议。纯逻辑，不依赖 env / db。
import { sameColor } from "./guide.js";
import { buildCombos, type StyleItem } from "./style.js";

export type StarterCategory = "top" | "bottom" | "dress" | "outerwear" | "shoes" | "bag";
export type StarterSeason = "spring" | "summer" | "autumn" | "winter";
export interface StarterItem { key: string; category: StarterCategory; name: string; colors: string[]; seasons: StarterSeason[] }

const ALL: StarterSeason[] = ["spring", "summer", "autumn", "winter"];
const SSA: StarterSeason[] = ["spring", "summer", "autumn"];
const SA: StarterSeason[] = ["spring", "autumn"];
const AW: StarterSeason[] = ["autumn", "winter"];

const item = (key: string, category: StarterCategory, name: string, colors: string[], seasons: StarterSeason[]): StarterItem => ({ key, category, name, colors, seasons });

export const STARTER: readonly StarterItem[] = [
  item("tee", "top", "T恤", ["白色", "黑色", "灰色"], SSA),
  item("shirt", "top", "衬衫", ["白色", "浅蓝", "米色"], SSA),
  item("knit", "top", "针织衫", ["米色", "灰色", "黑色", "藏青"], ["autumn", "winter", "spring"]),
  item("hoodie", "top", "卫衣", ["灰色", "黑色", "白色"], ["spring", "autumn", "winter"]),
  item("polo", "top", "POLO衫", ["白色", "藏青", "黑色"], ["spring", "summer"]),
  item("jeans", "bottom", "牛仔裤", ["蓝色", "黑色", "浅蓝"], ALL),
  item("slacks", "bottom", "西裤", ["黑色", "灰色", "藏青"], ALL),
  item("casual-pants", "bottom", "休闲裤", ["卡其", "黑色", "灰色"], ALL),
  item("skirt", "bottom", "半裙", ["黑色", "米色", "藏青"], SSA),
  item("shorts", "bottom", "短裤", ["蓝色", "卡其", "黑色"], ["summer"]),
  item("dress", "dress", "连衣裙", ["黑色", "白色", "藏青", "酒红"], SSA),
  item("trench", "outerwear", "风衣", ["米色", "卡其", "黑色"], SA),
  item("jacket", "outerwear", "夹克", ["蓝色", "黑色", "卡其"], SA),
  item("blazer", "outerwear", "西装外套", ["黑色", "灰色", "藏青"], ["spring", "autumn", "winter"]),
  item("coat", "outerwear", "大衣", ["黑色", "棕色", "灰色"], AW),
  item("down", "outerwear", "羽绒服", ["黑色", "白色", "棕色"], ["winter"]),
  item("white-sneaker", "shoes", "小白鞋", ["白色"], ALL),
  item("sneaker", "shoes", "运动鞋", ["白色", "黑色", "灰色"], ALL),
  item("loafer", "shoes", "乐福鞋", ["黑色", "棕色"], ALL),
  item("leather", "shoes", "皮鞋", ["黑色", "棕色"], ALL),
  item("canvas", "shoes", "帆布鞋", ["白色", "黑色"], SSA),
  item("boots", "shoes", "短靴", ["黑色", "棕色"], AW),
  item("tote", "bag", "托特包", ["黑色", "米色"], ALL),
  item("backpack", "bag", "双肩包", ["黑色", "灰色"], ALL),
];
export const findStarter = (key: string) => STARTER.find((entry) => entry.key === key);

// ---------- 示例衣橱：一套基础款，让新用户马上能体验体检、换季、搭配 ----------
// 导入的衣物都带“示例”标签，没有照片；之后可以一键清除（用户补了照片的会当成自己的衣服保留）。
export const SAMPLE_TAG = "示例";
const SAMPLE: ReadonlyArray<readonly [key: string, color: string]> = [
  ["tee", "白色"], ["tee", "黑色"], ["shirt", "白色"], ["shirt", "浅蓝"], ["knit", "灰色"], ["hoodie", "灰色"], ["polo", "藏青"],
  ["jeans", "蓝色"], ["slacks", "黑色"], ["casual-pants", "卡其"], ["skirt", "黑色"], ["dress", "黑色"],
  ["trench", "米色"], ["blazer", "灰色"], ["coat", "黑色"],
  ["white-sneaker", "白色"], ["loafer", "黑色"], ["boots", "黑色"], ["tote", "黑色"],
];
export function samplePicks(gender: "female" | "male" | "any" = "any"): Array<{ key: string; colorName: string }> {
  return SAMPLE.filter(([key]) => !(gender === "male" && (key === "skirt" || key === "dress"))).map(([key, colorName]) => ({ key, colorName }));
}

// ---------- 补衣建议：再添哪几件基础款，能多搭出最多套 ----------
interface Basic { category: "top" | "bottom" | "shoes" | "outerwear"; name: string; colorName: string; keyword: string; priority: number }
const BASICS: readonly Basic[] = [
  { category: "top", name: "衬衫", colorName: "白色", keyword: "衬衫", priority: 5 },
  { category: "top", name: "T恤", colorName: "白色", keyword: "T恤", priority: 4 },
  { category: "top", name: "针织衫", colorName: "灰色", keyword: "针织", priority: 3 },
  { category: "top", name: "T恤", colorName: "黑色", keyword: "T恤", priority: 2 },
  { category: "top", name: "衬衫", colorName: "浅蓝", keyword: "衬衫", priority: 2 },
  { category: "bottom", name: "休闲裤", colorName: "黑色", keyword: "裤", priority: 5 },
  { category: "bottom", name: "牛仔裤", colorName: "蓝色", keyword: "牛仔", priority: 5 },
  { category: "bottom", name: "休闲裤", colorName: "卡其", keyword: "裤", priority: 3 },
  { category: "bottom", name: "西裤", colorName: "灰色", keyword: "西裤", priority: 2 },
  { category: "shoes", name: "小白鞋", colorName: "白色", keyword: "白鞋", priority: 5 },
  { category: "shoes", name: "皮鞋", colorName: "黑色", keyword: "皮鞋", priority: 3 },
  { category: "shoes", name: "乐福鞋", colorName: "棕色", keyword: "乐福", priority: 2 },
  { category: "outerwear", name: "风衣", colorName: "米色", keyword: "风衣", priority: 4 },
  { category: "outerwear", name: "西装外套", colorName: "黑色", keyword: "西装", priority: 3 },
  { category: "outerwear", name: "夹克", colorName: "蓝色", keyword: "夹克", priority: 2 },
];
const TARGET: Readonly<Record<Basic["category"], number>> = { top: 3, bottom: 2, shoes: 2, outerwear: 1 };
const categoryText: Readonly<Record<Basic["category"], string>> = { top: "上装", bottom: "下装", shoes: "鞋", outerwear: "外套" };

export interface ShoppingPick { category: Basic["category"]; name: string; colorName: string; newCombos: number; reason: string }

/**
 * 每一轮挑一件：先看哪一类离「够穿」最远，同一类里再看谁能多搭出几套；挑中之后算进衣橱再挑下一件。
 * 已经有同类同色的就不再建议；用户不想穿的颜色不建议。衣橱是空的也能给出建议。
 */
export function buildShopping(items: readonly StyleItem[], avoidColors: readonly string[], count = 3): ShoppingPick[] {
  const pool: StyleItem[] = [...items];
  const picks: ShoppingPick[] = [];
  for (let round = 0; round < count; round++) {
    let best: { basic: Basic; score: number; combos: number; need: number } | undefined;
    for (const [index, basic] of BASICS.entries()) {
      if (picks.some((pick) => pick.name === basic.name && pick.colorName === basic.colorName)) continue;
      if (avoidColors.some((value) => sameColor(value, basic.colorName))) continue;
      const owned = pool.filter((entry) => entry.category === basic.category);
      if (owned.some((entry) => sameColor(entry.colorName, basic.colorName) && (entry.subCategory ?? "").includes(basic.keyword))) continue;
      const need = Math.max(0, TARGET[basic.category] - owned.length);
      const virtualId = -(index + 1);
      const virtual: StyleItem = { id: virtualId, category: basic.category, subCategory: basic.name, colorName: basic.colorName, colorHex: null };
      const combos = buildCombos([...pool, virtual]).counts.get(virtualId) ?? 0;
      const score = need * 1000 + combos * 3 + basic.priority;
      if (!best || score > best.score) best = { basic, score, combos, need };
    }
    if (!best) break;
    const { basic, combos, need } = best;
    const label = categoryText[basic.category];
    picks.push({
      category: basic.category, name: basic.name, colorName: basic.colorName, newCombos: combos,
      reason: combos > 0 ? `${need > 0 ? `${label}还不够穿，` : ""}加上它能多搭出 ${combos} 套` : `${label}${need > 0 ? "还不够穿，" : ""}先备一件百搭的`,
    });
    pool.push({ id: 1_000_000 + round, category: basic.category, subCategory: basic.name, colorName: basic.colorName, colorHex: null });
  }
  return picks;
}
