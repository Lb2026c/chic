// 把试搭的结果放进转发链接里，对方点开就是同一套。只接受页面上有的款式和颜色，别的一律忽略，所以链接里放什么都不会变成别的东西。
import type { Look, Part } from "./mannequin";
import { COLORS, SLOTS, TYPES, type Slot } from "./studioOptions";

const MAX_LENGTH = 300;

/** top~衬衫~白色|bottom~西裤~黑色 */
export function encodeLook(look: Look): string {
  return SLOTS.flatMap(({ key }) => {
    const part = look[key];
    const type = (part?.type ?? "").trim();
    const color = (part?.color ?? "").trim();
    return type || color ? [`${key}~${type}~${color}`] : [];
  }).join("|");
}

export function decodeLook(raw: string): Look {
  let text = (raw ?? "").trim();
  if (!text || text.length > MAX_LENGTH * 3) return {};
  if (text.includes("%")) { try { text = decodeURIComponent(text); } catch { return {}; } }
  if (text.length > MAX_LENGTH) return {};
  const look: Look = {};
  for (const entry of text.split("|").slice(0, SLOTS.length)) {
    const [key, type = "", color = ""] = entry.split("~");
    const slot = SLOTS.find((candidate) => candidate.key === key)?.key as Slot | undefined;
    if (!slot) continue;
    const part: Part = { type: TYPES[slot].includes(type) ? type : "", color: COLORS.includes(color) ? color : "" };
    if (part.type || part.color) look[slot] = part;
  }
  // 连衣裙和上装、下装二选一
  if (look.dress) { delete look.top; delete look.bottom; }
  return look;
}

export function sharePath(look: Look, sceneCode: string): string {
  const parts = [`look=${encodeURIComponent(encodeLook(look))}`];
  if (sceneCode) parts.push(`scene=${encodeURIComponent(sceneCode)}`);
  return `pages/studio/index?${parts.join("&")}`;
}
