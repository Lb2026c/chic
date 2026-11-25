<script setup lang="ts">
import { computed } from "vue";
import { validColors } from "../utils/color";

// 一排色样，像布样册里挂着的小布块。只表示这个场合常用的配色，旁边的文字才是内容。
const props = defineProps<{ colors?: readonly string[] | null }>();
const list = computed(() => validColors(props.colors));
</script>

<template>
  <view v-if="list.length" class="swatch-strip" aria-hidden="true">
    <view v-for="(color, index) in list" :key="`${color}-${index}`" class="swatch" :style="{ backgroundColor: color }" />
  </view>
</template>

<style scoped>
.swatch-strip { display:flex; align-items:center; gap:4px; }
.swatch { width:20px; height:12px; border-radius:4px; box-shadow:inset 0 0 0 1px rgba(21,23,26,.12); }
</style>
