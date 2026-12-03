// 该洗了：按“上次洗完之后穿了几次”提醒。次数是常见的经验值，不是医学或品牌建议，衣物自己的洗标优先。
import { categoryLabels } from "./wardrobe.js";

export interface LaundryItem {
  id: number; category: string; subCategory: string | null; colorName: string | null; material: string | null;
  wearsSinceWash: number; thumbUrl: string | null; imageUrl: string | null;
}

/** 穿几次之后该洗；鞋、包、配饰不按穿着次数提醒，返回 null */
export function washAfter(item: Pick<LaundryItem, "category" | "subCategory" | "material">): number | null {
  if (item.category === "shoes" || item.category === "bag" || item.category === "accessory") return null;
  const text = `${item.subCategory ?? ""} ${item.material ?? ""}`.toLowerCase();
  if (/牛仔|denim/.test(text)) return 10;
  if (/羊毛|羊绒|毛衣|针织|wool|cashmere|knit/.test(text)) return 5;
  if (item.category === "outerwear" || /羽绒|大衣|西装|风衣|夹克|外套|皮衣/.test(text)) return 12;
  if (item.category === "top") return 2;
  if (item.category === "dress") return 3;
  if (item.category === "bottom") return 5;
  return null;
}

export interface LaundryDue {
  id: number; name: string; colorName: string | null; wears: number; washAfter: number; thumbUrl: string | null; imageUrl: string | null;
}
/** 穿的次数达到该洗的次数；超得越多越靠前 */
export function dueForWash(items: readonly LaundryItem[], limit = 30): LaundryDue[] {
  const due: LaundryDue[] = [];
  for (const item of items) {
    const after = washAfter(item);
    if (after === null || item.wearsSinceWash < after) continue;
    due.push({
      id: item.id, name: item.subCategory || categoryLabels[item.category as keyof typeof categoryLabels] || item.category,
      colorName: item.colorName, wears: item.wearsSinceWash, washAfter: after, thumbUrl: item.thumbUrl, imageUrl: item.imageUrl,
    });
  }
  return due.sort((a, b) => b.wears / b.washAfter - a.wears / a.washAfter || b.wears - a.wears || a.id - b.id).slice(0, limit);
}
