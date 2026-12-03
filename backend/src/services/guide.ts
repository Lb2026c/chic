// 穿搭指南：不依赖衣橱也能给出「大体穿什么」——几层、哪几种颜色、什么款式、要避开什么。
// 有衣物（衣橱里的或临时说明的）就优先用上，缺的写成具体建议，并标明哪些是你有的、哪些只是建议。
// 全部是规则和穿搭常识，不是 AI，也不保证好看。纯函数，不依赖 env / db。
import { EXTRA_SCENES } from "./guide-extra.js";
import { compatible, colorFamily, familyOfName, type Family } from "./style.js";
import { temperatureBand, type TempBand } from "./weather.js";
import { normalizeColor } from "./wardrobe.js";

export type GuideCategory = "top" | "bottom" | "dress" | "outerwear" | "shoes";
export const guideCategories: readonly GuideCategory[] = ["top", "bottom", "dress", "outerwear", "shoes"];
const categoryLabel: Readonly<Record<GuideCategory, string>> = { top: "上装", bottom: "下装", dress: "连衣裙", outerwear: "外套", shoes: "鞋" };
const isGuideCategory = (value: string): value is GuideCategory => (guideCategories as readonly string[]).includes(value);

interface SlotSpec { c: GuideCategory; label: string; colors: string[]; types: string[]; match?: RegExp; required: boolean }
export type GuideGender = "female" | "male" | "any";
interface FormulaSpec { id: string; title: string; styles: string[]; slots: SlotSpec[]; note?: string; minTemp?: number; maxTemp?: number; gender?: "female" | "male" }
interface SceneSpec { silhouette: string; avoid: string[]; palettes: string[][]; formulas: FormulaSpec[] }

const s = (c: GuideCategory, label: string, colors: string[], types: string[] = [], match?: RegExp, required = false): SlotSpec => ({ c, label, colors, types, match, required });
const f = (id: string, title: string, styles: string[], slots: SlotSpec[], extra: { note?: string; minTemp?: number; maxTemp?: number; gender?: "female" | "male" } = {}): FormulaSpec => ({ id, title, styles, slots, ...extra });
// 带裙装的公式只给选了「女装」或「都可以」的人看；没有标注的公式男女都能用
const FEMALE_FORMULAS: ReadonlySet<string> = new Set(["fin-dress", "dc-dress", "wd-dress", "wd-skirt", "gd-skirt", "fd-dress", "fg-dress", "tr-dress"]);
const genderOf = (formula: FormulaSpec) => formula.gender ?? (FEMALE_FORMULAS.has(formula.id) ? "female" : undefined);

