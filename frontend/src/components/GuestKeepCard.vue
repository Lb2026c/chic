<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { getFacets } from "../services/wardrobe";
import { useSessionStore } from "../stores/session";
import { guestKeepLevel, guestKeepText, ownCount, snoozeFor } from "../utils/guestKeep";
import { switchTab } from "../utils/navigation";
import { track } from "../utils/track";

// 游客的衣橱只存在这台设备的登录状态里，久不打开会被清理。自己录到 5 件就提醒“登录保留”；
// 点“先不用”后隔几天再提醒（录得越多越勤）。示例衣物不算。
const props = defineProps<{ total: number | null }>();
const session = useSessionStore();
const own = ref<number | null>(null);
const snoozedUntil = ref(0);
let request = 0;
const key = (id: string) => `chic.guestkeep.snooze.${id}`;

function readSnooze() {
  const id = session.user?.id;
  const value = id ? uni.getStorageSync(key(id)) : 0;
  snoozedUntil.value = typeof value === "number" && Number.isFinite(value) ? value : 0;
}
async function load() {
  const id = ++request;
  if (!session.user?.isAnonymous || !props.total) { own.value = null; return; }
  readSnooze();
  try {
    const facets = await getFacets();
    if (id === request) own.value = ownCount(facets.total, facets.styles);
  } catch { if (id === request) own.value = null; }
}
watch(() => [props.total, session.user?.id, session.user?.isAnonymous] as const, () => { void load(); }, { immediate: true });

const level = computed(() => guestKeepLevel({ isGuest: !!session.user?.isAnonymous, own: own.value, snoozedUntil: snoozedUntil.value, now: Date.now() }));
const text = computed(() => (level.value === "none" || own.value === null ? null : guestKeepText(level.value, own.value)));
function later() {
  const id = session.user?.id;
  if (!id) return;
  const until = Date.now() + snoozeFor(level.value);
  snoozedUntil.value = until;
  uni.setStorageSync(key(id), until);
}
const keep = () => { track("guest_keep_tap", { level: level.value }); switchTab("pages/account/index"); };
</script>

<template>
  <view v-if="text" class="keep" :class="{ strong: level === 'strong' }" role="region" aria-label="登录保留衣橱">
    <text class="keep-title">{{ text.title }}</text>
    <text class="keep-body">{{ text.body }}</text>
    <view class="keep-actions">
      <button class="keep-main" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="keep">登录保留</button>
      <button class="keep-later" @tap="later">先不用</button>
    </view>
  </view>
</template>

<style scoped>
.keep { margin-top:12px; padding:14px 16px; border:1px solid var(--line-strong); border-radius:var(--radius-sm); background:var(--brand-soft); }
.keep.strong { border-color:var(--accent); background:var(--danger-soft); }
.keep-title { display:block; color:var(--ink); font-size:15px; line-height:22px; font-weight:600; }
.keep-body { display:block; margin-top:4px; color:var(--secondary); font-size:13px; line-height:20px; }
.keep-actions { display:flex; gap:8px; margin-top:12px; }
.keep-main,.keep-later { flex:1; width:auto; min-height:44px; margin:0; padding:0 12px; border-radius:var(--radius-sm); font-size:14px; line-height:42px; }
.keep-main { border:1px solid var(--ink); background:var(--ink); color:#fff; }
.keep-later { flex:none; border:0; background:transparent; color:var(--muted); }
</style>
