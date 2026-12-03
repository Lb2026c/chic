// 人台预览：一个没有五官的时装插画式人台，按款式画出不同的衣服。
// T 恤、衬衫、针织衫、卫衣、POLO、背心各有各的领口、袖子、下摆和细节；裤子、裙子、连衣裙、外套、鞋也一样。
// 输出是一段 SVG，转成 base64 当背景图用（小程序里不能直接写 <svg>）。
// 只是示意颜色和大致款式，不是真人试穿。不用照片，不涉及隐私，也不依赖网络。
import { swatchFromName } from "./color";

/** imageUrl：从衣橱选来的衣物照片，只给试搭板用，人台忽略它。 */
export interface Part { type?: string; color?: string; imageUrl?: string }
export interface Look { top?: Part; bottom?: Part; dress?: Part; outerwear?: Part; shoes?: Part }
export type Sleeve = "none" | "short" | "long";
export type TopKind = "tee" | "shirt" | "knit" | "hoodie" | "polo" | "tank" | "turtleneck" | "vest" | "crop";
export type BottomKind = "straight" | "cropped" | "jeans" | "trousers" | "wide" | "jogger" | "cargo" | "legging" | "shorts" | "skirt" | "midi" | "pleated" | "pencil" | "flare" | "bermuda";
export type DressKind = "aline" | "shirt" | "knit" | "slip" | "maxi" | "shift" | "qipao" | "jumpsuit";
export type OuterKind = "trench" | "blazer" | "jacket" | "coat" | "puffer" | "shell" | "cardigan" | "leather" | "denim" | "gilet";
export type ShoeKind = "sneaker" | "court" | "oxford" | "loafer" | "flat" | "pump" | "boot" | "sandal" | "martin" | "tallboot" | "maryjane" | "chunky";
export type PatternKind = "stripes" | "plaid" | "dots" | "floral" | "leopard" | "blocks";

/** 体型：身高、胖瘦怎么影响人台。由 bodyProfile.ts 的 figureBuild 算出。不传就是默认体型。 */
export interface Build { heightScale: number; widthScale: number; gender?: "female" | "male" | "any" }

export const STAGE_WIDTH = 200;
export const STAGE_HEIGHT = 348;

const SKIN = "#ecdcc8";
const SKIN_DEEP = "#d9c9b2";
const HAIR = "#2f2a27";
const EMPTY = "#e4e1d8";
const INK = "#15171a";

export const hasAny = (part?: Part) => Boolean(part && ((part.type ?? "").trim() || (part.color ?? "").trim()));

// ---------- 款式识别：按款式名里的关键词归类 ----------
const clean = (part?: Part) => (part?.type ?? "").replace(/\s+/g, "").toLowerCase();

export function topKind(part?: Part): TopKind {
  const t = clean(part);
  if (/马甲|针织背心|毛衣背心/.test(t)) return "vest";
  if (/背心|吊带|无袖/.test(t)) return "tank";
  if (/polo/.test(t)) return "polo";
  if (/卫衣|连帽/.test(t)) return "hoodie";
  if (/高领|半高领|打底衫/.test(t)) return "turtleneck";
  if (/短款|露脐|cropped/.test(t)) return "crop";
  if (/毛衣|针织|抓绒/.test(t)) return "knit";
  if (/衬衫|衬衣/.test(t)) return "shirt";
  return "tee";
}
export function topSleeve(part?: Part): Sleeve {
  const t = clean(part);
  if (/无袖|背心|吊带/.test(t)) return "none";
  if (/长袖/.test(t)) return "long";
  if (/短袖|半袖|t恤|polo/.test(t)) return "short";
  const kind = topKind(part);
  return kind === "tank" || kind === "vest" ? "none" : kind === "polo" || kind === "tee" || kind === "crop" ? "short" : "long";
}
export function bottomKind(part?: Part): BottomKind {
  const t = clean(part);
  if (/短裤/.test(t)) return "shorts";
  if (/五分|中裤|骑行|百慕大/.test(t)) return "bermuda";
  if (/中长|长裙|百褶长|及踝/.test(t)) return "midi";
  if (/百褶/.test(t)) return "pleated";
  if (/铅笔|包臀|一步裙/.test(t)) return "pencil";
  if (/裙/.test(t)) return "skirt";
  if (/牛仔/.test(t)) return "jeans";
  if (/西裤|西装裤|西服裤/.test(t)) return "trousers";
  if (/打底|紧身|瑜伽|压缩/.test(t)) return "legging";
  if (/喇叭/.test(t)) return "flare";
  if (/阔腿|宽松/.test(t)) return "wide";
  if (/工装|口袋/.test(t)) return "cargo";
  if (/运动裤|卫裤|束脚|速干裤|冲锋裤|雪裤|抓绒裤|保暖裤/.test(t)) return "jogger";
  if (/九分|七分|八分/.test(t)) return "cropped";
  return "straight";
}
export function dressKind(part?: Part): DressKind {
  const t = clean(part);
  if (/旗袍|中式|改良/.test(t)) return "qipao";
  if (/连体|jumpsuit/.test(t)) return "jumpsuit";
  if (/衬衫裙/.test(t)) return "shirt";
  if (/针织/.test(t)) return "knit";
  if (/长裙|及踝|拖地/.test(t)) return "maxi";
  if (/缎面|丝绒|小黑裙|吊带|丝质|礼服/.test(t)) return "slip";
  if (/宽松|直筒|t恤裙|卫衣裙/.test(t)) return "shift";
  return "aline";
}
export function dressSleeve(part?: Part): Sleeve {
  const t = clean(part);
  if (/无袖|吊带/.test(t)) return "none";
  if (/长袖/.test(t)) return "long";
  if (/短袖/.test(t)) return "short";
  const kind = dressKind(part);
  return kind === "slip" ? "none" : kind === "knit" ? "long" : "short";
}
export function outerKind(part?: Part): OuterKind {
  const t = clean(part);
  if (/马甲|背心/.test(t)) return "gilet";
  if (/皮衣|皮夹克|机车|飞行/.test(t)) return "leather";
  if (/牛仔/.test(t)) return "denim";
  if (/风衣/.test(t)) return "trench";
  if (/西装|西服|blazer/.test(t)) return "blazer";
  if (/羽绒|棉服|棉衣|滑雪服/.test(t)) return "puffer";
  if (/冲锋|防风|防水|防晒|雨衣|软壳/.test(t)) return "shell";
  if (/大衣|呢|斗篷/.test(t)) return "coat";
  if (/开衫|披肩/.test(t)) return "cardigan";
  return "jacket";
}
export function shoeKind(part?: Part): ShoeKind {
  const t = clean(part);
  if (/马丁|切尔西/.test(t)) return "martin";
  if (/长靴|过膝|高筒|骑士/.test(t)) return "tallboot";
  if (/玛丽珍/.test(t)) return "maryjane";
  if (/老爹|厚底|增高/.test(t)) return "chunky";
  if (/凉鞋|拖鞋|人字拖/.test(t)) return "sandal";
  if (/靴|登山|雪地/.test(t)) return "boot";
  if (/高跟|浅口|低跟|跟鞋|玛丽珍/.test(t)) return "pump";
  if (/乐福|豆豆/.test(t)) return "loafer";
  if (/皮鞋|德比|牛津|正装/.test(t)) return "oxford";
  if (/平底|芭蕾/.test(t)) return "flat";
  if (/运动|跑鞋|训练|防滑|胶底/.test(t)) return "sneaker";
  return "court";
}

// ---------- 颜色 ----------
const HEX = /^#[0-9a-f]{6}$/i;
const PATTERN_WORDS = /格子?|条纹|竖条|横条|印花|碎花|花|波点|豹纹|拼色|撞色|彩色?/g;

