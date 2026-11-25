import { switchTab } from "./navigation";

// 大类页面里的小类（分段）。从别处跳进来时，用本地存储告诉目标页该显示哪一段。
export type SegmentTab = "wardrobe" | "outfits";
const key = (tab: SegmentTab) => `chic.segment.${tab}`;

export function openSegment(tab: SegmentTab, segment: string) {
  uni.setStorageSync(key(tab), segment);
  switchTab(`pages/${tab}/index`);
}
/** 取出并清除待显示的分段；没有则返回空字符串。 */
export function takeSegment(tab: SegmentTab): string {
  const value = uni.getStorageSync(key(tab));
  if (value) uni.removeStorageSync(key(tab));
  return typeof value === "string" ? value : "";
}