// ---------- 公式库：每个场合 3 条，带温度范围（季节变体） ----------
const BASE_SCENES: Readonly<Record<string, SceneSpec>> = {
  interview_finance: {
    silhouette: "整体利落：上身合身、裤子直筒、外套肩线不塌。",
    avoid: ["荧光色和夸张印花", "过短、过紧的版型"],
    palettes: [["白", "深灰", "黑"], ["浅蓝", "藏青", "深灰"], ["米白", "深棕", "藏青"]],
    formulas: [
      f("fin-classic", "衬衫 + 西裤 + 西装 + 皮鞋", ["通勤", "简约"], [
        s("top", "衬衫", ["白", "浅蓝", "浅灰"], ["衬衫"], /衬衫/),
        s("bottom", "西裤或及膝裙", ["黑", "深灰", "藏青"], ["西裤", "及膝裙"], /西裤|及膝裙|膝长裙|过膝裙/),
        s("outerwear", "西装外套", ["黑", "深灰", "藏青"], ["西装"], /西装|西服/, true),
        s("shoes", "皮鞋", ["黑", "深棕"], ["牛津鞋", "德比鞋", "乐福鞋"], /皮鞋|牛津|德比|乐福/),
      ], { note: "金融类面试通常要求正装，出发前再核对对方的要求。" }),
      f("fin-dress", "及膝连衣裙 + 西装 + 皮鞋", ["优雅", "通勤"], [
        s("dress", "及膝连衣裙", ["黑", "深灰", "藏青"], ["及膝连衣裙", "衬衫裙"]),
        s("outerwear", "西装外套", ["黑", "深灰", "藏青"], ["西装"], /西装|西服/, true),
        s("shoes", "浅口皮鞋", ["黑", "深棕"], ["浅口鞋", "低跟皮鞋"], /皮鞋|浅口|乐福/),
      ]),
      f("fin-knit", "针织衫 + 西裤 + 西装 + 皮鞋", ["简约", "通勤"], [
        s("top", "薄针织衫", ["浅灰", "米", "藏青"], ["薄针织衫", "高领针织"]),
        s("bottom", "西裤", ["黑", "深灰", "藏青"], ["西裤"], /西裤/),
        s("outerwear", "西装外套", ["黑", "深灰", "藏青"], ["西装"], /西装|西服/, true),
        s("shoes", "皮鞋", ["黑", "深棕"], ["牛津鞋", "乐福鞋"], /皮鞋|牛津|德比|乐福/),
      ], { maxTemp: 18 }),
    ],
  },
  interview_tech: {
    silhouette: "干净自然就好：合身不紧绷，不需要全套正装。",
    avoid: ["起皱的 T 恤", "大面积 logo"],
    palettes: [["白", "深灰", "藏青"], ["浅蓝", "卡其", "白"], ["灰", "黑", "米"]],
    formulas: [
      f("tech-shirt", "衬衫或 POLO + 深色休闲裤 + 干净的鞋", ["简约", "通勤"], [
        s("top", "衬衫或 POLO", ["白", "浅蓝", "灰"], ["衬衫", "POLO 衫"]),
        s("bottom", "深色休闲裤", ["黑", "深灰", "藏青", "卡其"], ["休闲裤", "直筒裤"]),
        s("shoes", "干净的鞋", ["白", "黑", "棕"], ["小白鞋", "乐福鞋"]),
      ]),
      f("tech-knit", "针织衫 + 深色牛仔裤 + 小白鞋", ["简约", "休闲"], [
        s("top", "针织衫", ["灰", "藏青", "米"], ["针织衫", "圆领毛衣"]),
        s("bottom", "深色牛仔裤（无破洞）", ["深蓝", "黑"], ["直筒牛仔裤"]),
        s("shoes", "小白鞋", ["白"], ["小白鞋"]),
      ], { maxTemp: 22 }),
      f("tech-tee", "纯色 T 恤 + 休闲外套 + 休闲裤", ["休闲", "简约"], [
        s("top", "纯色 T 恤", ["白", "灰", "黑"], ["纯色 T 恤"]),
        s("bottom", "休闲裤", ["卡其", "深灰", "黑"], ["休闲裤"]),
        s("shoes", "干净的鞋", ["白", "黑"], ["小白鞋", "帆布鞋"]),
      ], { minTemp: 16 }),
    ],
  },
  daily_commute: {
    silhouette: "上身可以松一点，下身直筒或微阔；一身最多一处亮点。",
    avoid: ["磨脚的新鞋", "过于暴露"],
    palettes: [["白", "灰", "藏青"], ["米", "卡其", "棕"], ["黑", "灰", "白"]],
    formulas: [
      f("dc-shirt", "衬衫 + 直筒裤 + 乐福鞋", ["通勤", "简约"], [
        s("top", "衬衫", ["白", "浅蓝", "浅灰"], ["衬衫"]),
        s("bottom", "直筒裤", ["黑", "深灰", "卡其", "藏青"], ["直筒裤", "西裤"]),
        s("shoes", "乐福鞋", ["黑", "棕"], ["乐福鞋", "平底鞋"]),
      ]),
      f("dc-knit", "针织衫 + 卡其裤 + 小白鞋", ["简约", "休闲"], [
        s("top", "针织衫", ["米", "灰", "藏青"], ["针织衫"]),
        s("bottom", "卡其裤或休闲裤", ["卡其", "米", "深灰"], ["卡其裤", "休闲裤"]),
        s("shoes", "小白鞋", ["白"], ["小白鞋"]),
      ], { maxTemp: 22 }),
      f("dc-dress", "连衣裙 + 平底鞋", ["优雅", "通勤"], [
        s("dress", "连衣裙", ["黑", "藏青", "米", "灰"], ["纯色连衣裙", "衬衫裙"]),
        s("shoes", "平底鞋", ["黑", "米", "棕"], ["平底鞋", "乐福鞋"]),
      ]),
      f("dc-tee", "T 恤 + 牛仔裤 + 帆布鞋", ["休闲"], [
        s("top", "T 恤", ["白", "灰", "黑"], ["T 恤"]),
        s("bottom", "牛仔裤", ["蓝", "深蓝", "黑"], ["直筒牛仔裤"]),
        s("shoes", "帆布鞋", ["白", "黑"], ["帆布鞋", "小白鞋"]),
      ], { minTemp: 18 }),
      f("dc-skirt", "针织衫 + 半裙 + 平底鞋", ["优雅", "通勤"], [
        s("top", "针织衫", ["米", "灰", "藏青"], ["针织衫"]),
        s("bottom", "半裙", ["黑", "藏青", "卡其"], ["半裙", "中长半裙"], /半裙|裙/),
        s("shoes", "平底鞋", ["黑", "米", "棕"], ["平底鞋", "乐福鞋"]),
      ], { gender: "female", maxTemp: 24 }),
      f("dc-polo", "POLO 衫 + 休闲裤 + 乐福鞋", ["通勤", "休闲"], [
        s("top", "POLO 衫", ["白", "藏青", "灰"], ["POLO 衫"]),
        s("bottom", "休闲裤", ["卡其", "深灰", "黑"], ["休闲裤", "西裤"]),
        s("shoes", "乐福鞋", ["黑", "棕"], ["乐福鞋", "皮鞋"]),
      ], { gender: "male", minTemp: 18 }),
    ],
  },
  wedding_guest: {
    silhouette: "得体又不抢风头：有一处精致的细节就够，鞋选能站一整天的。",
    avoid: ["全白（容易抢新娘风头）", "大红（容易喧宾夺主）"],
    palettes: [["藕粉", "米", "香槟"], ["雾蓝", "浅灰", "银"], ["墨绿", "驼", "米"]],
    formulas: [
      f("wd-dress", "连衣裙 + 低跟鞋", ["优雅"], [
        s("dress", "连衣裙", ["藕粉", "雾蓝", "浅绿", "香槟"], ["及膝连衣裙", "中长裙"]),
        s("shoes", "低跟或平底浅口鞋", ["米", "银", "裸"], ["低跟鞋", "浅口鞋"]),
      ], { note: "再备一条薄披肩，婚礼现场常有空调。" }),
      f("wd-suit", "衬衫 + 西裤 + 西装 + 皮鞋", ["通勤", "优雅"], [
        s("top", "衬衫", ["白", "浅蓝", "浅灰"], ["衬衫"]),
        s("bottom", "西裤", ["深灰", "藏青", "黑"], ["西裤"]),
        s("outerwear", "西装外套", ["深灰", "藏青", "米"], ["西装"]),
        s("shoes", "皮鞋", ["黑", "深棕"], ["皮鞋"]),
      ]),
      f("wd-skirt", "针织上衣 + 半裙 + 浅口鞋", ["优雅", "简约"], [
        s("top", "质感上衣", ["杏", "浅粉", "米"], ["针织上衣", "缎面衬衫"]),
        s("bottom", "半裙", ["驼", "藏青", "墨绿"], ["中长半裙"]),
        s("shoes", "浅口鞋", ["米", "裸", "银"], ["浅口鞋"]),
      ]),
    ],
  },
  graduation_defense: {
    silhouette: "端正自然：上身合身，裤子或裙子到膝盖附近，鞋要稳。",
    avoid: ["过度休闲", "拖鞋和短裤"],
    palettes: [["白", "深灰", "黑"], ["浅蓝", "藏青", "白"], ["米", "卡其", "深棕"]],
    formulas: [
      f("gd-shirt", "衬衫 + 西裤 + 深色皮鞋", ["通勤", "简约"], [
        s("top", "衬衫", ["白", "浅蓝"], ["衬衫"]),
        s("bottom", "西裤", ["黑", "深灰", "藏青"], ["西裤"]),
        s("shoes", "深色皮鞋", ["黑", "深棕"], ["皮鞋", "乐福鞋"]),
      ], { note: "想更正式可以加一件西装外套。" }),
      f("gd-skirt", "衬衫 + 及膝裙 + 浅口鞋", ["优雅", "通勤"], [
        s("top", "衬衫", ["白", "浅蓝"], ["衬衫"]),
        s("bottom", "及膝裙", ["黑", "深灰", "藏青"], ["及膝裙"]),
        s("shoes", "浅口鞋", ["黑", "米"], ["浅口鞋", "乐福鞋"]),
      ]),
      f("gd-knit", "针织衫 + 西裤 + 皮鞋", ["简约"], [
        s("top", "针织衫", ["浅灰", "藏青", "米"], ["薄针织衫"]),
        s("bottom", "西裤", ["黑", "深灰", "藏青"], ["西裤"]),
        s("shoes", "皮鞋", ["黑", "深棕"], ["皮鞋", "乐福鞋"]),
      ], { maxTemp: 20 }),
    ],
  },
  first_date: {
    silhouette: "干净、放松、舒服，让人觉得你是为见面认真收拾过，但没有用力过猛。",
    avoid: ["过于隆重", "太新、磨脚的鞋（可能要走很久）"],
    palettes: [["白", "米", "藕粉"], ["浅蓝", "白", "卡其"], ["灰", "藏青", "白"]],
    formulas: [
      f("fd-knit", "针织衫 + 直筒裤 + 小白鞋", ["简约", "休闲"], [
        s("top", "针织衫", ["米", "浅蓝", "灰"], ["针织衫"]),
        s("bottom", "直筒裤", ["卡其", "深灰", "米"], ["直筒裤"]),
        s("shoes", "小白鞋", ["白"], ["小白鞋"]),
      ], { maxTemp: 24 }),
      f("fd-shirt", "衬衫 + 牛仔裤 + 乐福鞋", ["简约", "通勤"], [
        s("top", "衬衫", ["白", "浅蓝"], ["衬衫"]),
        s("bottom", "牛仔裤", ["蓝", "深蓝"], ["直筒牛仔裤"]),
        s("shoes", "乐福鞋", ["棕", "黑"], ["乐福鞋"]),
      ]),
      f("fd-dress", "连衣裙 + 平底鞋", ["优雅"], [
        s("dress", "连衣裙", ["米", "浅蓝", "藕粉"], ["柔和色连衣裙"]),
        s("shoes", "平底鞋或小白鞋", ["白", "米", "棕"], ["平底鞋", "小白鞋"]),
      ]),
    ],
  },
  friends_gathering: {
    silhouette: "轻松随性，上松下紧或上紧下松，别太像上班。",
    avoid: ["过度正式"],
    palettes: [["灰", "白", "蓝"], ["黑", "米", "卡其"], ["绿", "白", "米"]],
    formulas: [
      f("fg-hoodie", "卫衣或 T 恤 + 牛仔裤 + 运动鞋", ["休闲", "运动"], [
        s("top", "卫衣或 T 恤", ["灰", "白", "黑"], ["卫衣", "T 恤"]),
        s("bottom", "牛仔裤", ["蓝", "黑"], ["牛仔裤"]),
        s("shoes", "运动鞋", ["白", "黑"], ["运动鞋"]),
      ]),
      f("fg-shirt", "衬衫外穿 + 休闲裤 + 帆布鞋", ["休闲", "简约"], [
        s("top", "衬衫", ["白", "浅蓝", "米"], ["衬衫"]),
        s("bottom", "休闲裤", ["卡其", "黑", "灰"], ["休闲裤"]),
        s("shoes", "帆布鞋", ["白", "黑"], ["帆布鞋"]),
      ]),
      f("fg-dress", "连衣裙 + 运动鞋", ["休闲", "优雅"], [
        s("dress", "连衣裙", ["白", "米", "浅蓝"], ["棉质连衣裙"]),
        s("shoes", "运动鞋或帆布鞋", ["白"], ["运动鞋", "帆布鞋"]),
      ], { minTemp: 18 }),
    ],
  },
  class_library: {
    silhouette: "舒服第一：宽松的上衣和裤子，图书馆空调冷，带一件好穿脱的外套。",
    avoid: ["拖鞋（部分校园不让穿）"],
    palettes: [["灰", "白", "蓝"], ["米", "卡其", "黑"], ["藏青", "白", "灰"]],
    formulas: [
      f("cl-tee", "T 恤 + 宽松长裤 + 运动鞋", ["休闲", "运动"], [
        s("top", "T 恤", ["白", "灰", "黑"], ["T 恤"]),
        s("bottom", "宽松长裤", ["灰", "黑", "卡其"], ["休闲裤", "运动裤"]),
        s("shoes", "运动鞋", ["白", "黑"], ["运动鞋"]),
      ], { note: "室内偏凉，包里放一件薄外套。" }),
      f("cl-hoodie", "卫衣 + 牛仔裤 + 帆布鞋", ["休闲"], [
        s("top", "卫衣", ["灰", "藏青", "白"], ["卫衣"]),
        s("bottom", "牛仔裤", ["蓝", "黑"], ["牛仔裤"]),
        s("shoes", "帆布鞋", ["白", "黑"], ["帆布鞋"]),
      ], { maxTemp: 20 }),
      f("cl-shirt", "衬衫 + 休闲裤 + 小白鞋", ["简约", "休闲"], [
        s("top", "衬衫", ["白", "浅蓝"], ["衬衫"]),
        s("bottom", "休闲裤", ["卡其", "灰", "黑"], ["休闲裤"]),
        s("shoes", "小白鞋", ["白"], ["小白鞋"]),
      ]),
    ],
  },
  travel_citywalk: {
    silhouette: "好走、好活动、好叠穿：上衣透气，裤子有弹性，鞋已经穿过几次。",
    avoid: ["高跟鞋", "太多配饰"],
    palettes: [["卡其", "白", "蓝"], ["灰", "黑", "米"], ["绿", "米", "白"]],
    formulas: [
      f("tr-tee", "速干 T 恤 + 休闲裤 + 好走的运动鞋", ["运动", "休闲"], [
        s("top", "速干或棉质 T 恤", ["白", "灰", "蓝"], ["速干 T 恤", "T 恤"]),
        s("bottom", "弹力休闲裤", ["卡其", "黑", "灰"], ["休闲裤", "运动裤"]),
        s("shoes", "好走的运动鞋", ["白", "黑", "灰"], ["运动鞋", "跑鞋"]),
      ], { note: "新鞋别第一次就穿去走一天。" }),
      f("tr-shirt", "衬衫 + 牛仔裤 + 舒适运动鞋", ["休闲", "简约"], [
        s("top", "衬衫", ["白", "浅蓝", "米"], ["衬衫", "防晒衬衫"]),
        s("bottom", "牛仔裤", ["蓝", "黑"], ["牛仔裤"]),
        s("shoes", "舒适运动鞋", ["白", "灰"], ["运动鞋"]),
      ]),
      f("tr-dress", "连衣裙 + 运动鞋", ["休闲", "优雅"], [
        s("dress", "连衣裙", ["米", "浅蓝", "白"], ["棉质连衣裙"]),
        s("shoes", "好走的鞋", ["白", "米"], ["运动鞋", "平底鞋"]),
      ], { minTemp: 20 }),
    ],
  },
  spring_festival: {
    silhouette: "喜庆但不用堆砌：一件红色、暖色或亮一点的单品就够，其他保持温和。",
    avoid: ["破洞元素"],
    palettes: [["酒红", "米", "驼"], ["红", "深灰", "白"], ["墨绿", "驼", "黑"]],
    formulas: [
      f("sf-knit", "红色针织衫 + 半裙或直筒裤 + 短靴", ["优雅", "简约"], [
        s("top", "红色或暖色针织衫", ["酒红", "红", "驼"], ["针织衫", "毛衣"]),
        s("bottom", "半裙或直筒裤", ["黑", "深灰", "米"], ["中长半裙", "直筒裤"]),
        s("shoes", "短靴", ["黑", "棕"], ["短靴"]),
      ], { maxTemp: 15 }),
      f("sf-dress", "暖色连衣裙 + 大衣", ["优雅"], [
        s("dress", "暖色连衣裙", ["酒红", "墨绿", "驼"], ["针织连衣裙", "丝绒连衣裙"]),
        s("shoes", "靴子或浅口鞋", ["黑", "棕"], ["靴子", "浅口鞋"]),
      ], { gender: "female" }),
      f("sf-denim", "毛衣 + 牛仔裤 + 小白鞋", ["休闲", "简约"], [
        s("top", "亮色毛衣", ["红", "酒红", "米"], ["毛衣", "针织衫"]),
        s("bottom", "牛仔裤（无破洞）", ["蓝", "深蓝"], ["直筒牛仔裤"]),
        s("shoes", "小白鞋", ["白"], ["小白鞋"]),
      ]),
    ],
  },
  business_meeting: {
    silhouette: "利落、合身，颜色收敛：深色外套配浅色衬衫，一身不超过三种颜色。",
    avoid: ["牛仔裤和运动鞋", "大面积图案和亮色"],
    palettes: [["白", "藏青", "深灰"], ["浅蓝", "深灰", "黑"], ["米白", "深棕", "藏青"]],
    formulas: [
      f("bm-suit", "衬衫 + 西裤 + 西装 + 皮鞋", ["通勤", "简约"], [
        s("top", "衬衫", ["白", "浅蓝", "浅灰"], ["衬衫"], /衬衫/),
        s("bottom", "西裤", ["黑", "深灰", "藏青"], ["西裤"], /西裤/),
        s("outerwear", "西装外套", ["黑", "深灰", "藏青"], ["西装"], /西装|西服/, true),
        s("shoes", "皮鞋", ["黑", "深棕"], ["牛津鞋", "德比鞋", "乐福鞋"], /皮鞋|牛津|德比|乐福/),
      ]),
      f("bm-skirt", "衬衫 + 及膝裙 + 西装 + 浅口鞋", ["优雅", "通勤"], [
        s("top", "衬衫", ["白", "浅蓝", "浅灰"], ["衬衫"], /衬衫/),
        s("bottom", "及膝裙", ["黑", "深灰", "藏青"], ["及膝裙"], /及膝裙|膝长裙|半裙/),
        s("outerwear", "西装外套", ["黑", "深灰", "藏青"], ["西装"], /西装|西服/, true),
        s("shoes", "浅口鞋", ["黑", "深棕", "裸"], ["浅口鞋", "低跟皮鞋"], /浅口|低跟|皮鞋|乐福/),
      ], { gender: "female" }),
      f("bm-knit", "针织衫 + 西裤 + 西装 + 皮鞋", ["简约", "通勤"], [
        s("top", "薄针织衫", ["浅灰", "藏青", "米"], ["薄针织衫"]),
        s("bottom", "西裤", ["黑", "深灰", "藏青"], ["西裤"], /西裤/),
        s("outerwear", "西装外套", ["黑", "深灰", "藏青"], ["西装"], /西装|西服/, true),
        s("shoes", "皮鞋", ["黑", "深棕"], ["牛津鞋", "乐福鞋"], /皮鞋|牛津|德比|乐福/),
      ], { maxTemp: 20 }),
      f("bm-polo", "POLO 衫 + 休闲西裤 + 乐福鞋", ["通勤", "休闲"], [
        s("top", "POLO 衫", ["白", "藏青", "浅灰"], ["POLO 衫"]),
        s("bottom", "休闲西裤", ["深灰", "藏青", "卡其"], ["休闲西裤", "西裤"]),
        s("shoes", "乐福鞋", ["黑", "深棕"], ["乐福鞋", "皮鞋"]),
      ], { minTemp: 22, note: "偏商务休闲，对方要求正装时还是穿西装。" }),
    ],
  },
  weekend_casual: {
    silhouette: "放松但不邋遢：版型合身的基础款，颜色干净。",
    avoid: ["起球、变形的旧衣服", "全身都是印花"],
    palettes: [["白", "灰", "蓝"], ["米", "卡其", "棕"], ["黑", "灰", "白"]],
    formulas: [
      f("wc-tee", "T 恤 + 牛仔裤 + 运动鞋", ["休闲"], [
        s("top", "T 恤", ["白", "灰", "黑"], ["T 恤"]),
        s("bottom", "牛仔裤", ["蓝", "深蓝", "黑"], ["直筒牛仔裤"]),
        s("shoes", "运动鞋", ["白", "黑"], ["运动鞋", "小白鞋"]),
      ], { minTemp: 18 }),
      f("wc-hoodie", "卫衣 + 休闲裤 + 运动鞋", ["休闲", "运动"], [
        s("top", "卫衣", ["灰", "藏青", "白"], ["卫衣"]),
        s("bottom", "休闲裤", ["黑", "灰", "卡其"], ["休闲裤", "运动裤"]),
        s("shoes", "运动鞋", ["白", "黑"], ["运动鞋"]),
      ], { maxTemp: 20 }),
      f("wc-shirt", "衬衫外穿 + 卡其裤 + 帆布鞋", ["休闲", "简约"], [
        s("top", "衬衫", ["白", "浅蓝", "米"], ["衬衫"]),
        s("bottom", "卡其裤", ["卡其", "米", "灰"], ["卡其裤", "休闲裤"]),
        s("shoes", "帆布鞋", ["白", "黑"], ["帆布鞋", "小白鞋"]),
      ]),
      f("wc-skirt", "T 恤 + 半裙 + 运动鞋", ["休闲", "优雅"], [
        s("top", "T 恤", ["白", "灰", "米"], ["T 恤"]),
        s("bottom", "半裙", ["黑", "卡其", "藏青"], ["半裙"], /半裙|裙/),
        s("shoes", "运动鞋", ["白"], ["运动鞋", "小白鞋"]),
      ], { minTemp: 20, gender: "female" }),
    ],
  },
  sports_fitness: {
    silhouette: "弹性好、吸汗、不拖沓：上下都别太宽，鞋要有支撑。",
    avoid: ["牛仔布（不弹、吸汗差）", "厚棉卫衣（出汗后又湿又沉）"],
    palettes: [["黑", "灰", "白"], ["藏青", "灰", "橙"], ["深灰", "浅蓝", "白"]],
    formulas: [
      f("sp-basic", "速干 T 恤 + 运动长裤 + 跑鞋", ["运动"], [
        s("top", "速干 T 恤", ["黑", "灰", "白"], ["速干 T 恤", "T 恤"]),
        s("bottom", "运动长裤", ["黑", "深灰", "藏青"], ["运动裤", "紧身裤"]),
        s("shoes", "跑鞋", ["黑", "白", "灰"], ["跑鞋", "运动鞋"]),
      ], { maxTemp: 24 }),
      f("sp-short", "速干 T 恤 + 运动短裤 + 跑鞋", ["运动"], [
        s("top", "速干 T 恤", ["黑", "灰", "白"], ["速干 T 恤", "T 恤"]),
        s("bottom", "运动短裤", ["黑", "深灰", "藏青"], ["运动短裤", "短裤"], /短裤/),
        s("shoes", "跑鞋", ["黑", "白", "灰"], ["跑鞋", "运动鞋"]),
      ], { minTemp: 22 }),
      f("sp-yoga", "运动上衣 + 瑜伽裤 + 训练鞋", ["运动"], [
        s("top", "运动上衣", ["黑", "灰", "白"], ["运动背心", "运动上衣"]),
        s("bottom", "瑜伽裤", ["黑", "深灰", "藏青"], ["瑜伽裤", "紧身裤"]),
        s("shoes", "训练鞋", ["白", "黑"], ["训练鞋", "运动鞋"]),
      ], { gender: "female" }),
    ],
  },
  family_dinner: {
    silhouette: "得体亲切：有一点质感就好，不用太正式；要坐很久，别选太紧的。",
    avoid: ["过度暴露", "太新太紧、坐久了不舒服的衣服"],
    palettes: [["米", "驼", "藏青"], ["浅蓝", "白", "灰"], ["酒红", "米", "深灰"]],
    formulas: [
      f("fm-knit", "针织衫 + 直筒裤 + 乐福鞋", ["简约", "优雅"], [
        s("top", "针织衫", ["米", "浅蓝", "灰"], ["针织衫"]),
        s("bottom", "直筒裤", ["卡其", "深灰", "藏青"], ["直筒裤", "休闲裤"]),
        s("shoes", "乐福鞋", ["棕", "黑"], ["乐福鞋", "平底鞋"]),
      ], { maxTemp: 24 }),
      f("fm-shirt", "衬衫 + 休闲裤 + 皮鞋", ["简约", "通勤"], [
        s("top", "衬衫", ["白", "浅蓝"], ["衬衫"]),
        s("bottom", "休闲裤", ["卡其", "深灰", "黑"], ["休闲裤", "西裤"]),
        s("shoes", "皮鞋或乐福鞋", ["棕", "黑"], ["乐福鞋", "皮鞋"]),
      ]),
      f("fm-dress", "连衣裙 + 平底鞋", ["优雅"], [
        s("dress", "连衣裙", ["米", "藏青", "酒红", "浅蓝"], ["及膝连衣裙", "衬衫裙"]),
        s("shoes", "平底鞋", ["米", "棕", "黑"], ["平底鞋", "乐福鞋"]),
      ], { gender: "female" }),
    ],
  },
  hiking_outdoor: {
    silhouette: "分层、防风、好活动：里层吸汗，中层保暖，外层防风防雨。",
    avoid: ["牛仔裤（湿了很重、不干）", "没穿过的新鞋（容易磨脚）", "纯棉内搭（出汗后发冷）"],
    palettes: [["橄榄绿", "黑", "灰"], ["藏青", "橙", "灰"], ["卡其", "棕", "米"]],
    formulas: [
      f("hk-layer", "速干长袖 + 速干裤 + 冲锋衣 + 登山鞋", ["运动"], [
        s("top", "速干长袖", ["灰", "黑", "藏青"], ["速干长袖", "速干 T 恤"]),
        s("bottom", "速干裤", ["黑", "深灰", "卡其"], ["速干裤", "运动裤"]),
        s("outerwear", "冲锋衣", ["黑", "藏青", "橄榄绿"], ["冲锋衣", "防风外套"], undefined, true),
        s("shoes", "登山鞋或防滑运动鞋", ["黑", "灰", "棕"], ["登山鞋", "防滑运动鞋"]),
      ], { minTemp: 8, maxTemp: 22 }),
      f("hk-light", "速干 T 恤 + 速干裤 + 防滑运动鞋", ["运动"], [
        s("top", "速干 T 恤", ["灰", "白", "蓝"], ["速干 T 恤", "T 恤"]),
        s("bottom", "速干裤", ["黑", "卡其", "深灰"], ["速干裤", "运动裤"]),
        s("shoes", "防滑运动鞋", ["黑", "灰"], ["防滑运动鞋", "运动鞋"]),
      ], { minTemp: 20, note: "山上风大，带一件薄的防风外套。" }),
      f("hk-cold", "抓绒 + 保暖长裤 + 冲锋衣 + 登山鞋", ["运动"], [
        s("top", "抓绒或厚针织", ["灰", "藏青", "橄榄绿"], ["抓绒", "厚针织衫"]),
        s("bottom", "保暖长裤", ["黑", "深灰"], ["保暖裤", "运动裤"]),
        s("outerwear", "冲锋衣", ["黑", "藏青"], ["冲锋衣", "羽绒服"], undefined, true),
        s("shoes", "登山鞋", ["黑", "棕"], ["登山鞋"]),
      ], { maxTemp: 8 }),
    ],
  },
  party_evening: {
    silhouette: "有一处亮点：质感面料、剪裁或配饰，其余保持简洁。",
    avoid: ["拖鞋和运动鞋", "全身都是亮片"],
    palettes: [["黑", "酒红", "金"], ["藏青", "银", "白"], ["墨绿", "黑", "米"]],
    formulas: [
      f("pe-dress", "连衣裙 + 浅口鞋", ["优雅"], [
        s("dress", "连衣裙", ["黑", "酒红", "藏青", "墨绿"], ["缎面连衣裙", "丝绒连衣裙", "小黑裙"]),
        s("shoes", "浅口鞋或高跟鞋", ["黑", "银", "裸"], ["浅口鞋", "高跟鞋"]),
      ], { gender: "female" }),
      f("pe-suit", "衬衫 + 西裤 + 西装 + 皮鞋", ["优雅", "通勤"], [
        s("top", "衬衫", ["白", "浅蓝", "黑"], ["衬衫"], /衬衫/),
        s("bottom", "西裤", ["黑", "深灰", "藏青"], ["西裤"], /西裤/),
        s("outerwear", "西装外套", ["黑", "深灰", "藏青"], ["西装"], /西装|西服/, true),
        s("shoes", "皮鞋", ["黑", "深棕"], ["皮鞋", "乐福鞋"], /皮鞋|乐福/),
      ]),
      f("pe-skirt", "质感上衣 + 半裙 + 短靴", ["优雅", "复古"], [
        s("top", "质感上衣", ["黑", "酒红", "米"], ["缎面衬衫", "针织上衣"]),
        s("bottom", "半裙", ["黑", "墨绿", "酒红"], ["中长半裙", "半裙"], /半裙|裙/),
        s("shoes", "短靴或浅口鞋", ["黑", "棕"], ["短靴", "浅口鞋"]),
      ], { gender: "female" }),
    ],
  },
};
const SCENES: Readonly<Record<string, SceneSpec>> = { ...BASE_SCENES, ...EXTRA_SCENES };