export function patternOf(part?: Part): PatternKind | undefined {
  const name = (part?.color ?? "").trim();
  if (!name) return undefined;
  if (/条/.test(name)) return "stripes";
  if (/格/.test(name)) return "plaid";
  if (/波点/.test(name)) return "dots";
  if (/豹/.test(name)) return "leopard";
  if (/花/.test(name)) return "floral";
  if (/拼色|撞色|彩/.test(name)) return "blocks";
  return undefined;
}
/** 颜色名 → 色值；花纹里带的颜色（“蓝格子”）取前面的颜色。认不出返回 undefined。 */
export function tone(part?: Part): string | undefined {
  const name = (part?.color ?? "").trim();
  if (!name) return undefined;
  if (HEX.test(name)) return name.toLowerCase();
  const direct = swatchFromName(name);
  if (direct) return direct;
  const stripped = name.replace(PATTERN_WORDS, "");
  return stripped ? swatchFromName(stripped) : undefined;
}

function rgb(color: string) {
  const n = parseInt(color.slice(1), 16);
  return [Math.floor(n / 65536) % 256, Math.floor(n / 256) % 256, n % 256];
}
function mix(a: string, b: string, t: number) {
  const x = rgb(a);
  const y = rgb(b);
  const channel = (i: number) => Math.round((x[i] ?? 0) + ((y[i] ?? 0) - (x[i] ?? 0)) * t).toString(16).padStart(2, "0");
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}
const shade = (color: string, t = 0.18) => mix(color, "#000000", t);
const light = (color: string, t = 0.25) => mix(color, "#ffffff", t);
const luma = (color: string) => { const c = rgb(color); return ((c[0] ?? 0) * 0.299 + (c[1] ?? 0) * 0.587 + (c[2] ?? 0) * 0.114) / 255; };
/** 浅色衣服（白、米、浅灰）放在浅色底上会“消失”，给它们加一圈细描边。 */
export const OUTLINE = "#9a978e";
export const isLightPaint = (base: string) => luma(base) > 0.8;

interface Paint { fill: string; base: string; defs: string }
const PATTERN_DEFAULTS: Record<string, string[]> = {
  stripes: ["#f4f2ec", "#34425e"], plaid: ["#cfcabf", "#3a3a3a"], dots: ["#f4f0e6", "#b5472b"],
  floral: ["#f4f0e6", "#c46a5a"], leopard: ["#cfa86a", "#4a3426"], blocks: ["#e8e2d4", "#34425e"],
};
function patternDef(id: string, kind: PatternKind, base: string, sec: string) {
  const open = (x: number, size: number) => `<pattern id="${id}" x="${x}" y="0" width="${size}" height="${size}" patternUnits="userSpaceOnUse">`;
  if (kind === "stripes") return `${open(97.5, 10)}<rect width="10" height="10" fill="${base}"/><rect width="5" height="10" fill="${sec}"/></pattern>`;
  if (kind === "blocks") return `${open(90, 20)}<rect width="20" height="20" fill="${base}"/><rect width="10" height="20" fill="${sec}"/></pattern>`;
  if (kind === "plaid") return `${open(97.5, 10)}<rect width="10" height="10" fill="${base}"/><rect width="5" height="10" fill="${sec}" opacity=".42"/><rect width="10" height="5" fill="${sec}" opacity=".42"/></pattern>`;
  if (kind === "dots") return `${open(94, 12)}<rect width="12" height="12" fill="${base}"/><circle cx="6" cy="6" r="2.4" fill="${sec}"/></pattern>`;
  if (kind === "floral") return `${open(94, 14)}<rect width="14" height="14" fill="${base}"/><circle cx="7" cy="7" r="2" fill="${sec}"/><circle cx="7" cy="3.6" r="1.4" fill="${sec}" opacity=".8"/><circle cx="7" cy="10.4" r="1.4" fill="${sec}" opacity=".8"/><circle cx="3.6" cy="7" r="1.4" fill="${sec}" opacity=".8"/><circle cx="10.4" cy="7" r="1.4" fill="${sec}" opacity=".8"/></pattern>`;
  return `${open(93, 14)}<rect width="14" height="14" fill="${base}"/><ellipse cx="4" cy="4" rx="2.6" ry="1.6" fill="${sec}"/><ellipse cx="11" cy="8" rx="2.2" ry="1.8" fill="${sec}"/><ellipse cx="5" cy="11" rx="2.4" ry="1.4" fill="${sec}"/></pattern>`;
}
function paintOf(part: Part | undefined, key: string): Paint {
  const picked = tone(part);
  const pattern = patternOf(part);
  if (pattern) {
    const defaults = PATTERN_DEFAULTS[pattern] ?? ["#e8e2d4", "#34425e"];
    const base = picked ?? defaults[0] ?? EMPTY;
    const sec = picked ? (luma(base) > 0.55 ? shade(base, 0.55) : light(base, 0.75)) : defaults[1] ?? INK;
    return { fill: `url(#pt-${key})`, base, defs: patternDef(`pt-${key}`, pattern, base, sec) };
  }
  const base = picked ?? EMPTY;
  return { fill: base, base, defs: "" };
}

