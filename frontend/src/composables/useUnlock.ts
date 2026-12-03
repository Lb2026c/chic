import { computed, ref, watch } from "vue";
import { getFacets } from "../services/wardrobe";
import { useSessionStore } from "../stores/session";

// 衣橱够 10 件之前，体检、换季、价值、买前参考、日历、日程、出行、共享、洗衣提醒这些都收起来，
// 不显示，也不提示“至少几件才能用”。够了之后才出现，并在首页给一张“解锁了”的卡片。
export const UNLOCK_AT = 10;

const total = ref<number | null>(null);
let owner = "";
const totalKey = (id: string) => `chic.unlock.total.${id}`;
const seenKey = (id: string) => `chic.unlock.seen.${id}`;

function loadStored(id: string): number | null {
  const value = uni.getStorageSync(totalKey(id));
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** 换了账号就换一份数字：先用上次存下来的，免得页面一打开先闪出又收起。 */
function follow(id: string) {
  if (id === owner) return;
  owner = id;
  total.value = id ? loadStored(id) : null;
}

/** 衣橱件数变了（添加、导入示例、清除）之后调一下。不传数字就向服务端读。 */
export async function refreshUnlock(known?: number): Promise<void> {
  const session = useSessionStore();
  const id = session.user?.id ?? "";
  follow(id);
  if (!id) return;
  try {
    const count = known ?? (await getFacets()).total;
    if (session.user?.id !== id) return;
    total.value = count;
    uni.setStorageSync(totalKey(id), count);
  } catch { /* 读不到就沿用上次的数字，不影响使用 */ }
}

export function useUnlock() {
  const session = useSessionStore();
  watch(() => session.user?.id ?? "", (id) => { follow(id); if (id) void refreshUnlock(); }, { immediate: true });
  const count = computed(() => total.value ?? 0);
  const unlocked = computed(() => !!session.user && count.value >= UNLOCK_AT);
  const seenTick = ref(0);
  /** 刚解锁、还没看过“解锁了”的卡片。 */
  const justUnlocked = computed(() => {
    void seenTick.value;
    return unlocked.value && !!session.user && uni.getStorageSync(seenKey(session.user.id)) !== "1";
  });
  function markSeen() {
    if (!session.user) return;
    uni.setStorageSync(seenKey(session.user.id), "1");
    seenTick.value++;
  }
  return { count, unlocked, justUnlocked, markSeen, refresh: refreshUnlock };
}
