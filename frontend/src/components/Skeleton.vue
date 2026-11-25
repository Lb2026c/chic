<script setup lang="ts">
// 加载占位：形状和真实内容一致，代替「正在读取…」的文字。
// kind：grid（衣物网格）、list（带缩略图的行）、lines（几行文字）
withDefaults(defineProps<{ kind?: "grid" | "list" | "lines"; count?: number }>(), { kind: "list", count: 4 });
</script>

<template>
  <view class="sk" role="status" aria-label="正在载入">
    <view v-if="kind === 'grid'" class="grid">
      <view v-for="n in count" :key="n" class="cell"><view class="img shimmer" /><view class="line shimmer w70" /><view class="line shimmer w40" /></view>
    </view>
    <view v-else-if="kind === 'list'" class="rows">
      <view v-for="n in count" :key="n" class="row"><view class="thumb shimmer" /><view class="copy"><view class="line shimmer w60" /><view class="line shimmer w40" /></view></view>
    </view>
    <view v-else class="rows">
      <view v-for="n in count" :key="n" class="line shimmer tall" :class="n % 3 === 0 ? 'w50' : 'w90'" />
    </view>
  </view>
</template>

<style scoped>
.shimmer { background:linear-gradient(100deg, var(--raised, #ebeae5) 30%, var(--surface, #fff) 50%, var(--raised, #ebeae5) 70%); background-size:200% 100%; animation:shimmer 1.6s linear infinite; }
.grid { display:grid; grid-template-columns:repeat(2, 1fr); gap:16px 12px; }
.img { width:100%; aspect-ratio:4 / 5; border-radius:8px; }
.cell .line { margin-top:8px; }
.rows { display:flex; flex-direction:column; gap:12px; }
.row { display:flex; align-items:center; gap:12px; padding:8px 0; }
.thumb { flex:none; width:48px; height:60px; border-radius:6px; }
.copy { flex:1; }
.copy .line + .line { margin-top:8px; }
.line { height:12px; border-radius:4px; }
.line.tall { height:16px; }
.w90 { width:90%; } .w70 { width:70%; } .w60 { width:60%; } .w50 { width:50%; } .w40 { width:40%; }
@keyframes shimmer { from { background-position:200% 0; } to { background-position:-200% 0; } }
@media (prefers-reduced-motion: reduce) { .shimmer { animation:none; } }
</style>
