<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { track } from "../utils/track";
import PrivateImage from "./PrivateImage.vue";

// 拍完照马上告诉用户：这张照片能不能“抠出衣服”。能，人台上就贴这张照片；抠不出来（背景太杂、衣服和背景同色），
// 就明说原因和怎么重拍，免得用户拍了一堆杂乱背景的照片，到人台上全变成画出来的衣服才发现。
const props = defineProps<{ src: string }>();
const state = ref<"checking" | "ok" | "fail">("checking");
watch(() => props.src, () => { state.value = "checking"; }, { immediate: true });
function done(ok: boolean) {
  if (state.value !== "checking") return;
  state.value = ok ? "ok" : "fail";
  track("cutout_check", { ok });
}
const message = computed(() => state.value === "ok" ? "能抠出衣服，人台上会贴这张照片。"
  : state.value === "fail" ? "背景比较杂，或衣服和背景颜色太接近，抠不出来。人台上会改用画出来的衣服。想用照片的话，放在白墙、床单或浅色桌面上平铺，再拍一次。"
    : "正在检查能不能抠出衣服…");
</script>

<template>
  <view class="cut" role="status">
    <view class="cut-box" :class="{ off: state === 'fail' }">
      <PrivateImage v-if="state !== 'fail'" cutout :src="src" alt="抠图预览" @ready="done(true)" @fail="done(false)" />
      <text v-else class="cut-x">×</text>
    </view>
    <text class="cut-text" :class="{ warn: state === 'fail' }">{{ message }}</text>
  </view>
</template>

<style scoped>
.cut { display:flex; align-items:center; gap:12px; margin-top:8px; padding:8px 0; }
.cut-box { flex:none; display:flex; align-items:center; justify-content:center; width:72px; height:90px; border:1px solid var(--line); border-radius:var(--radius-sm); background:repeating-conic-gradient(var(--raised) 0% 25%, var(--surface) 0% 50%) 0 0 / 12px 12px; overflow:hidden; }
.cut-box.off { background:var(--raised); }
.cut-box :deep(.private-image) { width:100%; height:100%; background:transparent; }
.cut-box :deep(.private-image-placeholder) { background:transparent; }
.cut-x { color:var(--muted); font-size:24px; }
.cut-text { flex:1; min-width:0; color:var(--secondary); font-size:12px; line-height:18px; }
.cut-text.warn { color:var(--danger); }
</style>
