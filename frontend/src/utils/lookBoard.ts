// 试搭板：把衣物的真实照片（去掉背景后）按上衣、下装、鞋的位置摆在一块板上，像造型师的平铺图。
// 不是上身效果，但用的是用户自己的衣服，颜色和比例是否协调一眼能看出来。
// 没有照片、或这张照片抠不出来的位置，用色块加文字代替。
import type { Look } from "./mannequin";

export type BoardSlot = "outerwear" | "top" | "dress" | "bottom" | "shoes";
export interface BoardPiece { slot: BoardSlot; imageUrl?: string | null; label: string; color?: string }
export interface BoardRect { left: number; top: number; width: number; height: number; z: number }

/** 板子的高 / 宽。 */
export const BOARD_RATIO = 1.32;
const SLOTS: readonly BoardSlot[] = ["outerwear", "top", "dress", "bottom", "shoes"];
const ASSET = /^\/api\/v1\/assets\/[0-9a-f-]{36}$/;

/** 每个位置占板子的百分比。外套压在上装后面、露出一半，像叠穿；有连衣裙就没有上装和下装。 */
export function boardLayout(slots: ReadonlySet<BoardSlot>): Partial<Record<BoardSlot, BoardRect>> {
  const layout: Partial<Record<BoardSlot, BoardRect>> = {};
  const layered = slots.has("outerwear") && (slots.has("top") || slots.has("dress"));
  if (slots.has("dress")) {
    if (layered) layout.outerwear = { left: 0, top: 5, width: 54, height: 52, z: 1 };
    layout.dress = layered ? { left: 32, top: 2, width: 66, height: 80, z: 2 } : { left: 16, top: 2, width: 68, height: 80, z: 2 };
  } else {
    if (slots.has("outerwear")) layout.outerwear = layered ? { left: 0, top: 3, width: 58, height: 52, z: 1 } : { left: 18, top: 2, width: 64, height: 44, z: 1 };
    if (slots.has("top")) layout.top = layered ? { left: 42, top: 5, width: 56, height: 40, z: 2 } : { left: 18, top: 2, width: 64, height: 44, z: 2 };
    if (slots.has("bottom")) layout.bottom = { left: 22, top: 46, width: 56, height: 38, z: 1 };
  }
  if (slots.has("shoes")) layout.shoes = { left: 24, top: 85, width: 52, height: 13, z: 1 };
  return layout;
}

export function piecesFromLook(look: Look): BoardPiece[] {
  return SLOTS.flatMap((slot) => {
    const part = look[slot];
    if (!part) return [];
    const type = (part.type ?? "").trim(), color = (part.color ?? "").trim();
    if (!type && !color && !part.imageUrl) return [];
    return [{ slot, imageUrl: part.imageUrl ?? null, label: [color, type].filter(Boolean).join("") || "已选", color }];
  });
}

interface BoardItem { category: string; subCategory?: string | null; colorName?: string | null; name?: string | null; imageUrl?: string | null; thumbUrl?: string | null }
/** 同一类有几件时用第一件。 */
export function piecesFromItems(items: readonly BoardItem[]): BoardPiece[] {
  const picked = new Map<BoardSlot, BoardPiece>();
  for (const item of items) {
    const slot = SLOTS.find((key) => key === item.category);
    if (!slot || picked.has(slot)) continue;
    const color = (item.colorName ?? "").trim();
    const label = [color, (item.subCategory ?? item.name ?? "").trim()].filter(Boolean).join("") || "衣物";
    picked.set(slot, { slot, imageUrl: item.imageUrl || item.thumbUrl || null, label, color });
  }
  return SLOTS.flatMap((slot) => picked.get(slot) ?? []);
}

/** 只有指向本系统图片的才能抠图；其他（没有照片、外链）按没有照片处理。 */
export const hasBoardPhoto = (piece: BoardPiece) => Boolean(piece.imageUrl && ASSET.test(piece.imageUrl));
export const anyBoardPhoto = (pieces: readonly BoardPiece[]) => pieces.some(hasBoardPhoto);
