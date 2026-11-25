<script setup lang="ts">
// 滚动到可视区域时，内容从下方轻轻升起。读不到可视区域时直接显示，不会把内容藏起来。
import { getCurrentInstance, onBeforeUnmount, onMounted, ref } from "vue";
const props = withDefaults(defineProps<{ delay?: number }>(), { delay: 0 });
const shown = ref(false);
const uid = `rv${Math.random().toString(36).slice(2, 9)}`;
let observer: UniApp.IntersectionObserver | null = null;
function stop() { observer?.disconnect(); observer = null; }
onMounted(() => {
  try {
    const instance = getCurrentInstance();
    observer = uni.createIntersectionObserver(instance?.proxy as never, { thresholds: [0, 0.05] });
    observer.relativeToViewport({ bottom: -24 }).observe(`.${uid}`, (result) => {
      if (result.intersectionRatio > 0) { shown.value = true; stop(); }
    });
  } catch { shown.value = true; }
});
onBeforeUnmount(stop);
</script>

<template>
  <view :class="['reveal', uid, { 'reveal-in': shown }]" :style="{ transitionDelay: `${props.delay}ms` }"><slot /></view>
</template>

<style scoped>
.reveal { opacity:0; transform:translateY(18px); transition:opacity 560ms cubic-bezier(.22,1,.36,1), transform 700ms cubic-bezier(.22,1,.36,1); }
.reveal-in { opacity:1; transform:none; }
</style>
