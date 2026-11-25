<script setup lang="ts">
import PrivateImage from "./PrivateImage.vue";
// 4:5 的衣物小图，用缩略图；没有照片时显示「无图」。
withDefaults(defineProps<{ item: { thumbUrl?: string | null; imageUrl?: string | null; name?: string }; width?: number }>(), { width: 56 });
</script>

<template>
  <view class="thumb-box" :style="{ width: `${width}px`, height: `${Math.round(width * 1.25)}px` }">
    <PrivateImage v-if="item.thumbUrl || item.imageUrl" thumb :src="item.thumbUrl || item.imageUrl" :alt="item.name || '衣物'" />
    <view v-else class="thumb-none"><text>无图</text></view>
  </view>
</template>

<style scoped>
.thumb-box { position:relative; flex:none; overflow:hidden; border-radius:6px; background:var(--raised); }
.thumb-box :deep(.private-image),.thumb-box :deep(.private-image-placeholder) { position:absolute; inset:0; width:100%; height:100%; }
.thumb-none { width:100%; height:100%; display:flex; align-items:center; justify-content:center; color:var(--muted); font-size:11px; }
</style>
