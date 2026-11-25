<script setup lang="ts">
// 一枚小色点，跟在颜色文字前面。没有颜色时什么都不画。
defineProps<{ color?: string | null }>();
</script>

<template>
  <view v-if="color" class="color-dot" :style="{ backgroundColor: color }" aria-hidden="true" />
</template>

<style scoped>
.color-dot { display:inline-block; width:10px; height:10px; margin-right:6px; vertical-align:-1px; border-radius:50%; box-shadow:inset 0 0 0 1px rgba(21,23,26,.14); }
</style>