// ---------- 小工具：左半边画好，镜像成右半边 ----------
const MIRROR = 'transform="translate(200 0) scale(-1 1)"';
const twin = (inner: string) => `<g>${inner}</g><g ${MIRROR}>${inner}</g>`;
const fillPath = (d: string, fill: string, extra = "") => `<path d="${d}" fill="${fill}"${extra}/>`;
/** 一块布料：底色 + 左侧的暗部，让它有一点体积 */
const cloth = (d: string, fill: string, outline = "") => `<path d="${d}" fill="${fill}"${outline}/><path d="${d}" fill="url(#sh)"/>`;
const line = (d: string, stroke: string, width = 1, opacity = 1, dash = "") =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${opacity < 1 ? ` opacity="${opacity}"` : ""}${dash ? ` stroke-dasharray="${dash}"` : ""}/>`;
const dot = (x: number, y: number, r: number, fill: string) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const group = (name: string, inner: string) => `<g data-g="${name}">${inner}</g>`;
const ribs = (x1: number, x2: number, y1: number, y2: number, stroke: string, step = 2.6) => {
  let out = "";
  for (let x = x1; x <= x2; x += step) out += `M ${x.toFixed(1)} ${y1} L ${x.toFixed(1)} ${y2} `;
  return line(out.trim(), stroke, 0.7, 0.45);
};

// ---------- 人台本身 ----------
const LEG = "M 71 150 L 100.5 150 L 98.5 232 Q 96.5 272 93 312 L 80 312 Q 78 272 74 232 Q 70 190 71 150 Z";
const FOOT = "M 80 310 L 93 310 Q 96 322 96 328 Q 96 333 91 333 L 82 333 Q 78 333 78 328 Q 78 320 80 310 Z";
const ARM = "M 71 61 Q 59 63 56 80 L 51 140 Q 49 154 51.5 162 L 62 163 Q 64 152 66 140 L 75 94 Z";
const HAND = "M 51.5 160 Q 49 172 52 182 Q 56 187 60 182 Q 63 172 62 161 Z";
const TORSO = "M 100.5 55 L 93 55 Q 80 58 71.5 64 Q 72 80 73 95 Q 77 110 76 124 Q 71 140 70 156 L 100.5 156 Z";
const NECK = "M 100.5 34 L 94.5 34 L 94 52 Q 97 56 100.5 56 Z";
const HEAD = "M 100.5 5 Q 87.5 5 87 21 Q 87 35 95 41 Q 98 43 100.5 43 Z";
const HAIR_CAP = "M 100.5 3.5 Q 85 3 85 20 Q 85 25 86.5 29 Q 86.5 17 94 12 Q 100 10 100.5 10 Z";

const HAIR_LONG = "M 100.5 3.5 Q 83.5 3 83 24 Q 82.5 50 79 74 Q 90 79 100.5 77 Z";
const hairBack = (gender?: string) => (gender === "female" ? twin(fillPath(HAIR_LONG, HAIR)) : "");
const headSvg = () => twin(`${fillPath(HEAD, SKIN)}${fillPath(HAIR_CAP, HAIR)}`);
function bodySvg() {
  return [
    `<ellipse cx="100" cy="343" rx="46" ry="4" fill="${INK}" opacity=".1"/>`,
    twin(`${cloth(LEG, SKIN)}${cloth(FOOT, SKIN)}${cloth(ARM, SKIN)}${cloth(HAND, SKIN)}`),
    twin(`${cloth(TORSO, SKIN)}${fillPath(NECK, SKIN_DEEP)}`),
  ].join("");
}

// ---------- 袖子 ----------
const SLEEVE_SHORT = "M 71 61 Q 60 62 55.5 75 L 53.5 98 L 72 101 L 75 92 Z";
const SLEEVE_LONG = "M 71 61 Q 58 63 55 80 L 49.5 158 L 63.5 161 L 69 126 L 75 94 Z";
const SLEEVE_LOOSE = "M 71 61 Q 56 63 52 82 L 46 160 L 64 163 L 70 128 L 75 94 Z";
const CUFF_FIT = "M 50 151 L 65 154 L 63.5 161.5 L 49.5 158.5 Z";
const CUFF_LOOSE = "M 46.5 152 L 66 155 L 64 162.5 L 46 159.5 Z";
function sleeveSvg(kind: Sleeve, fill: string, loose = false) {
  if (kind === "none") return "";
  return twin(cloth(kind === "short" ? SLEEVE_SHORT : loose ? SLEEVE_LOOSE : SLEEVE_LONG, fill));
}

// ---------- 上装 ----------
const TEE_BODY = "M 100.5 57 L 91 57 Q 79 59 71 63 Q 72 80 74 96 Q 78 112 76 126 L 73.5 150 Q 87 153 100.5 152 Z";
const SHIRT_BODY = "M 100.5 57 L 91 57 Q 79 59 71 63 Q 72 80 74 96 Q 78 112 76 126 L 73 158 Q 87 162 100.5 161 Z";
const BOXY_BODY = "M 100.5 57 L 91 57 Q 78 59 70 63 Q 71 80 72 96 Q 74 112 73.5 126 L 71.5 152 Q 86 155 100.5 154 Z";
const TANK_BODY = "M 100.5 74 Q 92 74 88.5 62 L 87.5 57 L 80 57 Q 78.5 76 74.5 96 Q 78 112 76 126 L 73.5 150 Q 87 153 100.5 152 Z";
const CREW_LINE = "M 91 57 C 91 63.5 95 66.8 100.5 66.8";
const CREW_CUT = "M 91 56.5 C 91 63.5 95 66.8 100.5 66.8 L 100.5 56.5 Z";

function topSvg(part: Part, paint: Paint) {
  const kind = topKind(part);
  const sleeve = topSleeve(part);
  const c = paint.fill;
  const dk = shade(paint.base, 0.22);
  const lt = light(paint.base, 0.3);
  const loose = kind === "hoodie" || kind === "knit" || kind === "turtleneck";
  let out = sleeveSvg(sleeve, c, loose);
  if (kind === "turtleneck") {
    out += twin(cloth(BOXY_BODY, c));
    out += twin(fillPath("M 100.5 43 L 94.2 43 Q 91.5 50 90.8 59 Q 95 62 100.5 62 Z", shade(paint.base, 0.06), ` stroke="${dk}" stroke-width=".7" stroke-linejoin="round"`) + ribs(92, 100, 44, 61, dk, 2.6));
    out += twin(fillPath("M 72 147 L 100.5 149 L 100.5 155 Q 86 156 71.5 153 Z", shade(paint.base, 0.1)) + ribs(74, 100, 148, 155, dk) + ribs(76, 90, 70, 140, dk, 4.2));
    if (sleeve === "long") out += twin(fillPath(CUFF_LOOSE, shade(paint.base, 0.1)) + ribs(47, 65, 153, 161, dk, 2.4));
  } else if (kind === "vest") {
    out += twin(cloth("M 100.5 78 L 92.5 64 L 88.5 57 L 80 57 Q 78.5 76 74.5 96 Q 78 112 76 126 L 73.5 150 Q 87 153 100.5 152 Z", c) + line("M 88.5 57.2 L 100.5 78", dk, 2.4) + line("M 80.5 58 Q 79 76 75 96", dk, 2.2, 0.8));
    out += twin(fillPath("M 74 147 L 100.5 149 L 100.5 153.5 Q 86 154.5 73.5 151.5 Z", shade(paint.base, 0.1)) + ribs(76, 100, 148, 153, dk) + ribs(77, 98, 82, 144, dk, 4.4));
  } else if (kind === "crop") {
    out += twin(cloth("M 100.5 57 L 91 57 Q 79 59 71 63 Q 72 80 74 96 Q 77 108 76.5 118 Q 88 121 100.5 120 Z", c) + fillPath(CREW_CUT, SKIN_DEEP) + line(CREW_LINE, dk, 1.8) + line("M 76.5 118 Q 88 121 100.5 120", dk, 0.9, 0.6));
    if (sleeve === "short") out += twin(line("M 53.8 98.1 L 72 101", dk, 0.9, 0.7));
  } else if (kind === "tee") {
    out += twin(cloth(TEE_BODY, c) + fillPath(CREW_CUT, SKIN_DEEP) + line(CREW_LINE, dk, 1.8));
    if (sleeve === "short") out += twin(line("M 53.8 98.1 L 72 101", dk, 0.9, 0.7));
    out += twin(line("M 74.5 148 Q 87 151 100.5 150", dk, 0.9, 0.55));
  } else if (kind === "shirt") {
    out += twin(cloth(SHIRT_BODY, c) + fillPath("M 92 56.5 L 100.5 56.5 L 100.5 74 Z", SKIN_DEEP));
    out += twin(`${fillPath("M 89.5 55 L 96.5 53.5 L 100.5 75 L 94 69 Z", lt, ` stroke="${dk}" stroke-width=".8" stroke-linejoin="round"`)}`);
    out += line("M 100.5 75 L 100.5 160", dk, 0.9, 0.7);
    for (const y of [86, 100, 114, 128, 142, 154]) out += dot(100.5, y, 1.25, dk);
    out += twin(fillPath("M 74 120 L 80 120 L 80 128 L 73.6 128 Z", "none", ` stroke="${dk}" stroke-width=".7" opacity=".55"`));
    if (sleeve === "long") out += twin(fillPath(CUFF_FIT, shade(paint.base, 0.1), ` stroke="${dk}" stroke-width=".7"`) + dot(58, 157, 1, dk));
    if (sleeve === "short") out += twin(line("M 53.8 98.1 L 72 101", dk, 0.9, 0.7));
  } else if (kind === "knit") {
    out += twin(cloth(BOXY_BODY, c) + fillPath(CREW_CUT, SKIN_DEEP) + line(CREW_LINE, dk, 3.4));
    out += twin(fillPath("M 72 147 L 100.5 149 L 100.5 155 Q 86 156 71.5 153 Z", shade(paint.base, 0.1)) + ribs(74, 100, 148, 155, dk));
    if (sleeve === "long") out += twin(fillPath(CUFF_LOOSE, shade(paint.base, 0.1)) + ribs(47, 65, 153, 161, dk, 2.4));
    out += twin(ribs(76, 98, 72, 142, dk, 4.2));
  } else if (kind === "hoodie") {
    out = twin(fillPath("M 100.5 45 Q 88 44 82 53 Q 78 62 84 68 L 100.5 72 Z", shade(paint.base, 0.2))) + out;
    out += twin(cloth(BOXY_BODY, c) + fillPath("M 91.5 56.5 Q 95 64 100.5 65 L 100.5 56.5 Z", SKIN_DEEP) + line("M 90.5 56 Q 94.5 66 100.5 66", dk, 2.4));
    out += twin(`${fillPath("M 79 127 L 100.5 127 L 100.5 148 L 75.5 148 Q 76.5 137 79 127 Z", shade(paint.base, 0.08), ` stroke="${dk}" stroke-width=".9" stroke-linejoin="round"`)}`);
    out += twin(line("M 96 67 L 95 92", lt, 1.3) + dot(95, 93.5, 1.4, lt));
    out += twin(fillPath("M 72 147 L 100.5 149 L 100.5 155 Q 86 156 71.5 153 Z", shade(paint.base, 0.1)));
    if (sleeve === "long") out += twin(fillPath(CUFF_LOOSE, shade(paint.base, 0.1)));
  } else if (kind === "polo") {
    out += twin(cloth(TEE_BODY, c) + fillPath("M 91 56.5 L 100.5 56.5 L 100.5 72 Z", SKIN_DEEP));
    out += twin(`${fillPath("M 89.5 55.5 L 97 54 L 100.5 73 L 93.5 66 Z", lt, ` stroke="${dk}" stroke-width=".8" stroke-linejoin="round"`)}`);
    out += fillPath("M 98 68 L 103 68 L 103 90 L 98 90 Z", shade(paint.base, 0.12), ` stroke="${dk}" stroke-width=".6"`) + dot(100.5, 74, 1.1, dk) + dot(100.5, 84, 1.1, dk);
    out += twin(line("M 53.8 98.1 L 72 101", lt, 1.6) + line("M 74.5 148 Q 87 151 100.5 150", dk, 0.9, 0.55));
  } else {
    out += twin(cloth(TANK_BODY, c) + line("M 87.5 57.6 Q 91 72 100.5 74", dk, 1.4, 0.8) + line("M 74.5 148 Q 87 151 100.5 150", dk, 0.9, 0.55));
  }
  return group(`top:${kind}`, out);
}

// ---------- 下装 ----------
const WAIST = "M 100.5 115 L 77 115 L 76 122 L 100.5 122 Z";
function legD(hip: number, ankle: number, inner: number, hem: number) {
  return `M 100.5 115 L 77 115 Q ${hip + 2} 135 ${hip} 156 Q ${((hip + ankle) / 2 - 1).toFixed(1)} 236 ${ankle} ${hem} L ${inner} ${hem} L 98.5 168 Q 100.5 163 100.5 152 Z`;
}
function skirtD(hemX: number, hemY: number) {
  return `M 100.5 115 L 77 115 Q 73.5 135 ${hemX + 5} ${hemY - 34} L ${hemX} ${hemY} Q ${((hemX + 100.5) / 2).toFixed(1)} ${hemY + 5} 100.5 ${hemY + 2} Z`;
}
function bottomSvg(part: Part, paint: Paint) {
  const kind = bottomKind(part);
  const c = paint.fill;
  const dk = shade(paint.base, 0.22);
  const lt = light(paint.base, 0.32);
  const band = shade(paint.base, 0.12);
  let out = "";
  if (kind === "skirt" || kind === "midi") {
    const hemX = kind === "skirt" ? 63 : 57;
    const hemY = kind === "skirt" ? 240 : 284;
    out += twin(cloth(skirtD(hemX, hemY), c) + fillPath(WAIST, band));
    out += twin(line(`M 80 124 Q ${hemX + 11} ${hemY * 0.6} ${hemX + 9} ${hemY - 1}`, dk, 0.9, 0.35) + line(`M 90 124 Q ${hemX + 24} ${hemY * 0.6} ${hemX + 24} ${hemY + 2}`, dk, 0.9, 0.3));
    out += twin(line(`M ${hemX + 0.5} ${hemY - 1.5} Q ${(hemX + 100.5) / 2} ${hemY + 3} 100.5 ${hemY + 0.5}`, lt, 0.9, 0.5));
    return group(`bottom:${kind}`, out);
  }
  if (kind === "pleated") {
    const hemX = 56;
    const hemY = 238;
    out += twin(cloth(skirtD(hemX, hemY), c) + fillPath(WAIST, band));
    let pleats = "";
    for (let i = 0; i < 6; i++) pleats += `M ${(79 + i * 4.2).toFixed(1)} 124 L ${(hemX + 2 + i * 8.2).toFixed(1)} ${hemY} `;
    out += twin(line(pleats.trim(), dk, 0.9, 0.45) + line(`M ${hemX + 0.5} ${hemY - 1.5} Q ${(hemX + 100.5) / 2} ${hemY + 3} 100.5 ${hemY + 0.5}`, lt, 0.9, 0.5));
    return group("bottom:pleated", out);
  }
  if (kind === "pencil") {
    out += twin(cloth("M 100.5 115 L 77 115 Q 72 135 71 156 Q 72 190 74.5 224 L 75.5 232 Q 88 236 100.5 235 Z", c) + fillPath(WAIST, band) + line("M 80 130 Q 78 180 78 226", dk, 0.9, 0.3));
    out += line("M 100.5 212 L 100.5 235", dk, 1.1, 0.6);
    return group("bottom:pencil", out);
  }
  if (kind === "flare") {
    out += twin(cloth("M 100.5 115 L 77 115 Q 73 135 72 156 Q 74 236 73 262 Q 69 296 61 316 L 95.5 316 L 98.5 168 Q 100.5 163 100.5 152 Z", c) + fillPath(WAIST, band) + line("M 85 170 L 83 314", dk, 0.9, 0.3));
    return group("bottom:flare", out);
  }
  if (kind === "bermuda") {
    out += twin(cloth(legD(71, 71.5, 96.2, 262), c) + fillPath(WAIST, band) + line("M 71.6 255 L 96.2 259", dk, 0.9, 0.55) + line("M 77 124 Q 80 134 88 136", dk, 0.9, 0.5));
    return group("bottom:bermuda", out);
  }
  if (kind === "legging") {
    out += twin(cloth("M 100.5 115 L 77 115 Q 72 135 71 156 Q 73 232 79.6 316 L 93 316 Q 96 272 98.5 232 L 98.5 164 Q 100.5 160 100.5 152 Z", c) + fillPath(WAIST, band));
    return group("bottom:legging", out);
  }
  if (kind === "shorts") {
    out += twin(cloth(legD(71, 71.5, 97.8, 216), c) + fillPath(WAIST, band) + line("M 71 209 L 97.6 213", dk, 0.9, 0.55) + line("M 75 122 Q 79 132 87 134", dk, 0.9, 0.5));
    return group("bottom:shorts", out);
  }
  const spec: Record<string, number[]> = { straight: [71, 75.5, 96.5, 316], cropped: [71, 75.5, 96.5, 291], jeans: [71, 76.5, 96, 316], trousers: [71, 76, 96, 316], wide: [70, 61, 97.5, 316], cargo: [71, 75, 96.5, 316], jogger: [71, 77, 95.5, 302] };
  const s = spec[kind] ?? [71, 75.5, 96.5, 316];
  out += twin(cloth(legD(s[0] ?? 70, s[1] ?? 75, s[2] ?? 96.5, s[3] ?? 316), c));
  if (kind === "jeans") {
    out += twin(fillPath(WAIST, band) + line("M 77 124 Q 80 138 91 140", lt, 0.9, 0.85, "2 1.6") + line("M 76 121.5 L 100.5 121.5", lt, 0.8, 0.8, "2 1.6") + line("M 72 162 Q 74.5 240 77 314", lt, 0.8, 0.5, "2 1.6") + dot(76, 125, 1, lt) + dot(91, 140.4, 1, lt));
    out += twin(fillPath("M 78 115 L 80.2 115 L 80.2 122 L 78 122 Z", dk) + fillPath("M 90 115 L 92.2 115 L 92.2 122 L 90 122 Z", dk));
    out += line("M 99.3 122 L 99.3 142 Q 99.3 147 94.5 147.5", lt, 0.9, 0.85, "2 1.6");
  } else if (kind === "trousers") {
    out += twin(fillPath(WAIST, band) + line("M 86 170 L 86.6 314", lt, 0.9, 0.55) + line("M 74 123 L 80.5 135", dk, 0.9, 0.6));
    out += twin(fillPath("M 100.5 114 L 77 114 L 76.4 119 L 100.5 119 Z", "#2c2723")) + fillPath("M 97.4 114 L 103.6 114 L 103.6 119 L 97.4 119 Z", "none", ` stroke="#c9b79c" stroke-width="1.1"`);
  } else if (kind === "jogger") {
    out += twin(fillPath(WAIST, band) + fillPath("M 77 301 L 95.7 301 L 94.7 316 L 77.8 316 Z", shade(paint.base, 0.14)) + ribs(78.5, 94, 302, 315, dk, 2.2) + line("M 72 190 Q 75 250 79 296", dk, 0.9, 0.3));
    out += twin(line("M 98 122 Q 96.5 130 96.5 136", lt, 1.2) + dot(96.5, 137.5, 1.2, lt));
  } else if (kind === "cargo") {
    out += twin(fillPath(WAIST, band) + fillPath("M 70.4 172 L 83 172 L 83 198 L 70.4 198 Z", shade(paint.base, 0.1), ` stroke="${dk}" stroke-width=".9"`) + line("M 70.6 178 L 83 178", dk, 0.9, 0.7) + line("M 72 124 Q 78 138 88 140", dk, 0.9, 0.45));
  } else {
    out += twin(fillPath(WAIST, band) + line("M 75 123 Q 80 134 88 136", dk, 0.9, 0.45));
    if (kind === "wide") out += twin(line("M 80 170 Q 74 240 68 312", dk, 0.9, 0.3));
  }
  return group(`bottom:${kind}`, out);
}

// ---------- 连衣裙 ----------
function qipaoSvg(paint: Paint) {
  const c = paint.fill;
  const dk = shade(paint.base, 0.22);
  const lt = light(paint.base, 0.4);
  let out = sleeveSvg("short", c);
  out += twin(cloth("M 100.5 62 L 93 58 Q 79 59 71 63 Q 72 80 74 96 Q 78 108 76.5 122 Q 72 150 70 190 Q 68 232 66 284 Q 84 290 100.5 288 Z", c));
  out += twin(fillPath("M 100.5 43 L 94.5 43 Q 92 50 92 60 L 100.5 62 Z", shade(paint.base, 0.05), ` stroke="${lt}" stroke-width=".8" stroke-linejoin="round"`));
  out += line("M 100.5 62 Q 91 70 80.5 88 L 75 97", lt, 1.4, 0.95);
  out += dot(95.5, 66, 1.3, lt) + dot(89.5, 73, 1.3, lt) + dot(84.5, 80, 1.3, lt);
  out += twin(line("M 53.8 98.1 L 72 101", lt, 1, 0.8) + line("M 66.8 284 L 70.2 236", lt, 1.3, 0.85) + line("M 66 284 Q 84 290 100.5 288", lt, 1.6, 0.85) + line("M 78 124 Q 74 190 71 240", dk, 0.9, 0.25));
  return out;
}
function jumpsuitSvg(paint: Paint, sleeve: Sleeve) {
  const c = paint.fill;
  const dk = shade(paint.base, 0.22);
  const lt = light(paint.base, 0.3);
  let out = sleeveSvg(sleeve, c);
  out += twin(cloth(legD(71, 75.5, 96.5, 316), c) + line("M 86 150 L 86.6 314", lt, 0.9, 0.45));
  out += twin(cloth("M 100.5 57 L 91 57 Q 79 59 71 63 Q 72 80 74 96 Q 78 112 76 126 L 75.5 140 L 100.5 140 Z", c));
  out += twin(fillPath("M 92 56.5 L 100.5 74 L 100.5 56.5 Z", SKIN_DEEP) + line("M 91 57 L 100.5 74", dk, 1.3));
  out += twin(fillPath("M 75.8 118 L 100.5 119 L 100.5 126 L 75.4 125 Z", shade(paint.base, 0.3)));
  out += fillPath("M 96 117 L 105 117 L 105 127 L 96 127 Z", "none", ` stroke="${lt}" stroke-width="1.3"`);
  if (sleeve === "short") out += twin(line("M 53.8 98.1 L 72 101", dk, 0.9, 0.6));
  return out;
}
function dressSvg(part: Part, paint: Paint) {
  const kind = dressKind(part);
  const sleeve = dressSleeve(part);
  if (kind === "qipao") return group("dress:qipao", qipaoSvg(paint));
  if (kind === "jumpsuit") return group("dress:jumpsuit", jumpsuitSvg(paint, sleeve));
  const c = paint.fill;
  const dk = shade(paint.base, 0.22);
  const lt = light(paint.base, 0.3);
  const upper = "M 100.5 57 L 91 57 Q 79 59 71 63 Q 72 80 74 96 Q 77 108 77 118";
  const bodies: Record<string, string> = {
    aline: `${upper} Q 70 150 63 246 Q 82 252 100.5 250 Z`,
    shirt: `${upper} Q 70 150 64 250 Q 84 255 100.5 253 Z`,
    knit: "M 100.5 57 L 91 57 Q 79 59 71 63 Q 72 80 74 96 Q 78 112 76 126 Q 70 160 69 248 Q 85 252 100.5 251 Z",
    slip: "M 100.5 77 Q 93 79 90 66 L 87.5 57 L 82.5 57 Q 80 76 76 96 Q 78 110 77 120 Q 71 150 65 240 Q 83 245 100.5 243 Z",
    maxi: `${upper} Q 66 170 55 316 Q 80 322 100.5 320 Z`,
    shift: "M 100.5 57 L 91 57 Q 79 59 71 63 Q 72 80 73 100 Q 70 150 66 238 Q 84 243 100.5 241 Z",
  };
  const hemY: Record<string, number> = { aline: 248, shirt: 251, knit: 249, slip: 241, maxi: 318, shift: 239 };
  let out = sleeveSvg(sleeve, c, kind === "knit");
  out += twin(cloth(bodies[kind] ?? bodies.aline ?? "", c));
  const hem = hemY[kind] ?? 248;
  if (kind === "aline") {
    out += twin(fillPath("M 91 56.5 L 100.5 76 L 100.5 56.5 Z", SKIN_DEEP) + line("M 91 57 L 100.5 76", dk, 1.3) + line("M 77 118 L 100.5 119", dk, 1.3, 0.8) + line("M 80 124 Q 72 190 68 240", dk, 0.9, 0.3));
    if (sleeve === "short") out += twin(line("M 53.8 98.1 L 72 101", dk, 0.9, 0.6));
  } else if (kind === "shirt") {
    out += twin(fillPath("M 92 56.5 L 100.5 56.5 L 100.5 74 Z", SKIN_DEEP) + fillPath("M 89.5 55 L 96.5 53.5 L 100.5 75 L 94 69 Z", lt, ` stroke="${dk}" stroke-width=".8" stroke-linejoin="round"`));
    out += line("M 100.5 75 L 100.5 252", dk, 0.9, 0.65);
    for (const y of [86, 100, 124, 146, 170, 194, 218, 240]) out += dot(100.5, y, 1.2, dk);
    out += twin(fillPath("M 76.6 113 L 100.5 114 L 100.5 122 L 77 121 Z", shade(paint.base, 0.28)) + line("M 53.8 98.1 L 72 101", dk, 0.9, 0.6));
    out += fillPath("M 96 113 L 105 113 L 105 122 L 96 122 Z", "none", ` stroke="${lt}" stroke-width="1.2"`);
  } else if (kind === "knit") {
    out += twin(fillPath(CREW_CUT, SKIN_DEEP) + line(CREW_LINE, dk, 3.2) + fillPath("M 69 243 Q 85 247 100.5 246 L 100.5 251 Q 85 252 69 248 Z", shade(paint.base, 0.1)) + ribs(71, 100, 243, 251, dk) + ribs(76, 98, 72, 236, dk, 4.4));
    out += twin(fillPath(CUFF_LOOSE, shade(paint.base, 0.1)) + ribs(47, 65, 153, 161, dk, 2.4));
  } else if (kind === "slip") {
    out += twin(line("M 87.5 57.6 Q 91 73 100.5 77", dk, 1.2, 0.7) + line("M 79 98 Q 76 170 68 236", lt, 3, 0.35) + line("M 66 241 Q 83 246 100.5 244", lt, 1, 0.5));
  } else if (kind === "maxi") {
    out += twin(fillPath("M 91 56.5 L 100.5 74 L 100.5 56.5 Z", SKIN_DEEP) + line("M 91 57 L 100.5 74", dk, 1.2) + line("M 77 118 L 100.5 119", dk, 1.3, 0.8) + line("M 84 130 Q 74 220 66 314", dk, 0.9, 0.3) + line("M 92 130 Q 86 220 82 318", dk, 0.9, 0.25));
    if (sleeve === "short") out += twin(line("M 53.8 98.1 L 72 101", dk, 0.9, 0.6));
  } else {
    out += twin(fillPath(CREW_CUT, SKIN_DEEP) + line(CREW_LINE, dk, 1.8) + line("M 66.5 233 Q 84 238 100.5 236", dk, 0.9, 0.5));
    if (sleeve === "short") out += twin(line("M 53.8 98.1 L 72 101", dk, 0.9, 0.6));
  }
  out += twin(line(`M ${kind === "maxi" ? 55.5 : 64} ${hem - 2.5} Q 82 ${hem + 3} 100.5 ${hem + 1}`, lt, 0.9, 0.45));
  return group(`dress:${kind}`, out);
}

// ---------- 外套（前襟敞开，里面的衣服露出来） ----------
function outerSvg(part: Part, paint: Paint) {
  const kind = outerKind(part);
  const c = paint.fill;
  const dk = shade(paint.base, 0.24);
  const lt = light(paint.base, 0.22);
  const trim = shade(paint.base, 0.12);
  const edge = ` stroke="${dk}" stroke-width=".8" stroke-linejoin="round"`;
  const shoulder = "M 91 56 Q 79 58 70 62 Q 72 80 73 96 Q 77 112 75 126";
  let out = "";
  if (kind === "leather") {
    out += sleeveSvg("long", c) + twin(fillPath(CUFF_FIT, trim, edge) + line("M 53 140 L 62 142", lt, 1, 0.8));
    out += twin(cloth("M 91 56 Q 79 58 70 62 Q 72 80 73 96 Q 77 110 75 124 L 73 146 Q 86 150 100.5 149 L 100.5 60 Z", c, edge));
    out += twin(fillPath("M 90.5 54.5 L 94.5 57 L 101.5 84 L 97 96 L 88.5 78 L 85 66 Z", lt, edge));
    out += twin(fillPath("M 72 141 Q 86 145 100.5 144 L 100.5 150 Q 86 151 72.6 147 Z", shade(paint.base, 0.18)) + line("M 78 112 L 90 114", dk, 1.1, 0.8) + line("M 71 76 L 62 80", lt, 1.2, 0.6));
    out += line("M 106 74 L 94 148", dk, 1.4, 0.9) + line("M 106 74 L 94 148", lt, 0.6, 0.9, "1.4 1.2");
  } else if (kind === "denim") {
    out += sleeveSvg("long", c) + twin(fillPath(CUFF_FIT, trim, edge) + dot(57, 157, 1.1, lt));
    out += twin(cloth("M 91 56 Q 79 58 70 62 Q 72 80 73 96 Q 77 110 75 124 L 73 140 Q 86 144 100.5 143 L 100.5 60 Z", c, edge));
    out += twin(fillPath("M 90.5 54 Q 95 52.5 100.5 54 L 100.5 62 Q 94 62 89.5 60 Z", lt, edge) + fillPath("M 72.5 133 Q 86 137 100.5 136 L 100.5 144 Q 86 145 73 141 Z", trim));
    out += twin(fillPath("M 77 92 L 88 93 L 88 103 L 77.4 102 Z", "none", ` stroke="${lt}" stroke-width=".8" stroke-dasharray="1.6 1.4"`) + line("M 72 76 Q 86 80 100.5 78", lt, 0.8, 0.8, "1.6 1.4") + line("M 72.8 100 L 74 132", lt, 0.8, 0.7, "1.6 1.4") + dot(87, 98, 1, lt));
    out += line("M 100.5 62 L 100.5 143", lt, 1.1, 0.9) + dot(98.6, 74, 1.3, lt) + dot(98.6, 92, 1.3, lt) + dot(98.6, 110, 1.3, lt) + dot(98.6, 128, 1.3, lt);
  } else if (kind === "gilet") {
    const quilt = /羽绒|棉/.test(part.type ?? "");
    out += twin(cloth("M 91 55 Q 80 57 72 63 Q 73 80 75 96 Q 77 112 75 126 L 73 158 Q 87 162 100.5 161 L 100.5 55 Z", c, edge));
    if (quilt) {
      let seams = "";
      for (const y of [76, 92, 108, 124, 140, 154]) seams += `M 74 ${y} Q 87 ${y + 3} 100.5 ${y + 2.5} `;
      out += twin(line(seams.trim(), dk, 1.1, 0.55));
    } else out += twin(line("M 80 74 L 80 150", dk, 0.9, 0.3) + fillPath("M 73 154 Q 87 158 100.5 157 L 100.5 161 Q 87 162.5 73.2 159 Z", trim));
    out += twin(fillPath("M 90 52 Q 95 50.5 100.5 51.5 L 100.5 62 Q 94 62 89 59 Z", shade(paint.base, 0.1), edge) + line("M 80.5 58 Q 76.5 76 75 96", dk, 1.6, 0.7));
    out += line("M 100.5 62 L 100.5 161", lt, 1.4, 0.9);
  } else if (kind === "blazer") {
    out += sleeveSvg("long", c) + twin(fillPath(CUFF_FIT, trim, edge));
    out += twin(cloth(`${shoulder} L 72.5 168 Q 86 172 100.5 170 L 100.5 112 L 98 108 Z`, c, edge));
    out += twin(fillPath("M 90.5 54.5 L 95 57 L 101.5 100 L 98.8 108 L 89 88 L 84 72 Z", lt, edge));
    out += dot(99.4, 122, 1.4, dk) + dot(99.4, 138, 1.4, dk);
    out += twin(line("M 76 152 L 88 153.2", dk, 1, 0.75) + fillPath("M 80 112 L 87 112 L 87 114 L 80 114.5 Z", dk));
  } else if (kind === "trench") {
    out += sleeveSvg("long", c) + twin(fillPath(CUFF_FIT, trim, edge) + line("M 50 156 L 64 158.5", lt, 1.3, 0.8));
    out += twin(cloth(`${shoulder} Q 70 190 62 262 Q 82 268 100.5 266 L 100.5 112 L 98 108 Z`, c, edge));
    out += twin(fillPath("M 90.5 54.5 L 95 57 L 101.5 100 L 98.8 108 L 89 88 L 84 72 Z", lt, edge));
    out += twin(fillPath("M 72 62 L 84 58 L 85 63 L 73 67 Z", shade(paint.base, 0.12), edge));
    out += twin(fillPath("M 74.8 117 L 100.5 118 L 100.5 127 L 74 126 Z", shade(paint.base, 0.2)) + dot(92, 132, 1.4, dk) + dot(92, 150, 1.4, dk) + dot(92, 168, 1.4, dk) + line("M 100 140 L 100 262", dk, 0.8, 0.45));
    out += fillPath("M 95.6 119 L 105.4 119 L 105.4 127 L 95.6 127 Z", "none", ` stroke="${lt}" stroke-width="1.3"`);
  } else if (kind === "coat") {
    out += sleeveSvg("long", c, true) + twin(fillPath(CUFF_LOOSE, trim, edge));
    out += twin(cloth(`${shoulder} Q 70 186 61 252 Q 82 258 100.5 256 L 100.5 108 L 98 104 Z`, c, edge));
    out += twin(fillPath("M 90 54 L 94.5 57 L 101.5 98 L 99 106 L 88 86 L 82 70 Z", lt, edge));
    out += line("M 100.5 108 L 100.5 256", dk, 0.9, 0.55) + dot(98.2, 124, 1.5, dk) + dot(98.2, 146, 1.5, dk) + dot(98.2, 168, 1.5, dk);
    out += twin(line("M 77 166 L 88 168", dk, 1.1, 0.7));
  } else if (kind === "puffer") {
    out += sleeveSvg("long", c, true);
    out += twin(cloth("M 91 55 Q 78 57 69 62 Q 71 80 72 96 Q 75 112 73 126 L 70.5 160 Q 86 164 100.5 163 L 100.5 55 Z", c, edge));
    let seams = "";
    for (const y of [74, 90, 106, 122, 138, 152]) seams += `M 71 ${y} Q 86 ${y + 3} 100.5 ${y + 2.5} `;
    out += twin(line(seams.trim(), dk, 1.1, 0.55) + line("M 68 84 Q 62 88 56 86 M 66 106 Q 60 110 54 108 M 63 128 Q 58 132 52 130 M 61 148 Q 56 152 50 150", dk, 1.1, 0.5));
    out += twin(fillPath("M 90 52 Q 95 50.5 100.5 51.5 L 100.5 62 Q 94 62 89 59 Z", shade(paint.base, 0.1), edge));
    out += line("M 100.5 62 L 100.5 163", lt, 1.4, 0.9);
  } else if (kind === "shell") {
    out += twin(fillPath("M 100.5 44 Q 88 43 82 52 Q 78 62 84 68 L 100.5 72 Z", shade(paint.base, 0.2)));
    out += sleeveSvg("long", c) + twin(fillPath(CUFF_FIT, trim, edge));
    out += twin(cloth("M 91 56 Q 79 58 70 62 Q 72 80 73 96 Q 77 112 75 126 L 72 158 Q 86 162 100.5 161 L 100.5 56 Z", c, edge));
    out += twin(fillPath("M 90.5 54 Q 95 53 100.5 54 L 100.5 63 Q 94 63 89.5 60 Z", shade(paint.base, 0.08), edge) + line("M 96 64 L 95.5 82", lt, 1.2) + line("M 78 100 L 90 104", dk, 1, 0.8) + line("M 72 150 L 98 152", dk, 1, 0.5));
    out += line("M 100.5 62 L 100.5 161", lt, 1.4, 0.9);
  } else if (kind === "cardigan") {
    out += sleeveSvg("long", c, true) + twin(fillPath(CUFF_LOOSE, trim, edge) + ribs(47, 65, 153, 161, dk, 2.4));
    out += twin(cloth("M 91 56 Q 79 58 70 62 Q 72 80 73 96 Q 77 112 75 126 L 73 160 Q 83 163 94.5 162 L 94.5 78 Z", c, edge));
    out += twin(fillPath("M 91.4 76 L 94.5 78 L 94.5 162 L 90.6 162 Z", trim, edge) + dot(92.5, 92, 1.1, dk) + dot(92.5, 108, 1.1, dk) + dot(92.5, 124, 1.1, dk) + dot(92.5, 140, 1.1, dk) + dot(92.5, 154, 1.1, dk));
    out += twin(ribs(76, 90, 72, 150, dk, 4.2) + fillPath("M 73 156 Q 83 159 94 158 L 94 163 Q 83 164 72.8 161 Z", trim));
  } else {
    out += sleeveSvg("long", c) + twin(fillPath(CUFF_FIT, trim, edge) + ribs(50, 64, 152, 160, dk, 2.2));
    out += twin(cloth("M 91 56 Q 79 58 70 62 Q 72 80 73 96 Q 77 110 75 124 L 73 140 Q 86 144 100.5 143 L 100.5 60 Z", c, edge));
    out += twin(fillPath("M 90.5 54 Q 95 52.5 100.5 54 L 100.5 62 Q 94 62 89.5 60 Z", lt, edge) + fillPath("M 72.5 133 Q 86 137 100.5 136 L 100.5 144 Q 86 145 73 141 Z", trim) + ribs(75, 100, 134, 143, dk, 2.6));
    out += twin(line("M 70.5 80 Q 86 84 100.5 82", dk, 0.9, 0.5) + line("M 78 104 L 90 106", dk, 1, 0.7));
    out += line("M 100.5 62 L 100.5 143", lt, 1.6, 0.9);
  }
  return group(`outer:${kind}`, out);
}

// ---------- 鞋 ----------
const bigFoot = (inner: string) => `<g transform="translate(86 310) scale(1.12) translate(-86 -310)">${inner}</g>`;
function shoeSvg(part: Part, paint: Paint) {
  const kind = shoeKind(part);
  const c = paint.fill;
  const dk = shade(paint.base, 0.3);
  const lt = light(paint.base, 0.35);
  const sole = "#f4f2ec";
  const edge = ` stroke="${dk}" stroke-width=".7" stroke-linejoin="round"`;
  let out = "";
  if (kind === "martin") {
    out += twin(cloth("M 78.5 296 L 94.5 296 L 94.5 320 Q 97.5 324 97.5 330 L 97.5 334 L 76 334 L 76 329 Q 76 324 78.5 320 Z", c, edge) + fillPath("M 75.5 326 L 98 326 L 98 335.5 L 75.5 335.5 Z", "#1c1a18") + line("M 75.5 327.6 L 98 327.6", "#d9b24a", 0.9, 0.95, "2 1.4") + line("M 79.5 301 L 93.5 301 M 79.5 306 L 93.5 306 M 79.5 311 L 93.5 311", lt, 1.1, 0.7) + dot(79, 301, 0.9, "#b8b8b8") + dot(79, 306, 0.9, "#b8b8b8") + dot(79, 311, 0.9, "#b8b8b8"));
  } else if (kind === "tallboot") {
    out += twin(cloth("M 74.5 226 L 98.8 226 L 94.8 320 Q 98 324 98 330 L 98 334 L 76 334 L 76 329 Q 76 324 78.5 320 Z", c, edge) + fillPath("M 74.5 226 L 98.8 226 L 98.5 233 L 74.8 233 Z", shade(paint.base, 0.12)) + line("M 90 242 L 90 316", lt, 1, 0.35) + fillPath("M 76 330 L 98 330 L 98 335 L 76 335 Z", dk));
  } else if (kind === "maryjane") {
    out += twin(cloth("M 78 328 Q 79 322 87 321 Q 95 322 96 328 Q 97 333 91 334 L 82 334 Q 77 333 78 328 Z", c, edge) + line("M 79.5 327.5 L 94.5 327.5", dk, 1.4) + dot(94, 327.5, 1.2, lt) + fillPath("M 83 333 L 90 333 L 89 338 L 84 338 Z", dk));
  } else if (kind === "chunky") {
    out += twin(cloth("M 80 310 L 94 310 Q 97 320 98 326 L 98 330 L 75.5 330 Q 74 320 80 310 Z", c, edge) + fillPath("M 74.5 328 L 99 328 L 99 335.5 Q 99 337.5 97 337.5 L 76.5 337.5 Q 74.5 337.5 74.5 335.5 Z", "#efede7", ` stroke="${dk}" stroke-width=".7"`) + fillPath("M 76.5 326 Q 78 318 84 317 L 93 317 Q 96 320 97 326 Z", lt) + line("M 82 313 L 92 313 M 81.5 315.5 L 92.5 315.5", "#ffffff", 1, 0.9) + line("M 77 332.5 L 98 332.5", dk, 0.6, 0.5));
  } else if (kind === "sneaker") {
    out += twin(cloth("M 80 312 L 94 312 Q 97 322 97.5 328 L 97.5 331 L 76 331 Q 75 322 80 312 Z", c, edge) + fillPath("M 75.5 329 L 98 329 L 98 333.5 Q 98 335.5 96 335.5 L 77.5 335.5 Q 75.5 335.5 75.5 333.5 Z", sole, ` stroke="${dk}" stroke-width=".6" opacity=".95"`) + fillPath("M 76.8 328 Q 77.5 321 83 320 L 93 320 Q 96 322 97 328 Z", lt) + line("M 83 315.5 L 91 315.5 M 82.5 318 L 92 318", "#ffffff", 1, 0.9));
  } else if (kind === "court") {
    out += twin(cloth("M 80 313 L 94 313 Q 97 322 97.5 328.5 L 97.5 331.5 L 76 331.5 Q 75 322 80 313 Z", c, edge) + fillPath("M 75.8 330 L 98 330 L 98 333 Q 98 334.5 96.5 334.5 L 77.3 334.5 Q 75.8 334.5 75.8 333 Z", sole, ` stroke="${dk}" stroke-width=".6"`) + line("M 77.5 326 Q 87 321 96.5 326", dk, 0.8, 0.6, "1.6 1.4") + line("M 83 316 L 91 316", "#ffffff", 1, 0.85));
  } else if (kind === "oxford") {
    out += twin(cloth("M 81 312 L 93 312 L 94.2 322 Q 94.5 330 88 334 Q 80 334 78.5 328 Q 78 320 81 312 Z", c, edge) + line("M 80.5 323 Q 87 318 93.5 323", dk, 0.9, 0.8) + line("M 82 326 Q 85 322 89 321", lt, 1.2, 0.7) + line("M 78.5 332.5 Q 86 336 94 332", INK, 1.4, 0.8));
  } else if (kind === "loafer") {
    out += twin(cloth("M 81 312 L 93 312 L 94.2 322 Q 94.5 330 88 334 Q 80 334 78.5 328 Q 78 320 81 312 Z", c, edge) + fillPath("M 80 321 Q 87 317 94 321 L 94.2 324 Q 87 320 79.6 324 Z", dk) + line("M 82 327 Q 86 323 90 323", lt, 1.2, 0.65) + line("M 78.5 332.5 Q 86 336 94 332", INK, 1.4, 0.8));
  } else if (kind === "flat") {
    out += twin(cloth("M 78 326 Q 79 321 87 320 Q 95 321 96 326 Q 97 332 91 333.5 L 82 333.5 Q 77 332 78 326 Z", c, edge) + line("M 80.5 326 Q 87 322 93.5 326", lt, 1, 0.6));
  } else if (kind === "pump") {
    out += twin(cloth("M 79 328 Q 80 322 87 321 Q 94 322 95 328 Q 96 333 90 334 L 83 334 Q 78 333 79 328 Z", c, edge) + fillPath("M 85 333 L 89 333 L 88 339 L 85.6 339 Z", dk) + line("M 82 327 Q 87 323 92 327", lt, 1, 0.6));
  } else if (kind === "boot") {
    out += twin(cloth("M 78.5 288 L 94.5 288 L 94.5 320 Q 97.5 324 97.5 330 L 97.5 334 L 76 334 L 76 329 Q 76 324 78.5 320 Z", c, edge) + fillPath("M 76 330 L 97.5 330 L 97.5 335 L 76 335 Z", dk) + fillPath("M 78.5 288 L 94.5 288 L 94.5 292 L 78.5 292 Z", shade(paint.base, 0.12)) + line("M 80 300 L 93 300 M 80 306 L 93 306 M 80 312 L 93 312", lt, 0.9, 0.55));
  } else {
    out += twin(`${cloth(FOOT, SKIN)}` + line("M 78.5 321 Q 87 315 95 321", c, 2.4) + line("M 79 327 Q 87 322 94 327", c, 2.4) + fillPath("M 77 332 L 96.5 332 L 96 335.5 L 78 335.5 Z", c) + line("M 87 313 L 87 323", c, 2));
  }
  return group(`shoes:${kind}`, bigFoot(out));
}

// ---------- 总装 ----------
const SHADE_DEFS = `<linearGradient id="sh" gradientUnits="userSpaceOnUse" x1="50" y1="0" x2="100" y2="0"><stop offset="0" stop-color="${INK}" stop-opacity=".2"/><stop offset=".6" stop-color="${INK}" stop-opacity=".04"/><stop offset="1" stop-color="${INK}" stop-opacity="0"/></linearGradient>`;

/** hide：这几个位置不画矢量衣服（它们改用衣物照片显示，由 Mannequin.vue 把照片叠在上面）。 */
export function figureSvg(look: Look, build?: Build, hide?: ReadonlySet<string>) {
  const dressPart = hasAny(look.dress) ? look.dress : undefined;
  const layers: string[] = [];
  const defs: string[] = [SHADE_DEFS];
  const add = (part: Part | undefined, key: string, draw: (part: Part, paint: Paint) => string) => {
    if (!part || !hasAny(part)) return;
    const paint = paintOf(part, key);
    if (paint.defs) defs.push(paint.defs);
    const html = draw(part, paint);
    layers.push(isLightPaint(paint.base) ? html.replace('<g data-g="', `<g stroke="${OUTLINE}" stroke-width="0.9" data-g="`) : html);
  };
  layers.push(bodySvg());
  const shown = (slot: string) => !hide?.has(slot);
  if (dressPart) { if (shown("dress")) add(dressPart, "dress", dressSvg); }
  else {
    if (shown("bottom")) add(look.bottom, "bottom", bottomSvg);
    if (shown("top")) add(look.top, "top", topSvg);
  }
  if (shown("outerwear")) add(look.outerwear, "outer", outerSvg);
  if (shown("shoes")) add(look.shoes, "shoes", shoeSvg);
  const inner = layers.join("");
  // 头不跟着胖瘦拉宽；整体按身高缩放，脚始终踩在地面上
  const content = build
    ? `<g transform="translate(100 345) scale(${build.heightScale.toFixed(3)}) translate(-100 -345)">${hairBack(build.gender)}<g transform="translate(100 0) scale(${build.widthScale.toFixed(3)} 1) translate(-100 0)">${inner}</g>${headSvg()}</g>`
    : inner + headSvg();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${STAGE_WIDTH}" height="${STAGE_HEIGHT}" viewBox="0 0 ${STAGE_WIDTH} ${STAGE_HEIGHT}"><defs>${defs.join("")}</defs>${content}</svg>`;
}

