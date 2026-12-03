import { temperatureBand } from "./weather.js";

type Category = "top" | "bottom" | "dress" | "outerwear" | "shoes";
type Clothing = {
  id: number; category: string; subCategory: string | null; colorName: string | null;
  colorHex?: string | null; styleTags: string[] | null;
};
type Scene = {
  id: number; code: string; name: string; description: string | null;
  forbiddenItems: string[] | null; taboos: unknown[] | null;
};
export type Check = { ruleId: string; status: "matched" | "unmet" | "unknown"; message: string };
type Slot = { category: Category; match?: RegExp; description?: string };
type Tone = "black" | "white";
type Rule = { layouts: Slot[][]; solidBans?: Tone[]; mandatoryOuterwear?: boolean };
export type Replacement = { baseItemIds: number[]; targetItemId: number };

const RULE_VERSION = "scene-rules-v1";
const labels: Record<Category, string> = { top: "上装", bottom: "下装", dress: "连衣裙", outerwear: "外套", shoes: "鞋" };
const separates: Slot[] = [{ category: "top" }, { category: "bottom" }, { category: "shoes" }];
const dressLayout: Slot[] = [{ category: "dress" }, { category: "shoes" }];
const shirt: Slot = { category: "top", match: /衬衫/, description: "衬衫" };
const financeBottom: Slot = { category: "bottom", match: /西裤|及膝裙|膝长裙|过膝裙/, description: "西裤或及膝裙" };
const blazer: Slot = { category: "outerwear", match: /西装|西服/, description: "西装外套" };
const financeShoes: Slot = { category: "shoes", match: /皮鞋|牛津鞋|德比鞋|乐福鞋/, description: "皮鞋" };
const sceneRules: Readonly<Record<string, Rule>> = {
  interview_finance: { layouts: [[shirt, financeBottom, blazer, financeShoes]], mandatoryOuterwear: true },
  graduation_defense: { layouts: [[shirt, financeBottom, { category: "shoes" }]] },
  business_meeting: { layouts: [[shirt, financeBottom, blazer, financeShoes]], mandatoryOuterwear: true },
  party_evening: { layouts: [dressLayout, [shirt, { category: "bottom", match: /西裤/, description: "西裤" }, blazer, { category: "shoes" }]] },
  wedding_guest: {
    layouts: [dressLayout, [shirt, { category: "bottom", match: /西裤/, description: "西裤" }, blazer, { category: "shoes" }]],
    solidBans: ["black", "white"],
  },
  spring_festival: { layouts: [separates, dressLayout], solidBans: ["black"] },
};
const firstDateVenueRules = {
  "户外": { pattern: /好走|适合步行|适合久走|久走舒适/, reason: "户外约会：优先选已标记适合步行的鞋" },
  "餐厅": { pattern: /皮鞋|乐福鞋|餐厅|精致/, reason: "餐厅约会：优先选已标记的简洁鞋款" },
  "咖啡/看展": { pattern: /简约|休闲|好走/, reason: "咖啡或看展：优先选已标记的简约休闲鞋" },
};
// 缺件时给出的颜色参考（通用搭配常识，不按肤色或体型）
const colorHint: Record<Category, string> = {
  top: "白、浅蓝或浅灰", bottom: "黑、深灰、藏青或卡其", dress: "纯色、深色更百搭", outerwear: "黑、米、藏青或卡其", shoes: "黑、白或棕色",
};
const rankingAnswers: Record<string, string[]> = {
  first_date: ["venue"],
};

