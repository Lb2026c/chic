<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { Scene } from "../../types/api";
import { createPlan, listPlans, removePlan, type Plan } from "../../services/activity";
import { listScenes } from "../../services/scenes";
import { go, toast } from "../../utils/navigation";

const plans = ref<Plan[]>([]);
const scenes = ref<Scene[]>([]);
const loading = ref(true);
const busy = ref(false);
const error = ref("");

function localDate(offset = 0): string {
  const value = new Date(Date.now() + offset * 86_400_000);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}
const date = ref(localDate(1));
const title = ref("");
const sceneIndex = ref(-1);
const sceneNames = computed(() => ["不指定场合", ...scenes.value.map((scene) => scene.name)]);
const sceneLabel = computed(() => (sceneIndex.value < 0 ? "不指定场合" : scenes.value[sceneIndex.value]?.name ?? "不指定场合"));
const sceneName = (code: string | null) => scenes.value.find((scene) => scene.code === code)?.name ?? "";
const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function label(value: string): string {
  if (value === localDate(0)) return "今天";
  if (value === localDate(1)) return "明天";
  if (value === localDate(2)) return "后天";
  const parsed = new Date(`${value}T00:00:00`);
  return `${parsed.getMonth() + 1}月${parsed.getDate()}日 ${weekdays[parsed.getDay()]}`;
}

async function load() {
  try {
    const [list, all] = await Promise.all([listPlans(localDate(0), localDate(60)), scenes.value.length ? Promise.resolve(scenes.value) : listScenes().catch(() => [] as Scene[])]);
    plans.value = list; scenes.value = all; error.value = "";
  } catch (e) { error.value = e instanceof Error ? e.message : "读取失败，请重试"; }
  finally { loading.value = false; }
}
onMounted(load);
function retry() { loading.value = true; error.value = ""; void load(); }

async function add() {
  const text = title.value.trim();
  if (!text || busy.value) { if (!text) toast("先写一下是什么场合"); return; }
  busy.value = true;
  try {
    await createPlan({ date: date.value, title: text, ...(sceneIndex.value >= 0 ? { sceneCode: scenes.value[sceneIndex.value]?.code } : {}) });
    title.value = ""; sceneIndex.value = -1;
    await load();
  } catch (e) { toast(e instanceof Error ? e.message : "添加失败"); }
  finally { busy.value = false; }
}
async function remove(plan: Plan) {
  if (busy.value) return;
  busy.value = true;
  try { await removePlan(plan.id); await load(); }
  catch (e) { toast(e instanceof Error ? e.message : "删除失败"); }
  finally { busy.value = false; }
}
function choose(plan: Plan) { go(plan.sceneCode ? `pages/recommendations/index?code=${encodeURIComponent(plan.sceneCode)}` : "pages/scenes/index"); }
</script>

<template>
  <view>
    <text class="fx-note lead">把要去的场合记下来，前一天首页会提醒你，并直接带你去选搭配。</text>
    <view class="form">
      <picker mode="date" :value="date" :start="localDate(0)" @change="date = $event.detail.value">
        <view class="field"><text class="field-label">日期</text><text class="field-value">{{ label(date) }}</text></view>
      </picker>
      <input v-model="title" class="fx-input" placeholder="例如：客户会议、朋友婚礼" maxlength="40" confirm-type="done" @confirm="add" />
      <picker :range="sceneNames" :value="sceneIndex + 1" @change="sceneIndex = Number($event.detail.value) - 1">
        <view class="field"><text class="field-label">场合</text><text class="field-value">{{ sceneLabel }}</text></view>
      </picker>
      <button class="fx-btn block" :disabled="busy" @tap="add">{{ busy ? '请稍候…' : '添加日程' }}</button>
    </view>

    <view class="fx-section">
      <text class="fx-title">接下来</text>
      <view v-if="loading" class="fx-note" role="status">正在读取…</view>
      <view v-else-if="error" class="fx-empty"><text class="fx-error" role="alert">{{ error }}</text><button class="fx-btn small" @tap="retry">重试</button></view>
      <view v-else-if="!plans.length" class="fx-empty"><text>还没有日程。</text></view>
      <view v-else class="fx-list">
        <view v-for="plan in plans" :key="plan.id" class="fx-row">
          <text class="when">{{ label(plan.planDate) }}</text>
          <view class="what"><text class="what-title">{{ plan.title }}</text><text v-if="sceneName(plan.sceneCode)" class="fx-note">{{ sceneName(plan.sceneCode) }}</text></view>
          <button class="fx-btn ghost small" @tap="choose(plan)">选搭配</button>
          <button class="fx-text-btn" :disabled="busy" @tap="remove(plan)">删除</button>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.lead { margin-top:0; }
.form { display:flex; flex-direction:column; gap:12px; margin-top:20px; }
.field { display:flex; align-items:center; justify-content:space-between; gap:12px; height:44px; padding:0 12px; border:1px solid var(--line-strong); border-radius:var(--radius-sm); background:var(--surface); }
.field-label { color:var(--muted); font-size:14px; }
.field-value { font-size:15px; }
.when { flex:none; width:84px; font-size:14px; color:var(--secondary); }
.what { min-width:0; flex:1; }
.what-title { display:block; font-size:15px; line-height:22px; font-weight:500; overflow-wrap:anywhere; }
</style>