// ---------- base64（SVG 里只有 ASCII，不需要处理中文） ----------
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function toBase64(text: string) {
  let out = "";
  for (let i = 0; i < text.length; i += 3) {
    const a = text.charCodeAt(i) & 127;
    const hasB = i + 1 < text.length;
    const hasC = i + 2 < text.length;
    const b = hasB ? text.charCodeAt(i + 1) & 127 : 0;
    const c = hasC ? text.charCodeAt(i + 2) & 127 : 0;
    const n = a * 65536 + b * 256 + c;
    out += (B64[Math.floor(n / 262144) % 64] ?? "") + (B64[Math.floor(n / 4096) % 64] ?? "") + (hasB ? B64[Math.floor(n / 64) % 64] ?? "" : "=") + (hasC ? B64[n % 64] ?? "" : "=");
  }
  return out;
}
const cache = new Map<string, string>();
export function figureDataUri(look: Look, build?: Build, hide?: ReadonlySet<string>) {
  // 缓存键只看会影响画面的部分：照片地址不影响矢量图，所以不放进去
  const plain = Object.fromEntries(Object.entries(look).map(([slot, part]) => [slot, part ? [part.type ?? "", part.color ?? ""] : null]));
  const key = JSON.stringify([plain, build ?? null, hide ? [...hide].sort() : null]);
  const hit = cache.get(key);
  if (hit) return hit;
  const uri = `data:image/svg+xml;base64,${toBase64(figureSvg(look, build, hide))}`;
  if (cache.size > 40) cache.clear();
  cache.set(key, uri);
  return uri;
}
