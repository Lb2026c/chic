// 评分的“好话版”：同一份评分结果，换一种说法给用户看。
// 先说亮点，再说怎么更好（附上换完大概几分），最后才是还可以补什么；不出现“扣分、不合适、有问题”这类词。
// 分数本身不动：评分规则在 rating.ts，这里只负责挑哪些话先说、怎么说，所以不会为了好听把分数抬高。
import { CATEGORY_LABELS, type Category, type Improvement, type RateInput, type Rating } from "./rating.js";

export interface FriendlyUpgrade extends Improvement { text: string; why: string; predicted: number }
export interface Friendly {
  /** 给分数配的一句话，比 rating.grade 温和 */
  grade: string;
  /** 一句话概括：最值得夸的一点 */
  headline: string;
  highlights: string[];
  upgrades: FriendlyUpgrade[];
  /** 还没选、选了会更完整的类别 */
  missing: Category[];
}

/** 哪些维度单独看“做得好”：分数占比够高，并且没有任何提醒 */
const PRAISE_AT = 0.75;

export const friendlyGrade = (score: number) => (score >= 85 ? "很出色" : score >= 72 ? "很不错" : score >= 58 ? "挺有基础" : "已经有雏形");

function missingCategories(input: RateInput): Category[] {
  const has = (category: Category) => input.pieces.some((piece) => piece.category === category);
  const result: Category[] = [];
  if (!has("dress")) {
    if (!has("top")) result.push("top");
    if (!has("bottom")) result.push("bottom");
  }
  if (!has("shoes")) result.push("shoes");
  return result;
}

function highlightsOf(rating: Rating, pieceCount: number): string[] {
  const lines = rating.dimensions
    .filter((dimension) => dimension.applicable && dimension.score / dimension.max >= PRAISE_AT && !dimension.notes.length)
    .sort((a, b) => b.score / b.max - a.score / a.max)
    .map((dimension) => `${dimension.label}：${dimension.comment}`);
  if (lines.length) return lines.slice(0, 3);
  // 实在没有哪一项拿得出手时，也不编造夸奖，只说事实
  return [`已经选好了 ${pieceCount} 件，有了一个起点，往下点几下就能更好`];
}

function upgradeText(change: Improvement): { text: string; why: string } {
  const label = CATEGORY_LABELS[change.category];
  const why = change.reason.includes("后，") ? change.reason.split("后，").slice(1).join("后，") : change.reason;
  if (change.kind === "remove") return { text: `今天可以不穿${label}`, why };
  return { text: `${label}换成${change.to}`, why };
}

export function friendlyRating(input: RateInput, rating: Rating, improvements: readonly Improvement[]): Friendly {
  const highlights = highlightsOf(rating, input.pieces.length);
  return {
    grade: friendlyGrade(rating.score),
    headline: highlights[0] as string,
    highlights,
    upgrades: improvements.map((change) => ({ ...change, ...upgradeText(change), predicted: Math.min(100, rating.score + change.gain) })),
    missing: missingCategories(input),
  };
}
