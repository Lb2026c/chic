<script setup lang="ts">
import { onUnmounted, ref, watch } from "vue";
import { assetUrl, clientHeaders } from "../services/http";

const props = withDefaults(defineProps<{ src?: string | null; alt?: string }>(), { src: "", alt: "衣物图片" });
const resolved = ref("");
const failed = ref(false);
let generation = 0;
let previousObjectUrl = "";
function release() {
  // #ifdef H5
  if (previousObjectUrl) URL.revokeObjectURL(previousObjectUrl);
  // #endif
  previousObjectUrl = "";
}
watch(() => props.src, async (path) => {
  const current = ++generation;
  release(); resolved.value = ""; failed.value = false;
  if (!path || !/^\/api\/v1\/assets\/[0-9a-f-]{36}$/.test(path)) return;
  try {
    let next = "";
    // #ifdef H5
    const response = await fetch(assetUrl(path), { credentials: "include" });
    if (!response.ok) throw new Error("图片不可用");
    const blob = await response.blob();
    if (current !== generation) return;
    next = URL.createObjectURL(blob);
    previousObjectUrl = next;
    // #endif
    // #ifndef H5
    next = await new Promise<string>((resolve, reject) => {
      uni.downloadFile({ url: assetUrl(path), header: clientHeaders(),
        success: (result) => result.statusCode === 200 ? resolve(result.tempFilePath) : reject(new Error("图片不可用")),
        fail: reject,
      });
    });
    // #endif
    if (current === generation) resolved.value = next;
  } catch { if (current === generation) failed.value = true; }
}, { immediate: true });
onUnmounted(() => { generation++; release(); });
</script>

<template>
  <image v-if="resolved && !failed" class="private-image" :src="resolved" :aria-label="alt" mode="aspectFit" @error="failed = true" />
  <view v-else class="private-image-placeholder"><text>{{ failed ? '图片暂不可用' : src ? '图片载入中' : '暂无图片' }}</text></view>
</template>

<style scoped>
.private-image { display:block; width:100%; height:100%; }
.private-image-placeholder { width:100%; height:100%; display:flex; align-items:center; justify-content:center; padding:12px; background:var(--canvas, #f5f5f3); color:var(--muted, #69736c); font-size:12px; line-height:1.6; text-align:center; }
</style>
