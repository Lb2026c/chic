<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { deleteWear, getCalendar, type CalendarData } from "../../services/calendar";
import { toast } from "../../utils/navigation";
import EmptyState from "../EmptyState.vue";
import ItemThumb from "../ItemThumb.vue";
import Skeleton from "../Skeleton.vue";

const data = ref<CalendarData | null>(null);
const month = ref("");
const selected = ref("");
const loading = ref(true);
const busy = ref(false);
const error = ref("");
let request = 0;

const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
const feelText: Record<string, string> = { "-1": "觉得冷", "0": "刚好", "1": "觉得热" };

const title = computed(() => {
  const [year, value] = (month.value || "0000-00").split("-");
  return `${year}年${Number(value)}月`;
});
const cells = computed(() => {
  if (!data.value) return [];
  const blanks = Array.from({ length: data.value.firstWeekday }, (_, index) => ({ key: `b${index}`, day: 0, date: "" }));
  const days = Array.from({ length: data.value.daysInMonth }, (_, index) => {
    const day = index + 1;
    return { key: `d${day}`, day, date: `${data.value?.month}-${String(day).padStart(2, "0")}` };
  });
  return [...blanks, ...days];
});
const byDate = computed(() => new Map((data.value?.days ?? []).map((entry) => [entry.date, entry.logs])));
const detail = computed(() => (selected.value ? byDate.value.get(selected.value) ?? [] : []));
const isCurrent = computed(() => !!data.value && month.value === data.value.today.slice(0, 7));
const isFuture = computed(() => !!data.value && month.value > data.value.today.slice(0, 7));
const dayLabel = computed(() => {
  if (!selected.value) return "";
  if (data.value && selected.value === data.value.today) return "今天";
  const [, m, d] = selected.value.split("-");
  return `${Number(m)}月${Number(d)}日`;
});
const summary = computed(() => {
  const stats = data.value?.stats;
  if (!stats) return "";
  if (!stats.daysLogged) return isFuture.value ? "" : "这个月还没有记录。";
  const range = isCurrent.value ? `已过 ${stats.elapsedDays} 天，` : "";
  return `${range}${stats.daysLogged} 天记录了穿搭`;
});
function shift(delta: number) {
  if (!month.value) return;
  const [year, value] = month.value.split("-").map(Number) as [number, number];
  const next = new Date(Date.UTC(year, value - 1 + delta, 1));
  void load(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`);
}
async function load(target?: string) {
  const id = ++request;
  busy.value = true; error.value = "";
  try {
    const result = await getCalendar(target);
    if (id !== request) return;
    data.value = result; month.value = result.month;
    // 打开时默认选中今天；换月后选中该月最后一次记录
    if (result.month === result.today.slice(0, 7)) selected.value = result.today;
    else selected.value = result.days.at(-1)?.date ?? "";
  } catch (e) { if (id === request) error.value = e instanceof Error ? e.message : "读取失败，请重试"; }
  finally { if (id === request) { busy.value = false; loading.value = false; } }
}
onMounted(() => { void load(); });

function names(ids: number[]) { return ids.map((id) => data.value?.items[String(id)]?.name ?? "已归档的衣物").join("、"); }
function pick(date: string) { if (date) selected.value = date; }
async function remove(id: number) {
  if (busy.value) return;
  const confirmed = await new Promise<boolean>((resolve) => uni.showModal({ title: "删除这条记录", content: "衣物的穿着次数也会相应减 1。", success: (r) => resolve(r.confirm), fail: () => resolve(false) }));
  if (!confirmed) return;
  busy.value = true;
  try { await deleteWear(id); toast("已删除"); await load(month.value); }
  catch (e) { toast(e instanceof Error ? e.message : "删除失败"); busy.value = false; }
}
</script>

<template>
  <view>
    <Skeleton v-if="loading" kind="lines" :count="6" />
    <view v-else-if="error && !data" class="fx-empty"><text>{{ error }}</text><button class="fx-btn small" @tap="load()">重试</button></view>
    <template v-else-if="data">
      <view class="nav">
        <button class="arrow" :disabled="busy" aria-label="上个月" @tap="shift(-1)">‹</button>
        <text class="month">{{ title }}</text>
        <button class="arrow" :disabled="busy || isCurrent" aria-label="下个月" @tap="shift(1)">›</button>
      </view>
      <text v-if="error" class="fx-error" role="alert">{{ error }}</text>
      <text v-if="summary" class="fx-note summary">{{ summary }}</text>

      <view class="head"><text v-for="w in weekdays" :key="w" class="wd">{{ w }}</text></view>
      <view class="grid" :class="{ loading: busy }">
        <view v-for="cell in cells" :key="cell.key" class="cell" :class="{ blank: !cell.day, on: cell.date === selected, today: cell.date === data.today, logged: byDate.has(cell.date) }" @tap="pick(cell.date)">
          <text v-if="cell.day" class="num">{{ cell.day }}</text>
          <view v-if="cell.day && byDate.has(cell.date)" class="mark" />
        </view>
      </view>

      <view v-if="data.stats.daysLogged" class="stats">
        <view v-if="isCurrent && data.stats.streak >= 2" class="stat"><text class="stat-n">{{ data.stats.streak }}</text><text class="stat-l">天连续记录</text></view>
        <view v-if="data.stats.topItem" class="stat"><text class="stat-n">{{ data.stats.topItem.count }}</text><text class="stat-l">次 · {{ data.stats.topItem.name }}穿得最多</text></view>
        <view v-if="data.stats.topOutfit" class="stat"><text class="stat-n">{{ data.stats.topOutfit.count }}</text><text class="stat-l">次 · 搭配“{{ data.stats.topOutfit.name }}”</text></view>
      </view>

      <view v-if="selected" class="day">
        <text class="fx-title">{{ dayLabel }}</text>
        <EmptyState v-if="!detail.length" art="calendar" :title="selected > data.today ? '还没到这一天' : '这天没有记录'" :hint="selected > data.today ? '' : '在“我的搭配”里点“今天穿这套”，就会出现在这里。'" />
        <view v-for="log in detail" :key="log.id" class="log">
          <view class="thumbs">
            <ItemThumb v-for="id in log.itemIds.slice(0, 4)" :key="id" :item="data.items[String(id)] ?? {}" :width="44" />
          </view>
          <view class="log-copy">
            <text class="log-name">{{ log.outfitName || names(log.itemIds) }}</text>
            <text class="fx-note">{{ [log.temperature != null ? `${Math.round(log.temperature)}°` : '', log.feel != null ? feelText[String(log.feel)] : ''].filter(Boolean).join(' · ') || names(log.itemIds) }}</text>
          </view>
          <button class="fx-text-btn" :disabled="busy" @tap="remove(log.id)">删除</button>
        </view>
      </view>
    </template>
  </view>
</template>

<style scoped>
.nav { display:flex; align-items:center; justify-content:space-between; }
.month { font-size:17px; font-weight:600; letter-spacing:-.01em; }
.arrow { width:44px; height:44px; min-height:44px; margin:0; padding:0; border:0; border-radius:50%; background:transparent; color:var(--ink); font-size:24px; line-height:44px; }
.summary { margin-bottom:12px; }
.head { display:grid; grid-template-columns:repeat(7, 1fr); padding:4px 0; }
.wd { text-align:center; font-size:12px; color:var(--muted); }
.grid { display:grid; grid-template-columns:repeat(7, 1fr); transition:opacity 200ms var(--ease-out); }
.grid.loading { opacity:.5; }
.cell { position:relative; display:flex; flex-direction:column; align-items:center; justify-content:center; height:48px; border-radius:8px; }
.cell.blank { pointer-events:none; }
.num { font-size:15px; line-height:20px; color:var(--secondary); }
.cell.today .num { color:var(--accent); font-weight:600; }
.cell.logged .num { color:var(--ink); }
.cell.on { background:var(--ink); }
.cell.on .num { color:var(--surface); }
.mark { width:5px; height:5px; margin-top:3px; border-radius:50%; background:var(--accent); }
.cell.on .mark { background:var(--surface); }
.stats { display:flex; flex-direction:column; gap:6px; margin-top:20px; padding:14px 0; border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
.stat { display:flex; align-items:baseline; gap:8px; }
.stat-n { min-width:28px; font-family:var(--display-font); font-size:24px; line-height:30px; font-weight:500; }
.stat-l { font-size:14px; color:var(--secondary); overflow-wrap:anywhere; }
.day { margin-top:24px; }
.log { display:flex; align-items:center; gap:12px; padding:12px 0; border-bottom:1px solid var(--line); }
.thumbs { display:flex; flex:none; gap:4px; }
.log-copy { min-width:0; flex:1; }
.log-name { display:block; font-size:15px; line-height:22px; font-weight:500; overflow-wrap:anywhere; }
</style>
