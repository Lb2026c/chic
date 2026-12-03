import { onHide, onShow } from "@dcloudio/uni-app";
import { ref } from "vue";

// 底部四个标签页的顺序，必须和 pages.json 的 tabBar.list 一致。
const TAB_PATHS = ["pages/home/index", "pages/wardrobe/index", "pages/outfits/index", "pages/account/index"];
const MIN_DISTANCE = 72;
const MAX_DURATION = 700;
const LOCK_MS = 450;

interface TouchPoint { clientX?: number; clientY?: number; pageX?: number; pageY?: number }
interface TouchLike { touches?: ArrayLike<TouchPoint>; changedTouches?: ArrayLike<TouchPoint> }

let lastIndex = -1;
let lockedUntil = 0;
let blockedAt = 0;

/** 横向滚动、轮播等区域用 @touchstart="blockSwipe"：这一次触摸不当作切换标签的滑动。只做标记，不拦截事件。 */
export function blockSwipe() { blockedAt = Date.now(); }

function point(list: ArrayLike<TouchPoint> | undefined) {
  const touch = list && list.length ? list[0] : undefined;
  if (!touch) return null;
  return { x: touch.clientX ?? touch.pageX ?? 0, y: touch.clientY ?? touch.pageY ?? 0 };
}

/**
 * 标签页的滑动切换与进入动画。
 * - 在页面根节点绑定 onSwipeStart / onSwipeEnd，并加上 tabEnterClass。
 * - 无论是左右滑动还是点底部导航，进入方向都按标签顺序计算：往后的标签从右侧滑入，往前的从左侧滑入。
 * - 轮播、横向滚动的区域请给它们加 @touchstart="blockSwipe"（不拦截事件，只做标记），避免和切换手势冲突。
 */
export function useTabSwipe(index: number) {
  const tabEnterClass = ref("");
  let startX = 0;
  let startY = 0;
  let startAt = 0;
  let tracking = false;

  onShow(() => {
    if (lastIndex >= 0 && lastIndex !== index) tabEnterClass.value = index > lastIndex ? "tab-enter-next" : "tab-enter-prev";
    else tabEnterClass.value = "";
    lastIndex = index;
  });
  onHide(() => { tabEnterClass.value = ""; });

  function onSwipeStart(event: TouchLike) {
    if (Date.now() - blockedAt < 100) { blockedAt = 0; tracking = false; return; }
    const p = point(event.touches);
    if (!p) { tracking = false; return; }
    startX = p.x; startY = p.y; startAt = Date.now(); tracking = true;
  }
  function onSwipeEnd(event: TouchLike) {
    if (!tracking) return;
    tracking = false;
    const p = point(event.changedTouches);
    if (!p) return;
    const dx = p.x - startX;
    const dy = p.y - startY;
    const now = Date.now();
    if (now - startAt > MAX_DURATION || now < lockedUntil) return;
    if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * 2) return;
    const next = index + (dx < 0 ? 1 : -1);
    if (next < 0 || next >= TAB_PATHS.length) return;
    lockedUntil = now + LOCK_MS;
    uni.switchTab({ url: `/${TAB_PATHS[next]}` });
  }
  return { tabEnterClass, onSwipeStart, onSwipeEnd };
}
