<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { getPrefs, savePrefs, type Gender } from "../services/guide";
import { useSessionStore } from "../stores/session";
import { shouldAskGender } from "../utils/askGender";
import { toast } from "../utils/navigation";

// 首次使用不再先填四步表单：先给今日一搭，这里顺手问一句“平时更常穿男装还是女装”。点一下就保存，更多偏好以后在“今天穿什么”里再补。
withDefaults(defineProps<{ compact?: boolean }>(), { compact: false });
const emit = defineEmits<{ (event: "saved"): void }>();
const session = useSessionStore();
const prefsSet = ref<boolean | null>(null);
const dismissedAt = ref(0);
const saving = ref(false);
let request = 0;
const key = (id: string) => `chic.askgender.${id}`;
const options: Array<{ key: Gender; label: string }> = [{ key: "female", label: "女装" }, { key: "male", label: "男装" }, { key: "any", label: "都可以" }];

async function load() {
  const id = ++request;
  prefsSet.value = null;
  const user = session.user;
  if (!user) return;
  const stored = uni.getStorageSync(key(user.id));
  dismissedAt.value = typeof stored === "number" && Number.isFinite(stored) ? stored : 0;
  try { const prefs = await getPrefs(); if (id === request) prefsSet.value = prefs.set; } catch { if (id === request) prefsSet.value = null; }
}
watch(() => session.user?.id, () => { void load(); }, { immediate: true });

const show = computed(() => shouldAskGender({ signedIn: !!session.user, prefsSet: prefsSet.value, dismissedAt: dismissedAt.value, now: Date.now() }));
async function choose(gender: Gender) {
  if (saving.value) return;
  saving.value = true;
  try {
    await savePrefs({ scenes: [], styles: [], avoidColors: [], gender });
    prefsSet.value = true;
    toast(`已按${options.find((option) => option.key === gender)?.label ?? ""}重新挑了`);
    emit("saved");
  } catch (e) { toast(e instanceof Error ? e.message : "保存失败，请重试"); }
  finally { saving.value = false; }
}
function later() {
  const id = session.user?.id;
  if (!id) return;
  const now = Date.now();
  dismissedAt.value = now;
  uni.setStorageSync(key(id), now);
}
</script>

<template>
  <view v-if="show" class="ask" :class="{ compact }" role="region" aria-label="穿搭类型">
    <template v-if="!compact">
      <text class="ask-title">你平时更常穿？</text>
      <text class="ask-sub">点一下，上面的搭配会更贴近你。不选也能用。</text>
    </template>
    <view class="ask-row">
      <text v-if="compact" class="ask-label">我常穿</text>
      <button v-for="option in options" :key="option.key" class="ask-chip" :disabled="saving" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="choose(option.key)">{{ option.label }}</button>
      <button class="ask-later" @tap="later">先不用</button>
    </view>
  </view>
</template>

<style scoped>
.ask { margin-top:12px; padding:12px 16px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); }
.ask.compact { margin-top:12px; padding:10px 0 0; border:0; border-top:1px solid var(--line); border-radius:0; background:transparent; }
.ask.compact .ask-row { margin-top:0; }
.ask.compact .ask-chip { min-height:40px; line-height:38px; font-size:13px; }
.ask-label { flex:none; color:var(--muted); font-size:13px; line-height:40px; }
.ask-title { display:block; color:var(--ink); font-size:15px; line-height:22px; font-weight:500; }
.ask-sub { display:block; margin-top:2px; color:var(--muted); font-size:12px; line-height:18px; }
.ask-row { display:flex; align-items:center; gap:8px; margin-top:10px; }
.ask-chip { flex:1; width:auto; min-height:44px; margin:0; padding:0 8px; border:1px solid var(--line-strong); border-radius:var(--radius-sm); background:transparent; color:var(--ink); font-size:14px; line-height:42px; }
.ask-later { flex:none; width:auto; min-height:44px; margin:0; padding:0 4px; border:0; background:transparent; color:var(--muted); font-size:13px; line-height:44px; }
</style>
