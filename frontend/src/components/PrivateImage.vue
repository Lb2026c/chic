<script setup lang="ts">
import { onUnmounted, ref, watch } from "vue";
import { assetUrl, clientHeaders } from "../services/http";
import { forgetFile, getCachedFile, rememberFile } from "../services/imageCache";

// thumb：列表和网格用缩略图（最长边 640），详情/编辑页不加，加载原图。
// cutout：试搭板用的去背景透明图；这张照片抠不出来时服务端返回 404，会触发 fail，由父组件换成别的显示。
const props = withDefaults(defineProps<{ src?: string | null; alt?: string; thumb?: boolean; cutout?: boolean }>(), { src: "", alt: "衣物图片", thumb: false, cutout: false });
const emit = defineEmits<{ (event: "fail"): void; (event: "ready"): void }>();
const resolved = ref("");
const failed = ref(false);
const loaded = ref(false);
let generation = 0;
let previousObjectUrl = "";
let cacheKey = "";
function release() {
  // #ifdef H5
  if (previousObjectUrl) URL.revokeObjectURL(previousObjectUrl);
  // #endif
  previousObjectUrl = "";
}
watch(() => [props.src, props.thumb, props.cutout] as const, async ([path, thumb, cutout]) => {
  const current = ++generation;
  release(); resolved.value = ""; failed.value = false; loaded.value = false; cacheKey = "";
  if (!path || !/^\/api\/v1\/assets\/[0-9a-f-]{36}$/.test(path)) return;
  const url = assetUrl(path) + (cutout ? "?size=cutout" : thumb ? "?size=thumb" : "");
  // #ifndef H5
  // 已经下载过的图直接显示，不再出现“骨架 → 淡入”的闪动
  const hit = getCachedFile(url);
  if (hit) { cacheKey = url; resolved.value = hit; loaded.value = true; return; }
  // #endif
  try {
    let next = "";
    // #ifdef H5
    const response = await fetch(url, { credentials: "include" });
    if (!response.ok) throw new Error("图片不可用");
    const blob = await response.blob();
    if (current !== generation) return;
    next = URL.createObjectURL(blob);
    previousObjectUrl = next;
    // #endif
    // #ifndef H5
    cacheKey = url;
    next = getCachedFile(url) ?? await new Promise<string>((resolve, reject) => {
      uni.downloadFile({ url, header: clientHeaders(),
        success: (result) => result.statusCode === 200 ? resolve(result.tempFilePath) : reject(new Error("图片不可用")),
        fail: reject,
      });
    });
    if (current === generation) rememberFile(url, next);
    // #endif
    if (current === generation) { resolved.value = next; setTimeout(() => { if (current === generation) loaded.value = true; }, 1500); }
  } catch { if (current === generation) { failed.value = true; emit("fail"); } }
}, { immediate: true });
function onLoad() { loaded.value = true; emit("ready"); }
function onError() {
  // 缓存的临时文件可能已被系统清理：丢掉缓存项，下次重新下载
  if (cacheKey) forgetFile(cacheKey);
  failed.value = true; emit("fail");
}
onUnmounted(() => { generation++; release(); });
</script>

<template>
  <image v-if="resolved && !failed" class="private-image" :class="{ loaded }" :src="resolved" :aria-label="alt" mode="aspectFit" @load="onLoad" @error="onError" />
  <view v-else-if="src && !failed" class="private-image-placeholder skeleton" aria-label="图片载入中" />
  <view v-else class="private-image-placeholder"><text>{{ failed ? '图片暂不可用' : '暂无图片' }}</text></view>
</template>

<style scoped>
.private-image { display:block; width:100%; height:100%; opacity:0; transition:opacity 420ms cubic-bezier(.22,1,.36,1); }
.private-image.loaded { opacity:1; }
.skeleton { background:linear-gradient(100deg, var(--raised, #ebeae5) 30%, var(--surface, #fff) 50%, var(--raised, #ebeae5) 70%); background-size:200% 100%; animation:shimmer 1.6s linear infinite; }
@keyframes shimmer { from { background-position:200% 0; } to { background-position:-200% 0; } }
@media (prefers-reduced-motion: reduce) { .skeleton { animation:none; } }
.private-image-placeholder { width:100%; height:100%; display:flex; align-items:center; justify-content:center; padding:12px; background:var(--canvas, #f4f3ef); color:var(--muted, #686b6f); font-size:12px; line-height:1.6; text-align:center; }
</style>
