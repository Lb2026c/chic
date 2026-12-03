// 搭配评分、补全和配色搭档：全是写死的规则，不依赖 env / db，也不是人工智能。
// 评分只看颜色、场合的正式程度、气温和穿着厚度、是否齐全、各件之间是否统一，每一项都会说出理由，方便自己判断。

export type Category = "top" | "bottom" | "dress" | "outerwear" | "shoes";
export const CATEGORIES: readonly Category[] = ["top", "bottom", "dress", "outerwear", "shoes"];
export const CATEGORY_LABELS: Readonly<Record<Category, string>> = { top: "上装", bottom: "下装", dress: "连衣裙", outerwear: "外套", shoes: "鞋" };

export interface RatePiece { category: Category; subCategory?: string | undefined; colorName?: string | undefined }
export interface RateScene { code: string; name: string; formality: number; forbiddenItems?: readonly string[] | null; palette?: readonly string[] | null }
export interface RateInput { pieces: readonly RatePiece[]; scene?: RateScene | null; temperature?: number | undefined }

const clean = (value: string | null | undefined) => (value ?? "").trim();
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

// ---------- 颜色 ----------
export type ToneKind = "black" | "white" | "gray" | "warm" | "navy" | "denim" | "color" | "pattern" | "unknown";
export interface Tone { name: string; hex: string | null; hue: number; sat: number; light: number; kind: ToneKind }

interface ColorEntry { name: string; hex: string; match: RegExp }
// 越具体越靠前；色值和前端 utils/color.ts 保持一致，这样页面上的色块和这里算的是同一种颜色
const COLORS: readonly ColorEntry[] = [
  { name: "米白", hex: "#ece4d3", match: /米白|奶白|乳白|象牙|奶油/ },
  { name: "米色", hex: "#e2d3b8", match: /杏|米色|米黄|燕麦|裸|肤色|米/ },
  { name: "卡其", hex: "#b99d74", match: /卡其|驼|焦糖|沙色|土黄/ },
  { name: "棕色", hex: "#6f4e37", match: /咖|棕|褐|巧克力|可可/ },
  { name: "酒红", hex: "#6f2232", match: /酒红|勃艮第|枣红|栗/ },
  { name: "粉色", hex: "#e3b3b5", match: /粉|玫|藕/ },
  { name: "红色", hex: "#b53a34", match: /红/ },
  { name: "橙色", hex: "#d9822b", match: /橙|橘/ },
  { name: "黄色", hex: "#d6b13c", match: /金|姜黄|黄/ },
  { name: "墨绿", hex: "#4a5a3f", match: /墨绿|深绿|橄榄|军绿/ },
  { name: "浅绿", hex: "#b7d3b0", match: /浅绿|薄荷|豆绿|抹茶/ },
  { name: "绿色", hex: "#5f8f6a", match: /绿/ },
  { name: "藏青", hex: "#232f4b", match: /藏青|深蓝|海军|藏蓝/ },
  { name: "浅蓝", hex: "#a9c1d9", match: /浅蓝|天蓝|雾蓝|淡蓝/ },
  { name: "蓝色", hex: "#4a6fa5", match: /蓝|牛仔|丹宁/ },
  { name: "紫色", hex: "#7a5c8f", match: /紫|丁香/ },
  { name: "深灰", hex: "#4b4f52", match: /深灰|炭灰|碳灰/ },
  { name: "浅灰", hex: "#c8cacc", match: /浅灰|银/ },
  { name: "灰色", hex: "#8e9193", match: /灰/ },
  { name: "黑色", hex: "#25272a", match: /黑/ },
  { name: "白色", hex: "#f7f5ef", match: /白/ },
];
const KIND_BY_NAME: Readonly<Record<string, ToneKind>> = {
  黑色: "black", 白色: "white", 米白: "white", 灰色: "gray", 深灰: "gray", 浅灰: "gray", 米色: "warm", 卡其: "warm", 棕色: "warm", 藏青: "navy",
};
const PATTERN = /花|格|条纹|印花|波点|豹纹|拼色|撞色|彩/;
const UNKNOWN_TONE: Tone = { name: "", hex: null, hue: 0, sat: 0, light: 0.5, kind: "unknown" };

