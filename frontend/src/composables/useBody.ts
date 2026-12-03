import { ref } from "vue";
import { clampBody, type BodyProfile } from "../utils/bodyProfile";

// 我的体型只存在这台设备上（本地存储），不上传，也不跟账号走；随时可以清除。
const KEY = "chic.body";
function read(): BodyProfile | null {
  try {
    const raw = uni.getStorageSync(KEY);
    return raw && typeof raw === "object" ? clampBody(raw as Partial<BodyProfile>) : null;
  } catch { return null; }
}
const body = ref<BodyProfile | null>(read());

export function useBody() {
  function save(value: BodyProfile) {
    const next = clampBody(value);
    body.value = next;
    try { uni.setStorageSync(KEY, next); } catch { /* 存不下就只在这次打开期间有效 */ }
  }
  function clear() {
    body.value = null;
    try { uni.removeStorageSync(KEY); } catch { /* 没存过就算了 */ }
  }
  return { body, save, clear };
}
