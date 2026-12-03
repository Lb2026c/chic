<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { getReminder, type ReminderState } from "../services/reminder";
import { useSessionStore } from "../stores/session";
import { switchTab } from "../utils/navigation";

// 首页的一行小提示：能收提醒（后端配好了、用微信登录了）但还没开，就问一句。点“先不用”后一周不再问。
// 收不到的人（没配、没绑微信）不显示，不拿他们做不到的事去打扰。
const props = defineProps<{ total: number | null }>();
const session = useSessionStore();
const state = ref<ReminderState | null>(null);
const snoozedUntil = ref(0);
const WEEK = 7 * 86_400_000;
let request = 0;
const key = (id: string) => `chic.reminder.nudge.${id}`;

async function load() {
  const id = ++request;
  state.value = null;
  const user = session.user;
  if (!user || !props.total) return;
  const stored = uni.getStorageSync(key(user.id));
  snoozedUntil.value = typeof stored === "number" && Number.isFinite(stored) ? stored : 0;
  try { const next = await getReminder(); if (id === request) state.value = next; } catch { if (id === request) state.value = null; }
}
watch(() => [session.user?.id, props.total] as const, () => { void load(); }, { immediate: true });

const show = computed(() => !!state.value && state.value.configured && state.value.bound && !state.value.enabled && Date.now() >= snoozedUntil.value);
function later() {
  const id = session.user?.id;
  if (!id) return;
  const until = Date.now() + WEEK;
  snoozedUntil.value = until;
  uni.setStorageSync(key(id), until);
}
const open = () => switchTab("pages/account/index");
</script>

<template>
  <view v-if="show" class="nudge" role="region" aria-label="早晨提醒">
    <view class="nudge-copy"><text class="nudge-title">每天早上收到今天的穿搭</text><text class="nudge-sub">开一次提醒，不用想起来再打开</text></view>
    <button class="nudge-main" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="open">去开启</button>
    <button class="nudge-later" aria-label="一周内不再提示" @tap="later">先不用</button>
  </view>
</template>

<style scoped>
.nudge { display:flex; align-items:center; gap:8px; margin-top:12px; padding:10px 8px 10px 16px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); }
.nudge-copy { flex:1; min-width:0; }
.nudge-title { display:block; color:var(--ink); font-size:14px; line-height:20px; font-weight:500; }
.nudge-sub { display:block; color:var(--muted); font-size:12px; line-height:18px; }
.nudge-main { flex:none; width:auto; min-height:40px; margin:0; padding:0 14px; border:1px solid var(--ink); border-radius:var(--radius-sm); background:transparent; color:var(--ink); font-size:13px; line-height:38px; }
.nudge-later { flex:none; width:auto; min-height:40px; margin:0; padding:0 8px; border:0; background:transparent; color:var(--muted); font-size:12px; line-height:40px; }
</style>