/** 页面上让用户点选的颜色，也是“补全”和“怎么改”会尝试的候选。越靠前越百搭，分数相同时选靠前的。 */
export const COLOR_CANDIDATES: readonly string[] = ["黑色", "白色", "灰色", "米色", "藏青", "卡其", "棕色", "浅蓝", "蓝色", "酒红", "红色", "粉色", "绿色", "墨绿", "黄色", "橙色", "紫色"];
export const TYPE_CANDIDATES: Readonly<Record<Category, readonly string[]>> = {
  top: ["衬衫", "T恤", "针织衫", "卫衣", "毛衣", "POLO衫", "背心"],
  bottom: ["休闲裤", "牛仔裤", "西裤", "阔腿裤", "半裙", "短裤"],
  dress: ["连衣裙", "针织连衣裙", "衬衫裙"],
  outerwear: ["风衣", "西装外套", "夹克", "大衣", "羽绒服", "开衫"],
  shoes: ["板鞋", "皮鞋", "乐福鞋", "运动鞋", "平底鞋", "短靴", "凉鞋"],
};

function hslOf(hex: string): { hue: number; sat: number; light: number } {
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { hue: 0, sat: 0, light };
  const sat = delta / (1 - Math.abs(2 * light - 1));
  const raw = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { hue: (raw * 60 + 360) % 360, sat, light };
}

export function toneOf(colorName?: string | null): Tone {
  const text = clean(colorName);
  if (!text) return UNKNOWN_TONE;
  if (PATTERN.test(text)) return { name: text, hex: null, hue: 0, sat: 0, light: 0.5, kind: "pattern" };
  const entry = COLORS.find((candidate) => candidate.match.test(text));
  if (!entry) return { ...UNKNOWN_TONE, name: text };
  const kind: ToneKind = /牛仔|丹宁/.test(text) ? "denim" : KIND_BY_NAME[entry.name] ?? "color";
  return { name: entry.name, hex: entry.hex, ...hslOf(entry.hex), kind };
}

const hueDiff = (a: number, b: number) => { const gap = Math.abs(a - b) % 360; return gap > 180 ? 360 - gap : gap; };

export interface Harmony { score: number; main: string; notes: string[] }

/** 一组颜色搭不搭：0–100，附一句主要结论和需要注意的地方 */
export function colorHarmony(tones: readonly Tone[], shoes: readonly Tone[] = []): Harmony {
  // 深浅层次只比较衣服：黑裤配黑鞋是经典搭法，不该因为“深浅一样”扣分
  const garments = tones;
  const known = [...tones, ...shoes].filter((tone) => tone.kind !== "unknown");
  const patterns = known.filter((tone) => tone.kind === "pattern");
  const chromatic = known.filter((tone) => tone.kind === "color");
  const clusters: Tone[][] = [];
  for (const tone of chromatic) {
    const home = clusters.find((cluster) => hueDiff((cluster[0] as Tone).hue, tone.hue) <= 30);
    if (home) home.push(tone); else clusters.push([tone]);
  }
  const notes: string[] = [];
  let main: string;
  let score: number;
  if (clusters.length === 0) { score = 92; main = known.length >= 2 ? "全是中性色，稳妥好穿；想更出彩可以加一点亮色" : "中性色，百搭"; }
  else if (clusters.length === 1) { score = 92; main = chromatic.length >= 2 ? "同一色系的深浅搭配，很和谐" : "一个主色加中性色，最不容易出错"; }
  else if (clusters.length === 2) {
    const a = (clusters[0] as Tone[])[0] as Tone;
    const b = (clusters[1] as Tone[])[0] as Tone;
    const gap = hueDiff(a.hue, b.hue);
    if (gap <= 60) { score = 86; main = `${a.name}和${b.name}是邻近色，过渡自然`; }
    else if (gap <= 100) { score = 64; main = `${a.name}和${b.name}色相不远也不同，容易显得不清爽`; notes.push("让其中一个换成中性色，或换成同一色系的深浅"); }
    else if (gap < 150) { score = 62; main = `${a.name}和${b.name}对比比较冲`; notes.push("换掉其中一个，或只让它出现在鞋、包等小面积上"); }
    else { score = 74; main = `${a.name}和${b.name}是互补色，对比强`; notes.push("让一个当主角、另一个只做小面积点缀"); }
    if (a.sat > 0.55 && b.sat > 0.55 && gap > 60) { score -= 8; notes.push("两个颜色都很饱和，会互相抢眼"); }
  } else {
    score = Math.max(25, 55 - 8 * (clusters.length - 3));
    main = `彩色有 ${clusters.length} 种，偏多`;
    notes.push("保留 1–2 个主色，其余换成黑白灰米");
  }
  if (patterns.length >= 2) { score -= 30; notes.push("有两件花纹单品，只留一件"); }
  else if (patterns.length === 1 && chromatic.length >= 1) { score -= 20; notes.push("花纹单品配彩色单品容易乱，另一件换成中性色"); }
  const kinds = new Set(known.map((tone) => tone.kind));
  if (kinds.has("black") && kinds.has("navy") && !kinds.has("white")) { score -= 10; notes.push("黑色和藏青都很深，放在一起对比弱，容易沉闷"); }
  if (kinds.has("black") && kinds.has("warm") && known.some((tone) => tone.name === "棕色")) { score -= 6; notes.push("黑色配棕色不太常规，留一个当主色"); }
  const lights = garments.filter((tone) => tone.kind !== "pattern" && tone.kind !== "unknown").map((tone) => tone.light);
  if (lights.length >= 2) {
    const spread = Math.max(...lights) - Math.min(...lights);
    if (spread < 0.08) { score -= 6; notes.push("深浅太接近，缺少层次"); }
    else if (spread >= 0.35) score += 4;
    if (Math.max(...lights) < 0.3) { score -= 5; notes.push("整体偏暗，加一件浅色会更精神"); }
  }
  return { score: clamp(Math.round(score), 0, 100), main: patterns.length && !chromatic.length && clusters.length === 0 ? "花纹加中性色，注意只留一件花纹" : main, notes };
}

