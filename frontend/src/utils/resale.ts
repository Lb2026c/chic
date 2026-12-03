// 把闲置衣物整理成二手转让文案。不知道的信息（成色、尺码、转让价）留成待填，不替用户编。
export interface ResaleItem { name: string; colorName?: string | null; brand?: string | null; material?: string | null; price?: number | null; wears: number; neverWorn?: boolean }

export function resaleLine(item: ResaleItem, index: number): string {
  const title = [item.colorName, item.name].filter(Boolean).join(" ");
  const facts = [
    item.brand ? `品牌：${item.brand}` : "",
    item.material ? `面料：${item.material}` : "",
    item.price ? `原价 ¥${item.price}` : "",
    item.neverWorn || item.wears === 0 ? "没穿过" : `穿过 ${item.wears} 次`,
  ].filter(Boolean);
  return `${index + 1}. ${title}｜${facts.join("｜")}\n   成色：【请补充】  尺码：【请补充】  转让价：【请补充】`;
}
export function buildResaleText(items: readonly ResaleItem[]): string {
  if (!items.length) return "";
  return [`【闲置转让】共 ${items.length} 件`, ...items.map(resaleLine)].join("\n");
}
