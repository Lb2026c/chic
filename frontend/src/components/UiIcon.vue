<script setup lang="ts">
defineProps<{
  name: "account" | "arrow" | "arrow-light" | "camera" | "chevron" | "commute" | "outfits" | "plus" | "plus-light" | "refresh" | "scenes" | "search" | "social" | "wardrobe" | "weather" | "work";
}>();
</script>

<template>
  <image class="ui-icon" :src="`/static/icons/${name}.png`" mode="aspectFit" aria-hidden="true" />
</template>

<style scoped>
.ui-icon {
  display: block;
  flex: 0 0 auto;
  width: var(--icon-size, 20px);
  height: var(--icon-size, 20px);
  pointer-events: none;
}
</style>
