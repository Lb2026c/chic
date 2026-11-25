import { ref, watch, type Ref } from "vue";

// 数字从旧值平滑走到新值，只用在首页的衣物/搭配件数上。
export function useCountUp(source: Ref<number | null>, duration = 800): Ref<number | null> {
  const shown = ref<number | null>(source.value);
  let timer: ReturnType<typeof setTimeout> | undefined;
  watch(source, (target) => {
    if (timer) clearTimeout(timer);
    if (target == null) { shown.value = null; return; }
    const from = shown.value ?? 0;
    if (from === target) { shown.value = target; return; }
    const start = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / duration);
      shown.value = Math.round(from + (target - from) * (1 - Math.pow(1 - t, 3)));
      if (t < 1) timer = setTimeout(tick, 32);
    };
    tick();
  });
  return shown;
}
