// 衣物颜色 → 色样。只为展示：旁边始终保留颜色文字，色块不承担信息。
// 优先用保存的色值；没有时按颜色名称里的关键词匹配（越具体越靠前）；花色、多色等无法归为一种颜色的返回 undefined。

const HEX = /^#[0-9a-f]{6}$/i;
const named: ReadonlyArray<readonly [RegExp, string]> = [
  [/花|格|条纹|印花|彩|拼色/, ""],
  [/米白|奶白|乳白|象牙|奶油/, "#ece4d3"],
  [/杏|米色|米黄|燕麦|裸|肤色|米/, "#e2d3b8"],
  [/卡其|驼|焦糖|沙色|土黄/, "#b99d74"],
  [/咖|棕|褐|巧克力|可可/, "#6f4e37"],
  [/酒红|勃艮第|枣红|栗/, "#6f2232"],
  [/粉|玫|藕/, "#e3b3b5"],
  [/红/, "#b53a34"],
  [/橙|橘/, "#d9822b"],
  [/金|姜黄|黄/, "#d6b13c"],
  [/墨绿|深绿|橄榄|军绿/, "#4a5a3f"],
  [/浅绿|薄荷|豆绿|抹茶/, "#b7d3b0"],
  [/绿/, "#5f8f6a"],
  [/藏青|深蓝|海军|藏蓝/, "#232f4b"],
  [/浅蓝|天蓝|雾蓝|淡蓝/, "#a9c1d9"],
  [/蓝|牛仔/, "#4a6fa5"],
  [/紫|丁香/, "#7a5c8f"],
  [/深灰|炭灰|碳灰/, "#4b4f52"],
  [/浅灰|银/, "#c8cacc"],
  [/灰/, "#8e9193"],
  [/黑/, "#25272a"],
  [/白/, "#f7f5ef"],
];

export function swatchFromName(name?: string | null): string | undefined {
  const text = (name ?? "").trim();
  if (!text) return undefined;
  for (const [pattern, hex] of named) if (pattern.test(text)) return hex || undefined;
  return undefined;
}

export function swatchOf(item: { colorHex?: string | null; colorName?: string | null }): string | undefined {
  if (item.colorHex && HEX.test(item.colorHex)) return item.colorHex;
  return swatchFromName(item.colorName);
}

/** 场景配色里的值本来就是色值；过滤掉不合法的，避免写进样式。 */
export function validColors(colors?: readonly string[] | null): string[] {
  return (colors ?? []).filter((value) => /^#[0-9a-f]{3,8}$/i.test(value));
}