// ---------- 通用函数 ----------
export function sameColor(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeColor(a), y = normalizeColor(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}

export interface GuideItem {
  id: number; category: string; subCategory: string | null; colorName: string | null; colorHex: string | null;
  styleTags: string[] | null; thumbUrl: string | null; imageUrl: string | null;
}
export interface GuidePiece { category: GuideCategory; subCategory?: string; colorName?: string }
export interface GuidePrefs { styles: string[]; avoidColors: string[]; gender?: GuideGender }
export interface GuideSlot {
  category: GuideCategory; label: string; status: "owned" | "temp" | "suggest"; anchor: boolean;
  item: { id: number | null; name: string; colorName: string | null; thumbUrl: string | null; imageUrl: string | null } | null;
  colors: string[]; types: string[];
}
export interface GuideFormula { id: string; title: string; note: string | null; slots: GuideSlot[]; filled: number; total: number; complete: boolean; usesAnchor: boolean }
export interface GuideResult {
  scene: { code: string; name: string }; temperature: number | null; band: TempBand | null; fabric: string | null;
  mode: "guide" | "mixed" | "wardrobe"; pool: { wardrobe: number; temporary: number };
  silhouette: string; palettes: string[][]; avoid: string[]; formulas: GuideFormula[];
}

interface Cand {
  key: string; id: number | null; temp: boolean; anchor: boolean; category: GuideCategory; name: string;
  colorName: string | null; family: Family; tags: string; thumbUrl: string | null; imageUrl: string | null;
}

function outerSlot(temperature: number): SlotSpec {
  if (temperature >= 15) return s("outerwear", "外套", ["米", "黑", "藏青", "卡其"], ["风衣", "薄外套"]);
  if (temperature >= 8) return s("outerwear", "外套", ["黑", "驼", "灰", "藏青"], ["大衣", "夹克"]);
  return s("outerwear", "外套", ["黑", "驼", "深灰"], ["羽绒服", "厚大衣"]);
}
function slotsFor(spec: FormulaSpec, temperature: number | undefined): SlotSpec[] {
  if (temperature === undefined) return spec.slots;
  // 按气温重新决定外套：热了去掉可选的外套，冷了补上合适厚度的外套；规则要求必穿的（如面试西装）一直保留
  const base = spec.slots.filter((slot) => slot.c !== "outerwear" || slot.required);
  if (temperature < 20 && !base.some((slot) => slot.c === "outerwear")) base.push(outerSlot(temperature));
  return base;
}
function fabricTip(temperature: number | undefined): string | null {
  if (temperature === undefined) return null;
  if (temperature >= 26) return "选棉、亚麻、薄款，透气排汗；浅色更凉快";
  if (temperature >= 20) return "单层为主，带一件可以随时脱掉的薄外套";
  if (temperature >= 12) return "叠穿：里面薄、外面稍厚，方便增减";
  return "羊毛、针织、羽绒这类保暖的面料；领口、脚踝和手别漏风";
}

const FALLBACK_COLORS = ["黑", "灰", "白", "米", "藏青"];

export function buildGuide(args: {
  scene: { code: string; name: string; taboos?: unknown[] | null };
  temperature?: number;
  wardrobe: readonly GuideItem[];
  pieces: readonly GuidePiece[];
  anchorIds: readonly number[];
  prefs?: GuidePrefs;
}): GuideResult {
  const { scene, temperature, wardrobe, pieces, anchorIds, prefs } = args;
  const spec = SCENES[scene.code] ?? (SCENES.daily_commute as SceneSpec);
  const avoidColors = prefs?.avoidColors ?? [];
  const avoided = (name: string | null | undefined) => !!name && avoidColors.some((value) => sameColor(value, name));
  const anchorSet = new Set(anchorIds);

  const cands: Cand[] = [];
  pieces.forEach((piece, index) => cands.push({
    key: `t${index}`, id: null, temp: true, anchor: true, category: piece.category,
    name: piece.subCategory || categoryLabel[piece.category], colorName: piece.colorName || null,
    family: familyOfName(piece.colorName), tags: piece.subCategory ?? "", thumbUrl: null, imageUrl: null,
  }));
  let wardrobeCount = 0;
  for (const item of wardrobe) {
    if (!isGuideCategory(item.category)) continue;
    const anchor = anchorSet.has(item.id);
    if (!anchor && avoided(item.colorName)) continue;
    wardrobeCount++;
    cands.push({
      key: `w${item.id}`, id: item.id, temp: false, anchor, category: item.category,
      name: item.subCategory || categoryLabel[item.category], colorName: item.colorName,
      family: colorFamily(item), tags: [item.subCategory, ...(item.styleTags ?? [])].filter(Boolean).join(" "),
      thumbUrl: item.thumbUrl, imageUrl: item.imageUrl,
    });
  }
  const anchorCats = new Set(cands.filter((cand) => cand.anchor).map((cand) => cand.category));

  // 温度范围：超出范围的公式不出现；全被排除就退回全部
  let pool = spec.formulas.filter((formula) =>
    temperature === undefined || ((formula.minTemp === undefined || temperature >= formula.minTemp) && (formula.maxTemp === undefined || temperature < formula.maxTemp)));
  if (!pool.length) pool = spec.formulas;
  const gender = prefs?.gender ?? "any";
  if (gender !== "any") {
    const fit = pool.filter((formula) => { const own = genderOf(formula); return !own || own === gender; });
    if (fit.length) pool = fit;
  }

  const rank = (cand: Cand, slot: SlotSpec) =>
    (cand.anchor ? 100 : 0) + (slot.types.some((type) => cand.tags.includes(type)) ? 5 : 0) + (cand.family === "neutral" ? 1 : 0);

  const scored = pool.map((formula, order) => {
    const slots = slotsFor(formula, temperature);
    const fillOrder = slots.map((_, index) => index)
      .sort((a, b) => Number(anchorCats.has((slots[b] as SlotSpec).c)) - Number(anchorCats.has((slots[a] as SlotSpec).c)) || a - b);
    const picked = new Map<number, Cand>();
    const chosen: Cand[] = [];
    for (const index of fillOrder) {
      const slot = slots[index] as SlotSpec;
      const options = cands
        .filter((cand) => cand.category === slot.c && !chosen.includes(cand) && (!slot.match || slot.match.test(cand.tags)) && chosen.every((other) => compatible(cand.family, other.family)))
        .sort((a, b) => rank(b, slot) - rank(a, slot));
      const best = options[0];
      if (best) { picked.set(index, best); chosen.push(best); }
    }
    const suggestColors = (slot: SlotSpec): string[] => {
      const fits = (name: string) => !avoided(name) && chosen.every((other) => compatible(familyOfName(name), other.family));
      const ok = slot.colors.filter(fits);
      return (ok.length ? ok : FALLBACK_COLORS.filter(fits)).slice(0, 4);
    };
    const outSlots: GuideSlot[] = slots.map((slot, index) => {
      const cand = picked.get(index);
      if (!cand) return { category: slot.c, label: slot.label, status: "suggest", anchor: false, item: null, colors: suggestColors(slot), types: slot.types.slice(0, 3) };
      return {
        category: slot.c, label: slot.label, status: cand.temp ? "temp" : "owned", anchor: cand.anchor,
        item: { id: cand.id, name: cand.name, colorName: cand.colorName, thumbUrl: cand.thumbUrl, imageUrl: cand.imageUrl },
        colors: [], types: [],
      };
    });
    const filled = picked.size;
    const placedAnchors = chosen.filter((cand) => cand.anchor).length;
    const styleBonus = prefs?.styles.some((style) => formula.styles.includes(style)) ? 3 : 0;
    const out: GuideFormula = {
      id: formula.id, title: formula.title, note: formula.note ?? null, slots: outSlots,
      filled, total: slots.length, complete: filled === slots.length, usesAnchor: placedAnchors > 0,
    };
    return { out, score: placedAnchors * 100 + filled * 10 + styleBonus, order };
  });
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  const formulas = scored.slice(0, 3).map((entry) => entry.out);

  const best = formulas[0];
  const mode: GuideResult["mode"] = cands.length === 0 ? "guide"
    : best && best.complete && !best.slots.some((slot) => slot.status === "temp") ? "wardrobe" : "mixed";

  const taboos = (scene.taboos ?? []).flatMap((value) => value && typeof value === "object" && "rule" in value && typeof value.rule === "string" ? [value.rule] : []);
  return {
    scene: { code: scene.code, name: scene.name },
    temperature: temperature ?? null,
    band: temperature === undefined ? null : temperatureBand(temperature),
    fabric: fabricTip(temperature),
    mode, pool: { wardrobe: wardrobeCount, temporary: pieces.length },
    silhouette: spec.silhouette,
    palettes: spec.palettes.map((palette) => palette.filter((name) => !avoided(name))).filter((palette) => palette.length >= 2).slice(0, 3),
    avoid: [...new Set([...taboos, ...spec.avoid])].slice(0, 4),
    formulas,
  };
}