function itemTags(item: Clothing): string {
  return [item.subCategory, ...(item.styleTags ?? [])].filter(Boolean).join(" ");
}
function matches(slot: Slot, item: Clothing): boolean {
  return item.category === slot.category && (!slot.match || slot.match.test(itemTags(item)));
}
function isForbidden(item: Clothing, rules: string[]): boolean {
  const tags = itemTags(item);
  return rules.some((rule) => {
    if (/运动鞋/.test(rule)) return item.category === "shoes" && /运动鞋|跑鞋|球鞋|运动/.test(tags);
    if (/拖鞋/.test(rule)) return item.category === "shoes" && /拖鞋/.test(tags);
    if (/高跟鞋/.test(rule)) return item.category === "shoes" && /高跟/.test(tags);
    if (/logo/i.test(rule) || /全黑|全白|过度隆重|过于暴露|磨脚|易脏/.test(rule)) return false;
    if (/短裤/.test(rule)) return item.category === "bottom" && /短裤/.test(tags);
    if (/短裙/.test(rule)) return /短裙|迷你裙/.test(tags);
    if (/破洞/.test(rule)) return /破洞/.test(tags);
    return false;
  });
}
function tone(item: Clothing): Tone | "other" | "unknown" {
  const name = item.colorName?.trim() ?? "";
  if (/^(?:纯黑|黑|黑色|black)$/i.test(name)) return "black";
  if (/^(?:纯白|白|白色|white)$/i.test(name)) return "white";
  if (name) return "other";
  const hex = item.colorHex?.trim()?.toLowerCase();
  if (hex && /^#[0-9a-f]{6}$/.test(hex)) return hex === "#000000" ? "black" : hex === "#ffffff" ? "white" : "other";
  return "unknown";
}
function outfitColorCheck(slots: Slot[], selected: Clothing[], banned: Tone): Check {
  const main = slots.filter((slot) => ["top", "bottom", "dress"].includes(slot.category));
  const garments = main.map((slot) => selected.find((item) => matches(slot, item))).filter((item): item is Clothing => !!item);
  const tones = garments.map(tone);
  const label = banned === "black" ? "全黑" : "全白";
  const ruleId = `outfit.avoid_${banned}`;
  if (!garments.length || garments.length !== main.length) return { ruleId, status: "unknown", message: `主体衣物未齐，暂不能核对${label}提示` };
  if (tones.some((value) => value === "unknown")) return { ruleId, status: "unknown", message: `主体衣物颜色未确认，请自行核对是否${label}` };
  if (tones.every((value) => value === banned)) return { ruleId, status: "unknown", message: `主体服装可能为${label}，请确认实际场合要求` };
  return { ruleId, status: "matched", message: `主体服装不是${label}` };
}
function weatherAdvice(temperature: number | undefined, slots: Slot[]): string {
  if (temperature === undefined) return "未填写温度；请按当天冷暖调整";
  const band = temperatureBand(temperature);
  return `已参考 ${temperature}°C，${slots.some((slot) => slot.category === "outerwear") ? "准备可脱卸外套" : band.layers}`;
}

export function buildRecommendations({ scene, items, temperature, answers = {}, replacement, limit = 3 }: {
  scene: Scene; items: Clothing[]; temperature?: number; answers?: Record<string, string>; replacement?: Replacement;
  // 最多返回几套。默认 3；路由层想多要一些，再按最近穿过的记录挑出最新鲜的 3 套
  limit?: number;
}) {
  const rule = sceneRules[scene.code] ?? { layouts: [separates, dressLayout] };
  const layouts = rule.layouts.map((slots) => {
    const warmEnoughForOuterwear = rule.mandatoryOuterwear === true || (temperature !== undefined && temperature < 22);
    return warmEnoughForOuterwear && !slots.some((slot) => slot.category === "outerwear")
      ? [...slots, { category: "outerwear" } satisfies Slot]
      : slots;
  });
  const venue = scene.code === "first_date" ? firstDateVenueRules[answers.venue as keyof typeof firstDateVenueRules] : undefined;
  const rankingAnswerKeys = new Set(rankingAnswers[scene.code] ?? []);
  const recordedAnswerDetails = Object.keys(answers).filter((key) => !rankingAnswerKeys.has(key)).map((key) => ({
    key, value: answers[key], usedForRanking: false, reason: "此答案当前仅记录，未参与排序",
  }));
  const available = items.filter((item) => !isForbidden(item, scene.forbiddenItems ?? [])).sort((a, b) => a.id - b.id);
  const preferred = (item: Clothing) => item.category === "shoes" && !!venue?.pattern.test(itemTags(item));
  const cautions = (scene.taboos ?? []).flatMap((value) => value && typeof value === "object" && "rule" in value && typeof value.rule === "string" ? [value.rule] : []);

  function scoreItems(selected: Clothing[]): number {
    return selected.filter(preferred).length;
  }

  function explain(slots: Slot[], selected: Clothing[]) {
    const checks: Check[] = slots.flatMap((slot): Check[] => {
      if (!slot.description) return [];
      const item = selected.find((value) => matches(slot, value));
      return item ? [{ ruleId: `slot.${slot.category}`, status: "matched", message: `符合“${slot.description}”要求` }]
        : [{ ruleId: `slot.${slot.category}`, status: "unknown", message: `缺少“${slot.description}”，或衣物标签不足以确认` }];
    });
    for (const ban of rule.solidBans ?? []) checks.push(outfitColorCheck(slots, selected, ban));
    for (const forbidden of scene.forbiddenItems ?? []) {
      if (/logo/i.test(forbidden)) checks.push({ ruleId: "scene.logo", status: "unknown", message: "衣物记录没有Logo大小信息，请自行核对" });
      else if (/全黑|全白/.test(forbidden)) checks.push({ ruleId: "scene.color", status: "unknown", message: `请自行核对“${forbidden}”场合要求` });
    }
    if (scene.code === "first_date" && venue) checks.push(selected.some(preferred)
      ? { ruleId: "question.venue", status: "matched", message: venue.reason }
      : { ruleId: "question.venue", status: "unknown", message: "已按约会地点排序，但衣物标签无法确认鞋子的适用性" });
    if (scene.code === "wedding_guest" && answers.role === "伴娘/伴郎") checks.push({ ruleId: "question.role.groomsman", status: "unknown", message: "伴娘/伴郎服装需确认主办方指定色系" });
    checks.push({ ruleId: "details.manual", status: "unknown", message: "请自行核对合身、整洁和鞋子舒适度" });
    const missingCategories = [...new Set(slots.filter((slot) => !selected.some((item) => matches(slot, item))).map((slot) => slot.category))];
    const missingAdvice = slots.filter((slot) => !selected.some((item) => matches(slot, item)))
      .filter((slot, index, all) => all.findIndex((other) => other.category === slot.category) === index)
      .map((slot) => ({ category: slot.category, label: slot.description ?? labels[slot.category], hint: `${slot.description ?? labels[slot.category]}，颜色选${colorHint[slot.category]}` }));
    const matchedDescription = slots.filter((slot) => slot.description && selected.some((item) => matches(slot, item))).length;
    const canSave = missingCategories.length === 0 && (matchedDescription > 0 || selected.length >= 2);
    return {
      id: "",
      title: scene.name,
      source: selected.length ? "wardrobe" : "template",
      itemIds: selected.map((item) => item.id),
      items: slots.map((slot) => {
        const item = selected.find((value) => matches(slot, value));
        const label = slot.description ?? labels[slot.category];
        return item ? { category: slot.category, label, itemId: item.id, name: item.subCategory || item.colorName || label }
          : { category: slot.category, label, itemId: null, placeholder: true };
      }),
      missingCategories,
      missingAdvice,
      checks,
      canSave,
      reasons: [scene.description ?? `${scene.name}搭配`, weatherAdvice(temperature, slots)],
      cautions,
      assessment: "规则排序参考，不代表穿着效果保证",
      recordedAnswers: recordedAnswerDetails,
    };
  }

  type Candidate = ReturnType<typeof explain>;
  const slotsForBase = (base: Clothing[]) => layouts.find((layout) => base.every((item) => layout.some((slot) => matches(slot, item))) && new Set(base.map((item) => item.category)).size === base.length);
  const sortCandidates = (values: Candidate[]) => values.sort((a, b) => a.missingCategories.length - b.missingCategories.length ||
    scoreItems(b.itemIds.map((id) => available.find((item) => item.id === id)!).filter(Boolean)) - scoreItems(a.itemIds.map((id) => available.find((item) => item.id === id)!).filter(Boolean)) || a.itemIds.join(",").localeCompare(b.itemIds.join(",")));
  let candidates: Candidate[] = [];

  if (replacement) {
    const base = replacement.baseItemIds.map((id) => available.find((item) => item.id === id));
    const target = base.find((item) => item?.id === replacement.targetItemId);
    if (target && base.every((item): item is Clothing => !!item)) {
      const slots = slotsForBase(base);
      const targetSlot = slots?.find((slot) => matches(slot, target));
      if (slots && targetSlot) candidates = sortCandidates(available
        .filter((item) => !replacement.baseItemIds.includes(item.id) && matches(targetSlot, item))
        .map((item) => explain(slots, base.map((current) => current.id === target.id ? item : current))));
    }
  } else {
    for (const slots of layouts) {
      let combinations: Clothing[][] = [[]];
      for (const slot of slots) {
        const choices = available.filter((item) => matches(slot, item)).sort((a, b) => a.id - b.id).slice(0, 8);
        if (choices.length) combinations = combinations.flatMap((selected) => choices.map((item) => [...selected, item])).slice(0, 64);
      }
      candidates.push(...combinations.map((selected) => explain(slots, selected)));
    }
    if (!candidates.length) candidates = layouts.map((slots) => explain(slots, []));
    candidates = sortCandidates(candidates);
  }

  const unique = new Map<string, Candidate>();
  for (const candidate of candidates) {
    const key = candidate.itemIds.length ? JSON.stringify(candidate.itemIds) : `template:${candidate.items.map((item) => item.category).join(",")}`;
    if (!unique.has(key)) unique.set(key, candidate);
  }
  const recommendations = [...unique.values()].slice(0, limit).map((candidate, index) => ({ ...candidate, id: `${scene.code}-${index + 1}` }));
  return {
    scene: { id: scene.id, code: scene.code, name: scene.name },
    temperature: temperature ?? null,
    ruleVersion: RULE_VERSION,
    ruleSource: "项目场合规则草案，实际要求以主办方/场地为准",
    usedAnswers: Object.entries(answers).filter(([key]) => rankingAnswerKeys.has(key)).map(([key, value]) => ({ key, value, usedForRanking: true })),
    recordedAnswers: recordedAnswerDetails,
    searchStatus: replacement && !recommendations.length ? "no_replacement" : "found",
    recommendations,
  };
}
