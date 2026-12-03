// 我的体型：身高、体重、穿搭类型，只用来调整人台的大小胖瘦，以及给一点“这样穿更显好”的参考。
// 数据只存在这台设备上，不上传。BMI 只是个粗略的参考值，不是评价。纯函数，不依赖 uni / 网络。
import type { Build, Look } from "./mannequin";
import { bottomKind, dressKind, hasAny, outerKind } from "./mannequin";

export type BodyGender = "female" | "male" | "any";
export interface BodyProfile { heightCm: number; weightKg: number; gender: BodyGender }

export const HEIGHT_MIN = 140;
export const HEIGHT_MAX = 200;
export const WEIGHT_MIN = 35;
export const WEIGHT_MAX = 130;
export const DEFAULT_BODY: BodyProfile = { heightCm: 165, weightKg: 55, gender: "any" };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const numberOr = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

/** 读出来的、用户输入的都过一遍：不是数字就用默认值，超出范围就收到范围里。 */
export function clampBody(input: Partial<BodyProfile> | null | undefined): BodyProfile {
  const gender = input?.gender === "female" || input?.gender === "male" ? input.gender : "any";
  return {
    heightCm: Math.round(clamp(numberOr(input?.heightCm, DEFAULT_BODY.heightCm), HEIGHT_MIN, HEIGHT_MAX)),
    weightKg: Math.round(clamp(numberOr(input?.weightKg, DEFAULT_BODY.weightKg), WEIGHT_MIN, WEIGHT_MAX)),
    gender,
  };
}

export function bmiOf(body: BodyProfile): number {
  const meters = body.heightCm / 100;
  return body.weightKg / (meters * meters);
}

// BMI → 人台横向的宽度倍数。中间一段是匀称体型，两头逐渐变瘦、变宽。
const WIDTH_POINTS: number[][] = [[15, 0.8], [18.5, 0.9], [21.5, 1], [25, 1.17], [29, 1.34], [34, 1.52], [42, 1.68]];
export function widthScaleOf(bmi: number): number {
  const first = WIDTH_POINTS[0] as number[];
  const last = WIDTH_POINTS[WIDTH_POINTS.length - 1] as number[];
  if (bmi <= (first[0] as number)) return first[1] as number;
  if (bmi >= (last[0] as number)) return last[1] as number;
  for (let index = 1; index < WIDTH_POINTS.length; index++) {
    const a = WIDTH_POINTS[index - 1] as number[];
    const b = WIDTH_POINTS[index] as number[];
    if (bmi <= (b[0] as number)) {
      const t = (bmi - (a[0] as number)) / ((b[0] as number) - (a[0] as number));
      return (a[1] as number) + ((b[1] as number) - (a[1] as number)) * t;
    }
  }
  return 1;
}

/** 身高 140 到 200 厘米，对应人台缩放 0.74 到 1：140 和 200 差 26%，一眼能看出高矮，又不至于矮的小到看不清。 */
export function heightScaleOf(heightCm: number): number {
  return 0.74 + (0.26 * (clamp(heightCm, HEIGHT_MIN, HEIGHT_MAX) - HEIGHT_MIN)) / (HEIGHT_MAX - HEIGHT_MIN);
}

/** 人台画面里，头顶在舞台上的位置（占舞台高度的比例）。画身高线、对齐标尺用。 */
export function headTopRatio(heightScale: number): number {
  return (345 - 341.5 * heightScale) / 348;
}

export function figureBuild(body: BodyProfile): Build {
  const genderFactor = body.gender === "female" ? 0.95 : body.gender === "male" ? 1.05 : 1;
  return {
    heightScale: heightScaleOf(body.heightCm),
    widthScale: Math.round(widthScaleOf(bmiOf(body)) * genderFactor * 1000) / 1000,
    gender: body.gender,
  };
}

export type BuildLabel = "slim" | "balanced" | "sturdy" | "full";
export function buildLabelOf(body: BodyProfile): BuildLabel {
  const bmi = bmiOf(body);
  if (bmi < 18.5) return "slim";
  if (bmi < 24) return "balanced";
  if (bmi < 28) return "sturdy";
  return "full";
}

export const summaryOf = (body: BodyProfile) => `${body.heightCm} cm · ${body.weightKg} kg`;

/** 身材和款式的通用小建议。没有评价，只说什么搭配更容易显得比例舒服。 */
export function bodyTips(body: BodyProfile): string[] {
  const tips: string[] = [];
  if (body.heightCm < 158) {
    tips.push("个子娇小：上衣选短款或收腰，下装选高腰，腿会显得更长。");
    tips.push("鞋和裤子同色、上下同一色系，视觉更修长；长外套选到膝盖上下。");
  } else if (body.heightCm >= 172) {
    tips.push("个子高挑：长款外套、阔腿裤、叠穿都很出效果。");
    tips.push("上下分色，或用腰带、腰线把比例分一下，会更均衡。");
  } else {
    tips.push("身高比例适中：短款、长款、叠穿都可以试。");
  }
  const label = buildLabelOf(body);
  if (label === "slim") {
    tips.push("体型偏瘦：针织、牛仔、廓形外套这类有挺度或体量的面料，能增加层次。");
    tips.push("太紧身或太长的款式会显得更单薄，选合身偏宽松的版型。");
  } else if (label === "balanced") {
    tips.push("体型匀称：合身的版型最出效果，各种款式都可以放心试。");
  } else if (label === "sturdy") {
    tips.push("体型偏壮：选挺括或有垂感的面料，直筒或微阔腿裤比紧身更舒服。");
    tips.push("V 领、深色或上下同色系，视觉更修长。");
  } else {
    tips.push("选合身但不紧绷的版型，面料要有垂坠感，太厚太硬、堆在腰上的不合适。");
    tips.push("领口开深一点，腰线放在最细的位置，深色下装会更利落。");
  }
  return tips;
}

/** 针对这一身搭配的提示：只在确实有可说的时候才说，最多两条。 */
export function lookTips(look: Look, body: BodyProfile): string[] {
  const tips: string[] = [];
  const short = body.heightCm < 158;
  const tall = body.heightCm >= 172;
  const label = buildLabelOf(body);
  const outer = look.outerwear;
  if (hasAny(outer)) {
    const kind = outerKind(outer);
    if (short && (kind === "coat" || kind === "trench")) tips.push("这件外套偏长，个子娇小的话选到膝盖上下的更利落，扣上腰带或收腰更显高。");
    if ((label === "full" || label === "sturdy") && kind === "puffer") tips.push("羽绒服选修身一点或深色的，视觉上不会太蓬。");
    if (tall && kind === "jacket") tips.push("短夹克配高腰或长一点的下装，比例更好。");
  }
  const bottom = look.bottom;
  if (hasAny(bottom)) {
    const kind = bottomKind(bottom);
    if (short && (kind === "wide" || kind === "flare")) tips.push("阔腿或喇叭裤选高腰、裤长盖住鞋面，会更显腿长。");
    if (label === "slim" && kind === "legging") tips.push("紧身下装可以配一件有体量的上衣或外套。");
    if ((label === "full" || label === "sturdy") && (kind === "pencil" || kind === "legging")) tips.push("包臀或紧身下装可以换成直筒、A 字款，行动更舒服。");
  }
  const dress = look.dress;
  if (hasAny(dress)) {
    const kind = dressKind(dress);
    if (short && kind === "maxi") tips.push("长裙选高腰款，裙摆到脚踝上方，不拖地。");
    if ((label === "full" || label === "sturdy") && kind === "slip") tips.push("吊带裙外面搭一件开衫或西装，更有层次。");
  }
  return tips.slice(0, 2);
}
