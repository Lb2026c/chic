<script setup lang="ts">
// 空状态：一个线条衣架 + 一句话 + 一个明确的下一步。线条用 view 画，不需要图片文件，深浅色都能用。
withDefaults(defineProps<{ title: string; hint?: string; action?: string; second?: string; art?: "hanger" | "calendar" | "box" }>(), { hint: "", action: "", second: "", art: "hanger" });
defineEmits<{ (event: "action"): void; (event: "second"): void }>();
</script>

<template>
  <view class="empty">
    <view class="art" aria-hidden="true">
      <template v-if="art === 'hanger'"><view class="hook" /><view class="bar" /><view class="arm l" /><view class="arm r" /></template>
      <template v-else-if="art === 'calendar'"><view class="cal"><view class="cal-top" /><view class="cal-dots"><view v-for="n in 6" :key="n" class="dot" /></view></view></template>
      <template v-else><view class="box"><view class="lid" /></view></template>
    </view>
    <text class="title">{{ title }}</text>
    <text v-if="hint" class="hint">{{ hint }}</text>
    <button v-if="action" class="fx-btn" @tap="$emit('action')">{{ action }}</button>
    <button v-if="second" class="fx-text-btn" @tap="$emit('second')">{{ second }}</button>
  </view>
</template>

<style scoped>
.empty { display:flex; flex-direction:column; align-items:center; gap:8px; padding:40px 16px 32px; text-align:center; }
.art { position:relative; width:96px; height:72px; margin-bottom:8px; }
.hook { position:absolute; left:50%; top:0; width:14px; height:14px; margin-left:-7px; border:2px solid var(--line-strong); border-bottom-color:transparent; border-radius:50%; }
.bar { position:absolute; left:50%; top:14px; width:2px; height:10px; margin-left:-1px; background:var(--line-strong); }
.arm { position:absolute; top:24px; width:48px; height:2px; background:var(--line-strong); transform-origin:left center; }
.arm.l { left:50%; transform:rotate(155deg); }
.arm.r { left:50%; transform:rotate(25deg); }
.cal { width:72px; height:64px; margin:4px auto 0; border:2px solid var(--line-strong); border-radius:8px; overflow:hidden; }
.cal-top { height:14px; background:var(--raised); border-bottom:2px solid var(--line-strong); }
.cal-dots { display:flex; flex-wrap:wrap; gap:8px; padding:8px 10px; }
.dot { width:8px; height:8px; border-radius:50%; background:var(--line); }
.box { position:relative; width:72px; height:48px; margin:16px auto 0; border:2px solid var(--line-strong); border-radius:4px 4px 8px 8px; }
.lid { position:absolute; left:-6px; right:-6px; top:-12px; height:12px; border:2px solid var(--line-strong); border-radius:4px; background:var(--canvas); }
.title { font-size:16px; line-height:24px; font-weight:500; color:var(--ink); }
.hint { max-width:260px; font-size:13px; line-height:20px; color:var(--muted); }
.empty .fx-btn { margin-top:12px; }
</style>
