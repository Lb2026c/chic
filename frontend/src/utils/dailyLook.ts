// “今日一搭”：不用衣橱、不用输入，按今天的天气和场合直接给一套。
// 同一天打开多次看到的是同一套（不会每次都变），点“换一套”才往后翻；第二天从另一套开始，所以天天有新鲜感。
// 纯函数，不碰存储，方便测试。
import type { Look } from "./mannequin";
import type { GuideFormula } from "../services/guide";
import type { StudioSuggestion } from "../services/studio";

/** 日期（YYYY-MM-DD）→ 一个稳定的整数，同一天永远一样。 */
export function daySeed(date: string): number {
  let hash = 0;
  for (let index = 0; index < date.length; index++) hash = (hash * 31 + date.charCodeAt(index)) >>> 0;
  return hash;
}

/** 今天从第几套开始；shift 是用户点了几次“换一套”。没有候选返回 -1。 */
export function dailyIndex(length: number, date: string, shift = 0): number {
  if (length <= 0) return -1;
  return (daySeed(date) + Math.max(0, shift)) % length;
}

export function lookOfSuggestion(entry: Pick<StudioSuggestion, "pieces">): Look {
  const look: Look = {};
  for (const piece of entry.pieces) look[piece.category] = { type: piece.subCategory ?? "", color: piece.colorName ?? "" };
  return look;
}

/**
 * 天气没读到时，按月份给一个常见的气温，免得 12 月也给你配衬衫加板鞋。
 * 数值是华北一带的大致月均（中午前后），只是让搭配不离谱，页面上会明说“按 12 月的常见气温”。
 */
const MONTH_TEMPERATURE = [-1, 2, 9, 16, 22, 27, 29, 28, 23, 16, 8, 1];
export function seasonTemperature(month: number): number {
  const index = Math.min(11, Math.max(0, Math.floor(Number.isFinite(month) ? month : 1) - 1));
  return MONTH_TEMPERATURE[index] as number;
}

/** 一句话：几度，穿什么。气温是估的或没有，就不写度数（估的那句另有一行说明）；用的是衣橱里的衣服就说“用你的衣服”。 */
export function dailyTitle(temperature: number | null, day: "today" | "tomorrow", source: DailySource = "generic", estimated = false): string {
  const when = day === "today" ? "今天" : "明天";
  const how = source === "wardrobe" ? "用你的衣服这样穿" : "可以这样穿";
  return temperature === null || estimated ? `${when}${how}` : `${when} ${Math.round(temperature)}°，${how}`;
}

/** 气温是按月份估的时候，告诉用户“这不是实时天气”。 */
export function estimateNote(temperature: number, month: number): string {
  return `没读到天气，先按 ${month} 月常见的 ${Math.round(temperature)}° 来配`;
}

/** 给卡片用的一句亮点：规则算出来的第一条“做得好”，没有就用一句中性的话，不编夸奖。 */
export function dailyHeadline(entry: Pick<StudioSuggestion, "rating">): string {
  const line = entry.rating.strengths[0];
  return line ? line.replace(/^[^：]+：/, "") : "搭配稳妥，先穿上试试";
}

export const pieceName = (piece: { subCategory?: string; colorName?: string }) => [piece.colorName, piece.subCategory].filter(Boolean).join("");

// ---------- 用衣橱里的衣服出“今日一搭” ----------
export type DailySource = "wardrobe" | "generic";
export interface DailyName { key: string; text: string; color?: string; owned: boolean }
export interface DailyPiece { category: string; subCategory?: string; colorName?: string }
export interface DailyEntry {
  id: string; source: DailySource; look: Look; names: DailyName[]; pieces: DailyPiece[];
  /** 其中是你衣橱里的衣物 id（记“今天穿了”用）。 */
  itemIds: number[]; ownedCount: number; total: number;
  /** 通用搭配自带分数；衣橱搭配先是 null，由页面按需向服务端要。 */
  score: number | null; headline: string;
}

const compact = (value: string | undefined | null) => (value ?? "").replace(/\s+/g, "");

/** 通用搭配（没有用到衣橱）。 */
export function entryFromSuggestion(entry: StudioSuggestion, index: number): DailyEntry {
  const pieces = entry.pieces.map((piece) => ({ category: piece.category, ...(piece.subCategory ? { subCategory: piece.subCategory } : {}), ...(piece.colorName ? { colorName: piece.colorName } : {}) }));
  return {
    id: `g${index}`, source: "generic", look: lookOfSuggestion(entry),
    names: entry.pieces.map((piece) => ({ key: piece.category, text: pieceName(piece), ...(piece.colorName ? { color: piece.colorName } : {}), owned: false })),
    pieces, itemIds: [], ownedCount: 0, total: entry.pieces.length, score: entry.rating.score, headline: dailyHeadline(entry),
  };
}

/**
 * 指南里的一条公式 → 今日一搭。你有的衣服用它本身（颜色、款式、照片），缺的位置用建议的颜色和款式顶上，并标明是建议。
 * 照片只给你自己的衣服带上；建议的位置没有照片。
 */
export function entryFromFormula(formula: GuideFormula): DailyEntry {
  const look: Look = {};
  const names: DailyName[] = [];
  const pieces: DailyPiece[] = [];
  const itemIds: number[] = [];
  for (const slot of formula.slots) {
    const item = slot.status === "suggest" ? null : slot.item;
    const own = slot.status === "owned" && item && item.id != null ? item : null;
    const color = item ? (item.colorName ?? "") : (slot.colors[0] ?? "");
    const type = compact(item ? item.name : (slot.types[0] ?? slot.label));
    const photo = own ? own.imageUrl || own.thumbUrl : null;
    look[slot.category] = { type, color, ...(photo ? { imageUrl: photo } : {}) };
    names.push({ key: slot.category, text: pieceName({ ...(type ? { subCategory: type } : {}), ...(color ? { colorName: color } : {}) }) || slot.label, ...(color ? { color } : {}), owned: !!own });
    pieces.push({ category: slot.category, ...(type ? { subCategory: type } : {}), ...(color ? { colorName: color } : {}) });
    if (own && own.id != null) itemIds.push(own.id);
  }
  const ownedCount = names.filter((entry) => entry.owned).length;
  const total = formula.slots.length;
  return {
    id: `w${formula.id}`, source: "wardrobe", look, names, pieces, itemIds, ownedCount, total, score: null,
    headline: ownedCount === total ? "全部是你衣橱里的衣服" : `用了你的 ${ownedCount}/${total} 件，其余先按建议色参考`,
  };
}

/** 衣橱里能凑出来的公式：至少用到你的一件；越齐越靠前，同样齐就保持原来的顺序。 */
export function pickWardrobeFormulas(formulas: readonly GuideFormula[], max = 3): GuideFormula[] {
  return formulas.filter((formula) => formula.filled > 0)
    .map((formula, order) => ({ formula, order }))
    .sort((a, b) => Number(b.formula.complete) - Number(a.formula.complete) || b.formula.filled / b.formula.total - a.formula.filled / a.formula.total || b.formula.filled - a.formula.filled || a.order - b.order)
    .slice(0, max).map((entry) => entry.formula);
}

/** 先显示哪一套：有用到衣橱的就从最合适的那套开始（每次打开一样）；只有通用搭配时按日期轮换。 */
export function dailyPick(entries: readonly DailyEntry[], date: string, shift = 0): number {
  if (!entries.length) return -1;
  if (entries.some((entry) => entry.source === "wardrobe")) return Math.max(0, shift) % entries.length;
  return dailyIndex(entries.length, date, shift);
}