// ---------- 单品的正式程度和保暖 ----------
const F1 = /运动|卫衣|帽衫|T恤|t恤|背心|吊带|短裤|拖鞋|凉鞋|人字|破洞|冲锋|跑鞋|瑜伽|卫裤|沙滩|泳|睡衣/;
const F4 = /西装|西服|西裤|皮鞋|牛津|德比|礼服|旗袍|高跟|套装/;
const F3 = /衬衫|POLO|polo|风衣|大衣|乐福|浅口|及膝|半裙|连衣裙|平底|薄针织/;
const F2 = /牛仔|夹克|棉服|羽绒|开衫|毛衣|针织|小白鞋|板鞋|帆布|靴|休闲|直筒|阔腿|工装/;
const DEFAULT_FORMALITY: Readonly<Record<Category, number>> = { top: 2, bottom: 2, dress: 3, outerwear: 2, shoes: 2 };

/** 1 很休闲 … 4 很正式。没填名称或认不出时按这一类的一般情况估。 */
export function formalityOf(piece: RatePiece): number {
  const text = clean(piece.subCategory);
  if (!text) return DEFAULT_FORMALITY[piece.category];
  if (F1.test(text)) return 1;
  if (/牛仔/.test(text)) return 2;
  if (F4.test(text)) return /休闲/.test(text) ? 3 : 4;
  if (F3.test(text)) return 3;
  if (F2.test(text)) return 2;
  return DEFAULT_FORMALITY[piece.category];
}

/** 保暖程度，数字越大越厚；总和和气温对比。 */
export function warmthOf(piece: RatePiece): number {
  const text = clean(piece.subCategory);
  switch (piece.category) {
    case "top":
      if (/背心|吊带/.test(text)) return 0.6;
      if (/T恤|t恤|短袖|POLO|polo/.test(text)) return 1;
      if (/加绒|保暖/.test(text)) return 4;
      if (/毛衣/.test(text)) return 3.5;
      if (/卫衣/.test(text)) return 3;
      if (/针织/.test(text)) return 2.6;
      return 1.8;
    case "bottom":
      if (/短裤/.test(text)) return 0.6;
      if (/半裙|短裙|及膝|百褶/.test(text)) return 1.2;
      if (/加绒|羊毛/.test(text)) return 3.5;
      if (/牛仔/.test(text)) return 2.4;
      if (/休闲|阔腿|直筒|卫裤|工装/.test(text)) return 2.2;
      return 2;
    case "dress":
      if (/针织/.test(text)) return 3;
      if (/吊带|短袖|薄|衬衫裙/.test(text)) return 1.6;
      return 2.2;
    case "outerwear":
      if (/羽绒|棉服/.test(text)) return 5.5;
      if (/大衣/.test(text)) return 4;
      if (/开衫/.test(text)) return 2;
      if (/夹克|风衣|薄|西装/.test(text)) return 2.5;
      return 3;
    case "shoes":
      if (/拖鞋|凉鞋/.test(text)) return 0.2;
      if (/靴/.test(text)) return 1;
      return 0.5;
  }
}

const WARMTH_TARGETS: ReadonlyArray<readonly [number, number, number]> = [
  // [气温下限, 合适的保暖总和下限, 上限]
  [30, 1.4, 3.2], [25, 2.0, 4.2], [20, 3.4, 5.4], [15, 4.4, 7.6], [10, 6.5, 10], [5, 7.5, 12.5], [0, 9.5, 15], [-100, 11.5, 19],
];
export function warmthTarget(temperature: number): { low: number; high: number } {
  const row = WARMTH_TARGETS.find(([floor]) => temperature >= floor) as readonly [number, number, number];
  return { low: row[1], high: row[2] };
}

