<script setup lang="ts">
// 底部弹窗：把次要的选择收起来，页面保持干净。内容放默认插槽；要底部按钮时传 footer，并把按钮放进 footer 插槽。
import { ref, watch } from "vue";
import { blockSwipe } from "../composables/useTabSwipe";

const props = defineProps<{ open: boolean; title: string; footer?: boolean }>();
const emit = defineEmits<{ (event: "close"): void }>();
const shown = ref(false);
const leaving = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;

watch(() => props.open, (value) => {
  if (timer) clearTimeout(timer);
  if (value) { leaving.value = false; shown.value = true; return; }
  if (!shown.value) return;
  leaving.value = true;
  timer = setTimeout(() => { shown.value = false; leaving.value = false; }, 200);
}, { immediate: true });
</script>

<template>
  <view v-if="shown" class="sheet-root" :class="{ leaving }" @touchstart="blockSwipe" @touchmove.stop>
    <view class="sheet-mask" @tap="emit('close')" />
    <view class="sheet" role="dialog" aria-modal="true" :aria-label="title">
      <view class="sheet-head">
        <text class="sheet-title" role="heading" aria-level="2">{{ title }}</text>
        <button class="sheet-close" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="emit('close')">关闭</button>
      </view>
      <scroll-view scroll-y class="sheet-body"><view class="sheet-content"><slot /></view></scroll-view>
      <view v-if="footer" class="sheet-foot"><slot name="footer" /></view>
    </view>
  </view>
</template>

<style scoped>
.sheet-root { position:fixed; left:0; right:0; top:0; bottom:0; z-index:100; }
.sheet-mask { position:absolute; left:0; right:0; top:0; bottom:0; background:rgba(21,23,26,.42); animation:sheet-fade 200ms var(--ease-out) both; }
.sheet { position:absolute; left:0; right:0; bottom:0; display:flex; flex-direction:column; width:100%; max-width:640px; max-height:78vh; margin:0 auto; border-radius:16px 16px 0 0; background:var(--canvas); box-shadow:0 -8px 24px rgba(0,0,0,.06); animation:sheet-up 280ms var(--ease-out) both; }
.sheet-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:8px 8px 0 20px; }
.sheet-title { font-family:var(--display-font); font-size:20px; font-weight:500; line-height:28px; }
.sheet-close { width:auto; min-width:44px; min-height:44px; margin:0; padding:0 12px; border:0; border-radius:var(--radius-sm); background:transparent; color:var(--muted); font-size:14px; line-height:44px; }
.sheet-body { flex:1; min-height:0; max-height:calc(78vh - 140px); }
.sheet-content { padding:4px 20px 16px; }
.sheet-foot { display:flex; gap:8px; padding:12px 20px calc(12px + env(safe-area-inset-bottom)); border-top:1px solid var(--line); background:var(--canvas); }
.sheet-root.leaving .sheet-mask { animation:sheet-fade-out 200ms var(--ease-out) both; }
.sheet-root.leaving .sheet { animation:sheet-down 200ms var(--ease-out) both; }
@keyframes sheet-fade { from { opacity:0; } to { opacity:1; } }
@keyframes sheet-fade-out { from { opacity:1; } to { opacity:0; } }
@keyframes sheet-up { from { transform:translate3d(0,100%,0); } to { transform:translate3d(0,0,0); } }
@keyframes sheet-down { from { transform:translate3d(0,0,0); } to { transform:translate3d(0,100%,0); } }
</style>
