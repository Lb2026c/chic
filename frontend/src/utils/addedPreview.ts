// 录完一件衣服，马上让用户看到“这件穿上是什么样”，再问要不要继续录下一件。纯函数，不碰界面。
import type { LookItem } from "./outfitLook";

export interface AddedInput { category: string; subCategory?: string | null; colorName?: string | null; imageUrl?: string | null }

/** 预览用的那一件。只有照片没有款式和颜色也能预览（贴照片）；三样都没有就没东西可预览。 */
export function previewItem(input: AddedInput): LookItem | null {
  const sub = (input.subCategory ?? "").trim();
  const color = (input.colorName ?? "").trim();
  const photo = (input.imageUrl ?? "").trim();
  if (!sub && !color && !photo) return null;
  return { category: input.category, subCategory: sub, colorName: color, ...(photo ? { imageUrl: photo } : {}) };
}

/** 包和配饰人台上没有位置，只告诉用户“已添加”，不装作能预览。 */
export const hasFigureSlot = (category: string) => ["top", "bottom", "dress", "outerwear", "shoes"].includes(category);

/** 这次连续录了几件的提示语。 */
export function addedLine(count: number, name: string): string {
  const label = name.trim() || "这件衣物";
  return count <= 1 ? `已添加：${label}` : `已添加：${label}（这次已录 ${count} 件）`;
}

/** 录得多了，轻轻提示一句可以去看看搭配，但不打断。 */
export function nextHint(count: number): string {
  if (count >= 5) return "已经够搭出不少组合了，去“今天穿什么”看看吧。";
  if (count >= 3) return "再录几件，今天的搭配就会越来越像你的。";
  return "一件一件录，每件大约 10 秒。";
}