// ---------- 评分 ----------
export type DimensionKey = "color" | "scene" | "weather" | "complete" | "style";
export interface Dimension { key: DimensionKey; label: string; score: number; max: number; applicable: boolean; comment: string; notes: string[] }
export interface Rating {
  score: number; grade: string; summary: string; dimensions: Dimension[]; strengths: string[]; issues: string[];
  colors: Array<{ category: Category; name: string; hex: string | null }>;
}
const MAX = { color: 30, scene: 25, weather: 20, complete: 15, style: 10 } as const;
const LABELS: Readonly<Record<DimensionKey, string>> = { color: "配色", scene: "场合", weather: "天气", complete: "完整度", style: "统一感" };

const textOf = (piece: RatePiece) => clean(piece.subCategory);
const nameOf = (piece: RatePiece) => textOf(piece) || CATEGORY_LABELS[piece.category];
const has = (pieces: readonly RatePiece[], category: Category) => pieces.some((piece) => piece.category === category);

function rgbDistance(a: string, b: string): number {
  const channels = (hex: string) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
  const [r1, g1, b1] = channels(a) as [number, number, number];
  const [r2, g2, b2] = channels(b) as [number, number, number];
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

function colorDimension(pieces: readonly RatePiece[]): Dimension {
  const tones = pieces.filter((piece) => piece.category !== "shoes").map((piece) => toneOf(piece.colorName));
  const shoes = pieces.filter((piece) => piece.category === "shoes").map((piece) => toneOf(piece.colorName));
  if ([...tones, ...shoes].every((tone) => tone.kind === "unknown")) {
    return { key: "color", label: LABELS.color, score: 0, max: MAX.color, applicable: false, comment: "还没选颜色", notes: [] };
  }
  const harmony = colorHarmony(tones, shoes);
  return { key: "color", label: LABELS.color, score: (harmony.score / 100) * MAX.color, max: MAX.color, applicable: true, comment: harmony.main, notes: harmony.notes };
}

function sceneDimension(pieces: readonly RatePiece[], scene: RateScene | null | undefined): Dimension {
  const base = { key: "scene" as const, label: LABELS.scene, max: MAX.scene };
  if (!scene) return { ...base, score: 0, applicable: false, comment: "没选场合，这一项不计分", notes: [] };
  const notes: string[] = [];
  const formal = clamp(scene.formality, 1, 4);
  // 比场合更正式只是稍微过头，比场合更休闲才是真的不合适
  const gaps = pieces.map((piece) => { const diff = formalityOf(piece) - formal; return diff > 0 ? diff * 0.6 : -diff; });
  const average = gaps.reduce((sum, gap) => sum + gap, 0) / Math.max(1, gaps.length);
  let score = MAX.scene * Math.max(0, 1 - average * 0.35);
  const tooCasual = pieces.filter((piece) => formalityOf(piece) <= formal - 2);
  const tooFormal = pieces.filter((piece) => formalityOf(piece) >= formal + 2);
  if (tooCasual.length) notes.push(`「${tooCasual.map(nameOf).join("、")}」对「${scene.name}」来说偏休闲`);
  if (tooFormal.length) notes.push(`「${tooFormal.map(nameOf).join("、")}」对「${scene.name}」来说偏正式`);
  const joined = pieces.map(textOf).join(" ").toLowerCase();
  for (const raw of scene.forbiddenItems ?? []) {
    const word = clean(raw).replace(/\s+/g, "").toLowerCase();
    if (!word) continue;
    const hit = word === "全套正装" ? /西装|西服/.test(joined) && /西裤/.test(joined) : joined.replace(/\s+/g, "").includes(word);
    if (hit) { score -= 7; notes.push(`「${raw}」不适合这个场合`); }
  }
  if (formal >= 4 && !has(pieces, "outerwear") && !has(pieces, "dress")) { score -= 5; notes.push("正式场合建议加一件西装或外套"); }
  const palette = (scene.palette ?? []).filter((hex) => /^#[0-9a-f]{6}$/i.test(hex));
  const colored = pieces.map((piece) => toneOf(piece.colorName)).filter((tone): tone is Tone & { hex: string } => tone.hex !== null);
  let paletteNote = "";
  if (palette.length && colored.length) {
    const close = colored.filter((tone) => palette.some((hex) => rgbDistance(tone.hex, hex) < 70)).length;
    if (close / colored.length >= 0.5) { score += 3; paletteNote = "，颜色也接近这个场合推荐的配色"; }
  }
  score = clamp(score, 0, MAX.scene);
  const comment = notes.length ? notes[0] as string : average <= 0.7 ? `正式程度和「${scene.name}」很合适${paletteNote}` : `和「${scene.name}」的正式程度有些出入${paletteNote}`;
  return { ...base, score, applicable: true, comment, notes: notes.length ? notes : average > 0.7 ? [`整体正式程度和「${scene.name}」有些出入，可以看下面的建议`] : [] };
}

function weatherDimension(pieces: readonly RatePiece[], temperature: number | undefined): Dimension {
  const base = { key: "weather" as const, label: LABELS.weather, max: MAX.weather };
  if (temperature === undefined) return { ...base, score: 0, applicable: false, comment: "没有气温，这一项不计分", notes: [] };
  const dressLike = has(pieces, "dress");
  const sum = pieces.reduce((total, piece) => {
    // 连衣裙已经包含了上下装，同时选了就只算连衣裙
    if (dressLike && (piece.category === "top" || piece.category === "bottom")) return total;
    return total + warmthOf(piece);
  }, 0);
  const { low, high } = warmthTarget(temperature);
  const gap = sum < low ? low - sum : sum > high ? sum - high : 0;
  let score = MAX.weather * Math.max(0, 1 - gap / 3.5);
  const notes: string[] = [];
  const degrees = `${Math.round(temperature)}°C`;
  // 只差一点点的不算问题，不用提醒
  if (sum < low - 0.9) notes.push(`${degrees} 偏薄：再加一件外套，或换厚一点的上装`);
  if (sum > high + 0.9) notes.push(`${degrees} 偏厚：容易出汗，换薄一点的，或去掉外套`);
  const summerShoes = pieces.find((piece) => piece.category === "shoes" && /拖鞋|凉鞋/.test(textOf(piece)));
  if (summerShoes && temperature < 12) { score -= 4; notes.push(`${degrees} 穿「${nameOf(summerShoes)}」会冷脚`); }
  const bare = pieces.find((piece) => (piece.category === "bottom" && /短裤/.test(textOf(piece))) || (piece.category === "bottom" && /短裙/.test(textOf(piece))));
  if (bare && temperature < 12) { score -= 4; notes.push(`${degrees} 穿「${nameOf(bare)}」太凉`); }
  score = clamp(score, 0, MAX.weather);
  return { ...base, score, applicable: true, comment: notes[0] ?? (gap > 0 ? `${degrees}，厚度基本合适` : `${degrees}，穿着厚度合适`), notes };
}

function completeDimension(pieces: readonly RatePiece[], scene: RateScene | null | undefined, temperature: number | undefined): Dimension {
  const notes: string[] = [];
  let score: number = MAX.complete;
  const hasDress = has(pieces, "dress");
  if (!hasDress) {
    const missing = [has(pieces, "top") ? "" : "上装", has(pieces, "bottom") ? "" : "下装"].filter(Boolean);
    if (missing.length) { score -= 8; notes.push(`还缺${missing.join("和")}（或一条连衣裙）`); }
  } else if (has(pieces, "top") || has(pieces, "bottom")) { score -= 2; notes.push("连衣裙一般不再配上装或下装，除非是刻意叠穿"); }
  if (!has(pieces, "shoes")) { score -= 3; notes.push("还没选鞋"); }
  const needOuter = (temperature !== undefined && temperature < 16) || (scene !== null && scene !== undefined && scene.formality >= 4 && !(temperature !== undefined && temperature >= 26));
  if (needOuter && !has(pieces, "outerwear")) { score -= 4; notes.push(temperature !== undefined && temperature < 16 ? "这个气温建议带一件外套" : "正式场合建议加一件外套"); }
  score = clamp(score, 0, MAX.complete);
  return { key: "complete", label: LABELS.complete, score, max: MAX.complete, applicable: true, comment: notes[0] ?? "从上到下都齐了", notes };
}

function styleDimension(pieces: readonly RatePiece[]): Dimension {
  const base = { key: "style" as const, label: LABELS.style, max: MAX.style };
  if (pieces.length < 2) return { ...base, score: 0, applicable: false, comment: "只有一件，还看不出统一不统一", notes: [] };
  const levels = pieces.map((piece) => ({ piece, level: formalityOf(piece) }));
  const top = levels.reduce((best, entry) => (entry.level > best.level ? entry : best));
  const low = levels.reduce((best, entry) => (entry.level < best.level ? entry : best));
  const spread = top.level - low.level;
  const notes: string[] = [];
  let score: number = MAX.style;
  if (spread >= 3) { score = 2; notes.push(`「${nameOf(top.piece)}」很正式，「${nameOf(low.piece)}」很休闲，放在一起不协调`); }
  else if (spread === 2) { score = 6; notes.push(`「${nameOf(top.piece)}」偏正式，「${nameOf(low.piece)}」偏休闲，正式程度有落差`); }
  const sportShoes = pieces.some((piece) => piece.category === "shoes" && /运动|跑鞋/.test(textOf(piece)));
  if (sportShoes && levels.some((entry) => entry.level >= 4)) { score = Math.max(0, score - 2); if (!notes.length) notes.push("西装类配运动鞋要刻意搭才好看"); }
  return { ...base, score, applicable: true, comment: notes[0] ?? "各件的风格比较统一", notes };
}

const gradeOf = (score: number) => (score >= 85 ? "很出色" : score >= 72 ? "不错" : score >= 58 ? "还行，有几处可以改" : "建议调整");

export function rateOutfit(input: RateInput): Rating {
  const pieces = input.pieces;
  const dimensions = [
    colorDimension(pieces), sceneDimension(pieces, input.scene), weatherDimension(pieces, input.temperature),
    completeDimension(pieces, input.scene, input.temperature), styleDimension(pieces),
  ];
  const live = dimensions.filter((dimension) => dimension.applicable);
  const maxTotal = live.reduce((sum, dimension) => sum + dimension.max, 0);
  const total = live.reduce((sum, dimension) => sum + dimension.score, 0);
  const score = maxTotal ? Math.round((total / maxTotal) * 100) : 0;
  // 做得好：得分高并且没有任何提醒；可以改：得分不到九成的那几项的提醒，扣分多的排前面
  const strengths = live.filter((dimension) => dimension.score / dimension.max >= 0.85 && !dimension.notes.length).map((dimension) => `${dimension.label}：${dimension.comment}`);
  const issues = [...live].sort((a, b) => (b.max - b.score) - (a.max - a.score)).flatMap((dimension) => (dimension.score / dimension.max < 0.9 ? dimension.notes.map((note) => `${dimension.label}：${note}`) : []));
  const grade = gradeOf(score);
  return {
    score, grade, summary: issues.length ? `${grade}。最值得改的是：${issues[0]}` : `${grade}。没有明显的问题`,
    dimensions: dimensions.map((dimension) => ({ ...dimension, score: Math.round(dimension.score * 10) / 10 })),
    strengths, issues,
    colors: pieces.map((piece) => { const tone = toneOf(piece.colorName); return { category: piece.category, name: tone.kind === "unknown" ? clean(piece.colorName) : tone.name, hex: tone.hex }; }),
  };
}

// ---------- 怎么改、补全 ----------
export interface Improvement { category: Category; kind: "color" | "type" | "remove"; from: string | null; to: string; gain: number; reason: string }

function replaced(pieces: readonly RatePiece[], index: number, change: Partial<RatePiece>): RatePiece[] {
  return pieces.map((piece, position) => (position === index ? { ...piece, ...change } : piece));
}
function biggestGain(before: Rating, after: Rating): Dimension | undefined {
  let best: Dimension | undefined;
  let bestGain = 0.5;
  after.dimensions.forEach((dimension, index) => {
    const previous = before.dimensions[index];
    if (!previous || !dimension.applicable) return;
    const gain = dimension.score - previous.score;
    if (gain > bestGain) { best = dimension; bestGain = gain; }
  });
  return best;
}

/** 每一类里更常见、更稳妥的颜色排在前面：分数相差不大时按这个顺序选 */
const COLOR_FIRST: Readonly<Record<Category, readonly string[]>> = {
  top: ["白色", "米色", "浅蓝", "灰色", "黑色", "藏青", "粉色", "卡其"],
  bottom: ["黑色", "藏青", "卡其", "灰色", "蓝色", "米色", "白色", "棕色"],
  dress: ["黑色", "米色", "藏青", "白色", "酒红", "墨绿", "粉色", "浅蓝"],
  outerwear: ["黑色", "藏青", "卡其", "灰色", "米色", "棕色", "白色"],
  shoes: ["黑色", "白色", "棕色", "灰色", "米色", "藏青"],
};
export function colorOrder(category: Category): string[] {
  const first = COLOR_FIRST[category];
  return [...first, ...COLOR_CANDIDATES.filter((name) => !first.includes(name))];
}

/** 已经很好的搭配不再挑毛病；涨分不到这么多的改法不值得提 */
const GOOD_ENOUGH = 88;
const MIN_GAIN = 5;

/** 逐件试着换颜色、换款式（外套还可以不穿），看总分能涨多少，挑涨得最多的几条 */
export function suggestImprovements(input: RateInput, current: Rating, limit = 3): Improvement[] {
  if (current.score >= GOOD_ENOUGH) return [];
  const found: Improvement[] = [];
  input.pieces.forEach((piece, index) => {
    let best: Improvement | undefined;
    const label = CATEGORY_LABELS[piece.category];
    const consider = (kind: Improvement["kind"], to: string, pieces: readonly RatePiece[]) => {
      const next = rateOutfit({ ...input, pieces });
      const gain = next.score - current.score;
      if (gain < MIN_GAIN || (best && gain <= best.gain)) return;
      const dimension = biggestGain(current, next);
      const why = dimension ? `${dimension.label}更合适：${dimension.comment}` : "整体更协调";
      best = {
        category: piece.category, kind, gain,
        from: kind === "color" ? clean(piece.colorName) || null : clean(piece.subCategory) || null,
        to, reason: kind === "remove" ? `去掉${label}后，${why}` : `把${label}换成${to}后，${why}`,
      };
    };
    const currentColor = toneOf(piece.colorName).name;
    for (const name of colorOrder(piece.category)) if (name !== currentColor) consider("color", name, replaced(input.pieces, index, { colorName: name }));
    for (const name of TYPE_CANDIDATES[piece.category]) if (name !== clean(piece.subCategory)) consider("type", name, replaced(input.pieces, index, { subCategory: name }));
    if (piece.category === "outerwear") consider("remove", "不穿外套", input.pieces.filter((_, position) => position !== index));
    if (best) found.push(best);
  });
  return found.sort((a, b) => b.gain - a.gain).slice(0, limit);
}

export type Gender = "female" | "male" | "any";
export interface CompletedPiece extends RatePiece { added: boolean }
const SKIRTY = /裙/;

/** 把缺的几件补上：每一类试遍候选款式和颜色，取总分最高的；分数相差 1 分以内的，选更常见、更稳妥的 */
export function completeOutfit(input: RateInput, gender: Gender = "any"): { pieces: CompletedPiece[]; rating: Rating } {
  const chosen = new Map<Category, RatePiece>(input.pieces.map((piece) => [piece.category, piece]));
  const added = new Set<Category>();
  const temperature = input.temperature;
  const need: Category[] = [];
  if (!chosen.has("dress")) { if (!chosen.has("bottom")) need.push("bottom"); if (!chosen.has("top")) need.push("top"); }
  if (!chosen.has("shoes")) need.push("shoes");
  const cold = temperature !== undefined && temperature < 16;
  const formal = input.scene ? input.scene.formality >= 4 : false;
  const hot = temperature !== undefined && temperature >= 26;
  if (!chosen.has("outerwear") && (cold || (formal && !hot))) need.push("outerwear");
  for (const category of need) {
    const order = colorOrder(category);
    const tried: Array<{ piece: RatePiece; score: number; rank: number }> = [];
    TYPE_CANDIDATES[category].forEach((type, typeIndex) => {
      if (gender === "male" && SKIRTY.test(type)) return;
      for (const color of COLOR_CANDIDATES) {
        const piece: RatePiece = { category, subCategory: type, colorName: color };
        tried.push({ piece, score: rateOutfit({ ...input, pieces: [...chosen.values(), piece] }).score, rank: order.indexOf(color) * 10 + typeIndex });
      }
    });
    const top = Math.max(...tried.map((entry) => entry.score));
    const pick = tried.filter((entry) => entry.score >= top - 1).sort((a, b) => a.rank - b.rank)[0];
    if (pick) { chosen.set(category, pick.piece); added.add(category); }
  }
  const pieces = CATEGORIES.flatMap((category) => { const piece = chosen.get(category); return piece ? [{ ...piece, added: added.has(category) }] : []; });
  return { pieces, rating: rateOutfit({ ...input, pieces }) };
}

// ---------- 推荐几套 ----------
export interface Suggestion { pieces: CompletedPiece[]; rating: Rating; anchor: string }

/** 先从哪一类开始变花样：没有连衣裙就从上装；上装有了从下装；再往下是鞋、外套。都齐了就只有一套。 */
function anchorCategory(chosen: ReadonlySet<Category>): Category | null {
  if (chosen.has("dress")) return chosen.has("shoes") ? (chosen.has("outerwear") ? null : "outerwear") : "shoes";
  for (const category of ["top", "bottom", "shoes", "outerwear"] as const) if (!chosen.has(category)) return category;
  return null;
}
const signature = (pieces: readonly RatePiece[]) => pieces.map((entry) => `${entry.category}:${clean(entry.subCategory)}:${clean(entry.colorName)}`).join("|");

/**
 * 什么都不选也能给出几套：把每种常见款式配上最稳妥的两个颜色当“起点”，各自补全，按总分排序，
 * 起点的款式和颜色都不重复地取前几套，这样几套看起来是不一样的，不是同一件换几个颜色。
 * 已经选了的件保持不动。
 */
export function suggestOutfits(input: RateInput, gender: Gender = "any", limit = 3): Suggestion[] {
  const fixed = new Map<Category, RatePiece>(input.pieces.map((entry) => [entry.category, entry]));
  const anchor = anchorCategory(new Set(fixed.keys()));
  const completeFrom = (extra: RatePiece[]) => completeOutfit({ ...input, pieces: [...fixed.values(), ...extra] }, gender);
  if (anchor === null) { const only = completeFrom([]); return [{ pieces: only.pieces, rating: only.rating, anchor: "" }]; }

  const formal = input.scene ? clamp(input.scene.formality, 1, 4) : null;
  const types = TYPE_CANDIDATES[anchor].filter((type) => !(gender === "male" && SKIRTY.test(type)));
  // 和场合正式程度差得太远的起点没必要试；都被筛掉了就全都试
  const near = formal === null ? types : types.filter((type) => Math.abs(formalityOf({ category: anchor, subCategory: type }) - formal) <= 1);
  const starts = (near.length ? near : types).flatMap((type) => colorOrder(anchor).slice(0, 3).map((color) => ({ type, color })));
  const candidates: Array<Suggestion & { type: string; color: string }> = starts.map(({ type, color }) => {
    const done = completeFrom([{ category: anchor, subCategory: type, colorName: color }]);
    return { pieces: done.pieces, rating: done.rating, anchor: type, type, color };
  });
  // 连衣裙也是一种起点：没有上装也没有下装时，女装和不限都试几条
  if (anchor === "top" && !fixed.has("bottom") && gender !== "male") {
    for (const type of TYPE_CANDIDATES.dress) {
      for (const color of colorOrder("dress").slice(0, 2)) {
        const done = completeFrom([{ category: "dress", subCategory: type, colorName: color }]);
        candidates.push({ pieces: done.pieces, rating: done.rating, anchor: type, type, color });
      }
    }
  }
  candidates.sort((a, b) => b.rating.score - a.rating.score);
  const seenType = new Set<string>();
  const seenColor = new Set<string>();
  const seenLook = new Set<string>();
  const picked: Suggestion[] = [];
  for (const entry of candidates) {
    const key = signature(entry.pieces);
    if (seenLook.has(key) || seenType.has(entry.type) || seenColor.has(entry.color)) continue;
    seenLook.add(key); seenType.add(entry.type); seenColor.add(entry.color);
    picked.push({ pieces: entry.pieces, rating: entry.rating, anchor: entry.anchor });
    if (picked.length >= limit) break;
  }
  return picked;
}

// ---------- 配色搭档 ----------
export interface PartnerColor { name: string; hex: string | null; score: number; reason: string }
export interface PartnerGroup { key: "best" | "ok" | "careful"; title: string; note: string; colors: PartnerColor[] }

export function colorPartners(colorName: string): { color: { name: string; hex: string | null; kind: ToneKind }; groups: PartnerGroup[] } | null {
  const base = toneOf(colorName);
  if (base.kind === "unknown" || base.kind === "pattern") return null;
  const scored: PartnerColor[] = COLOR_CANDIDATES.filter((name) => name !== base.name).map((name) => {
    const other = toneOf(name);
    const harmony = colorHarmony([base, other]);
    return { name, hex: other.hex, score: harmony.score, reason: harmony.notes[0] ?? harmony.main };
  });
  const by = (low: number, high: number) => scored.filter((entry) => entry.score >= low && entry.score < high).sort((a, b) => b.score - a.score);
  return {
    color: { name: base.name, hex: base.hex, kind: base.kind },
    groups: [
      { key: "best", title: "很搭", note: "放心搭，不容易出错", colors: by(85, 101) },
      { key: "ok", title: "可以搭", note: "要注意面积和深浅", colors: by(68, 85) },
      { key: "careful", title: "要小心", note: "容易抢眼或显乱，除非你很有把握", colors: by(0, 68) },
    ].filter((group) => group.colors.length) as PartnerGroup[],
  };
}
