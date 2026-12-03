<script setup lang="ts">
// “我的体型”这一行：显示当前的身高体重，点开设置；设置后给几句和这身搭配有关的小建议。
import { computed, ref } from "vue";
import { useBody } from "../composables/useBody";
import { track } from "../utils/track";
import { bodyTips, lookTips, summaryOf, type BodyProfile } from "../utils/bodyProfile";
import type { Look } from "../utils/mannequin";
import BodySheet from "./BodySheet.vue";
import UiIcon from "./UiIcon.vue";

const props = defineProps<{ look?: Look; onlyLook?: boolean }>();
const { body, save, clear } = useBody();
const open = ref(false);
const tips = computed(() => {
  if (!body.value) return [];
  const forLook = lookTips(props.look ?? {}, body.value);
  return (props.onlyLook ? forLook : [...forLook, ...bodyTips(body.value)]).slice(0, 3);
});
function onSave(value: BodyProfile) { save(value); track("figure_body_saved"); open.value = false; }
function onClear() { clear(); open.value = false; }
</script>

<template>
  <view class="body-bar">
    <button class="row" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" aria-haspopup="dialog" @tap="open = true">
      <text class="label">我的体型</text>
      <text class="value" :class="{ none: !body }">{{ body ? summaryOf(body) : '设置身高体重，人台按你的身材变化' }}</text>
      <UiIcon name="chevron" class="chevron" />
    </button>
    <view v-if="tips.length" class="tips"><text v-for="text in tips" :key="text" class="tip">{{ text }}</text></view>
    <BodySheet :open="open" :model-value="body" :look="look" @close="open = false" @save="onSave" @clear="onClear" />
  </view>
</template>

<style scoped>
.body-bar { margin-top:12px; }
.row { display:flex; align-items:center; gap:12px; width:100%; min-height:48px; margin:0; padding:0; border:0; border-bottom:1px solid var(--line); border-radius:0; background:transparent; color:var(--ink); text-align:left; line-height:24px; }
.label { flex:none; color:var(--secondary); font-size:14px; }
.value { flex:1; min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; text-align:right; font-size:15px; font-variant-numeric:tabular-nums; }
.value.none { color:var(--muted); font-size:13px; }
.chevron { --icon-size:16px; opacity:.6; }
.tips { padding:8px 0 0; }
.tip { display:block; margin-bottom:4px; color:var(--secondary); font-size:13px; line-height:20px; }
</style>
