// 把一组衣物（衣橱里的、推荐里的）转成人台上穿的那一身。人台只有五个位置：上装、下装、连衣裙、外套、鞋，
// 包和配饰没有位置，直接忽略；同一类有几件时用第一件；有照片的会带上照片地址，人台会把照片贴上去；什么都没有的忽略。
import type { Look, Part } from "./mannequin";

export interface LookItem { category: string; subCategory?: string | null; colorName?: string | null; name?: string | null; imageUrl?: string | null; thumbUrl?: string | null }
const SLOT_KEYS = ["top", "bottom", "dress", "outerwear", "shoes"] as const;

export function lookFromItems(items: readonly LookItem[]): Look {
  const look: Look = {};
  for (const item of items) {
    const slot = SLOT_KEYS.find((key) => key === item.category);
    if (!slot || look[slot]) continue;
    const part: Part = { type: (item.subCategory ?? "").trim(), color: (item.colorName ?? "").trim() };
    const photo = (item.imageUrl || item.thumbUrl || "").trim();
    if (photo) part.imageUrl = photo;
    if (part.type || part.color || part.imageUrl) look[slot] = part;
  }
  return look;
}

export const canTryOn = (category: string) => (SLOT_KEYS as readonly string[]).includes(category);
