import { ref } from "vue";

// 分数默认不亮出来：先说亮点和怎么更好，想看分数的人点一下，选择记在本机。
const KEY = "chic.showScore";
const shown = ref(uni.getStorageSync(KEY) === "1");

export function useShowScore() {
  function toggle() {
    shown.value = !shown.value;
    try { uni.setStorageSync(KEY, shown.value ? "1" : "0"); } catch { /* 存不下就只在这次打开期间有效 */ }
  }
  return { shown, toggle };
}
