<script setup lang="ts">
import { offlineState } from "../services/offline";
defineEmits<{ (event: "retry"): void }>();
</script>

<template>
  <view v-if="offlineState" class="offline" role="status">
    <text class="offline-text">现在连不上服务，显示的是上次的内容。</text>
    <button class="offline-retry" @tap="$emit('retry')">重试</button>
  </view>
</template>

<style scoped>
.offline { display:flex; align-items:center; justify-content:space-between; gap:12px; margin:0 0 16px; padding:10px 12px; border:1px solid var(--line-strong); border-radius:var(--radius-sm); background:var(--surface); animation:rise 280ms var(--ease-out) backwards; }
.offline-text { min-width:0; flex:1; font-size:13px; line-height:20px; color:var(--secondary); }
.offline-retry { flex:none; width:auto; min-height:32px; margin:0; padding:0 12px; border:1px solid var(--ink); border-radius:var(--radius-sm); background:transparent; color:var(--ink); font-size:13px; line-height:30px; }
</style>
