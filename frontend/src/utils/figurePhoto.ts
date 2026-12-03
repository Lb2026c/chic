// 衣物照片（去掉背景后的透明图）贴到人台上：每个位置有一块“该贴在哪儿”的区域，再按体型（身高、胖瘦）一起变换。
// 纯函数，坐标是人台画布上的（宽 STAGE_WIDTH、高 STAGE_HEIGHT），和 figureSvg 用同一套变换，所以照片和矢量衣服的位置一致。
// 不是上身合身效果：照片是平铺拍的，贴上去只是看颜色、款式和比例大致搭不搭。
import { bottomKind, dressKind, outerKind, topKind, type Build, type Look, type Part } from "./mannequin";

export type PhotoSlot = "bottom" | "top" | "dress" | "outerwear" | "shoes";
/** 从里到外：下装、上装/连衣裙、外套、鞋。 */
export const PHOTO_ORDER: readonly PhotoSlot[] = ["bottom", "top", "dress", "outerwear", "shoes"];
const ASSET = /^\/api\/v1\/assets\/[0-9a-f-]{36}$/;

export interface Box { x: number; y: number; w: number; h: number }
export interface PhotoRect { slot: PhotoSlot; url: string; left: number; top: number; width: number; height: number; z: number }

/** 只有指向本系统图片的才能抠图，别的当作没有照片。 */
export function photoUrlOf(part?: Part): string | undefined {
  return part?.imageUrl && ASSET.test(part.imageUrl) ? part.imageUrl : undefined;
}

/** 没有体型时的区域（人台默认大小）。 */
export function photoBox(slot: PhotoSlot, part?: Part): Box {
  switch (slot) {
    case "top": {
      const kind = topKind(part);
      if (kind === "crop") return { x: 44, y: 50, w: 112, h: 80 };
      if (kind === "tank" || kind === "vest") return { x: 50, y: 52, w: 100, h: 106 };
      return { x: 40, y: 50, w: 120, h: 118 };
    }
    case "dress": {
      const kind = dressKind(part);
      const h = kind === "maxi" ? 266 : kind === "jumpsuit" ? 262 : kind === "qipao" ? 236 : kind === "slip" ? 190 : 200;
      return { x: 42, y: 54, w: 116, h };
    }
    case "outerwear": {
      const kind = outerKind(part);
      const long = kind === "coat" || kind === "trench";
      return { x: 34, y: 52, w: 132, h: long ? 215 : kind === "gilet" ? 112 : 124 };
    }
    case "shoes":
      return { x: 54, y: 315, w: 92, h: 30 };
    default: {
      const kind = bottomKind(part);
      if (kind === "shorts") return { x: 56, y: 112, w: 88, h: 104 };
      if (kind === "bermuda") return { x: 56, y: 112, w: 88, h: 150 };
      if (kind === "skirt" || kind === "pleated" || kind === "pencil") return { x: 54, y: 112, w: 92, h: 128 };
      if (kind === "midi") return { x: 52, y: 112, w: 96, h: 172 };
      if (kind === "cropped") return { x: 54, y: 112, w: 92, h: 180 };
      if (kind === "wide" || kind === "flare") return { x: 46, y: 112, w: 108, h: 205 };
      return { x: 54, y: 112, w: 92, h: 205 };
    }
  }
}

/** 和 figureSvg 同一套变换：先按胖瘦横向缩放，再按身高整体缩放，脚底（y=345）不动。 */
export function applyBuild(box: Box, build?: Build): Box {
  if (!build) return box;
  const across = build.widthScale * build.heightScale;
  return { x: 100 + (box.x - 100) * across, y: 345 + (box.y - 345) * build.heightScale, w: box.w * across, h: box.h * build.heightScale };
}

/** 这一身里每件有照片的衣物该贴在哪儿。有连衣裙时和矢量图一样不放上装和下装。 */
export function photoRects(look: Look, build?: Build): PhotoRect[] {
  const hasDress = Boolean(look.dress && (look.dress.type?.trim() || look.dress.color?.trim() || photoUrlOf(look.dress)));
  const out: PhotoRect[] = [];
  PHOTO_ORDER.forEach((slot, index) => {
    if (hasDress && (slot === "top" || slot === "bottom")) return;
    const part = look[slot];
    const url = photoUrlOf(part);
    if (!url) return;
    const box = applyBuild(photoBox(slot, part), build);
    out.push({ slot, url, left: box.x, top: box.y, width: box.w, height: box.h, z: index + 1 });
  });
  return out;
}
