<script setup lang="ts">
// 大类页面里的小类切换：文字加一条下划线，不做成按钮。
import { blockSwipe } from "../composables/useTabSwipe";
interface SegmentOption { key: string; label: string; badge?: number }
defineProps<{ options: SegmentOption[]; modelValue: string }>();
const emit = defineEmits<{ (event: "update:modelValue", value: string): void }>();
</script>

<template>
  <scroll-view scroll-x class="seg-scroll" :show-scrollbar="false" enable-flex @touchstart="blockSwipe">
    <view class="seg" role="tablist">
      <button v-for="option in options" :key="option.key" class="seg-item" :class="{ on: modelValue === option.key }" role="tab" :aria-selected="modelValue === option.key" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="emit('update:modelValue', option.key)">
        <text>{{ option.label }}</text>
        <text v-if="option.badge" class="seg-badge">{{ option.badge }}</text>
        <view v-if="modelValue === option.key" class="seg-line" />
      </button>
    </view>
  </scroll-view>
</template>

<style scoped>
.seg-scroll { width:100%; white-space:nowrap; border-bottom:1px solid var(--line); margin-bottom:24px; }
.seg { display:flex; gap:28px; }
.seg-item { flex:none; position:relative; display:inline-flex; align-items:center; gap:6px; width:auto; min-height:44px; margin:0; padding:0; border:0; border-radius:0; background:transparent; color:var(--muted); font-size:15px; font-weight:400; line-height:20px; transition:color 200ms var(--ease-out); }
.seg-item.on { color:var(--ink); font-weight:600; }
.seg-line { position:absolute; left:0; right:0; bottom:0; height:2px; background:var(--ink); animation:rise 280ms var(--ease-out) backwards; }
.seg-badge { min-width:16px; height:16px; padding:0 4px; border-radius:8px; background:var(--accent); color:#fff; font-size:12px; font-weight:500; line-height:16px; text-align:center; }
</style>
