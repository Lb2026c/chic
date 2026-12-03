<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { createGuide, getPrefs, type Gender, type GuideRequest } from "../services/guide";
import { logWear } from "../services/activity";
import { rateLook, suggestLooks, type StudioSuggestion } from "../services/studio";
import { defaultForecastDay, getForecast } from "../services/weather";
import { useSessionStore } from "../stores/session";
import { useBody } from "../composables/useBody";
import { dailyHeadline, dailyPick, dailyTitle, entryFromFormula, entryFromSuggestion, estimateNote, pickWardrobeFormulas, seasonTemperature, type DailyEntry } from "../utils/dailyLook";
import { loadDiary, localDate, saveDiaryEntry } from "../utils/diary";
import { swatchFromName } from "../utils/color";
import { go, toast } from "../utils/navigation";
import { useShowScore } from "../composables/useShowScore";
import { track } from "../utils/track";
import { sharePath } from "../utils/studioShare";
import ColorDot from "./ColorDot.vue";
import GenderAsk from "./GenderAsk.vue";
import Mannequin from "./Mannequin.vue";

// 今日一搭：不用输入，按今天的天气直接给一套，能换、能打分、能记下来。
// 登录后会优先用你衣橱里的衣服（有照片的直接贴在人台上），缺的位置用建议的颜色和款式顶上并标明；
// 没登录或衣橱里凑不出来，就用通用搭配。
const props = withDefaults(defineProps<{ refreshKey?: number }>(), { refreshKey: 0 });
const SCENE = "daily_commute";
const COUNT = 5;

const session = useSessionStore();
const { body } = useBody();
const { shown: scoreShown, toggle: toggleScore } = useShowScore();
const day = ref<"today" | "tomorrow">(defaultForecastDay());
const temperature = ref<number | null>(null);
// 天气没读到时按月份估一个气温（estimated = true），搭配才不会 12 月还给你配衬衫加板鞋
const estimated = ref(false);
const month = new Date().getMonth() + 1;
const list = ref<DailyEntry[]>([]);
const sceneCode = ref(SCENE);
const sceneName = ref("日常通勤");
const gender = ref<Gender>("any");
const shift = ref(0);
const loading = ref(true);
const error = ref("");
const recorded = ref(false);
const scores = ref<Record<string, { score: number; headline: string }>>({});
let request = 0;

const index = computed(() => dailyPick(list.value, localDate(), shift.value));
const current = computed<DailyEntry | null>(() => list.value[index.value] ?? null);
const source = computed(() => current.value?.source ?? "generic");
const title = computed(() => dailyTitle(temperature.value, day.value, source.value, estimated.value));
const note = computed(() => (estimated.value && temperature.value !== null ? estimateNote(temperature.value, month) : ""));
const score = computed(() => (current.value ? current.value.score ?? scores.value[current.value.id]?.score ?? null : null));
const headline = computed(() => (current.value ? (current.value.source === "wardrobe" ? current.value.headline : scores.value[current.value.id]?.headline || current.value.headline) : ""));
const canSwap = computed(() => list.value.length > 1);
// 还没有用到你的衣服时，把“不用录也能用、录了更像你”说在第一屏
const hint = computed(() => (current.value && current.value.source === "generic" ? "不用先录衣服也能用；录进来的衣服，会优先用在这里。" : ""));

async function readTemperature(): Promise<void> {
  try {
    const weather = await getForecast(day.value);
    if (weather.source !== "unavailable" && weather.tempMin != null && weather.tempMax != null) { temperature.value = Math.round((weather.tempMin + weather.tempMax) / 2); estimated.value = false; return; }
  } catch { /* 读不到天气就按月份估一个，下面处理 */ }
  temperature.value = seasonTemperature(month); estimated.value = true;
}
async function readPrefs(): Promise<{ gender: Gender; scene: string }> {
  if (!session.user) return { gender: "any", scene: SCENE };
  try { const prefs = await getPrefs(); return { gender: prefs.gender, scene: prefs.scenes[0] ?? SCENE }; } catch { return { gender: "any", scene: SCENE }; }
}
async function wardrobeEntries(scene: string): Promise<{ entries: DailyEntry[]; name: string } | null> {
  if (!session.user) return null;
  try {
    const query: GuideRequest = { sceneCode: scene, useWardrobe: true, ...(temperature.value === null ? {} : { temperature: temperature.value }) };
    const guide = await createGuide(query);
    if (guide.pool.wardrobe <= 0) return null;
    const entries = pickWardrobeFormulas(guide.formulas).map(entryFromFormula);
    return entries.length ? { entries, name: guide.scene.name } : null;
  } catch { return null; }
}
async function genericEntries(base: { gender: Gender; count: number; pieces: never[]; temperature?: number }, scene: string): Promise<StudioSuggestion[]> {
  try { return (await suggestLooks({ ...base, sceneCode: scene })).suggestions; }
  catch { return (await suggestLooks(base)).suggestions; } // 场合列表里没有这个场合时，不指定场合也能给
}
async function load() {
  const id = ++request;
  loading.value = true; error.value = "";
  try {
    await session.restore();
    const [prefs] = await Promise.all([readPrefs(), readTemperature()]);
    if (id !== request) return;
    gender.value = prefs.gender; sceneCode.value = prefs.scene;
    const base = { gender: prefs.gender, pieces: [] as never[], count: COUNT, ...(temperature.value === null ? {} : { temperature: temperature.value }) };
    const [mine, generic] = await Promise.all([wardrobeEntries(prefs.scene), genericEntries(base, SCENE).catch(() => [] as StudioSuggestion[])]);
    if (id !== request) return;
    const merged = [...(mine?.entries ?? []), ...generic.map(entryFromSuggestion)];
    if (!merged.length) throw new Error("暂时挑不出来，请重试");
    list.value = merged; shift.value = 0; scores.value = {};
    sceneName.value = mine?.name ?? "日常通勤";
    syncRecorded();
    track("daily_shown", { source: mine ? "wardrobe" : "generic" });
  } catch (e) { if (id === request) { list.value = []; error.value = e instanceof Error ? e.message : "暂时挑不出来，请重试"; } }
  finally { if (id === request) loading.value = false; }
}
watch(() => props.refreshKey, () => { void load(); }, { immediate: true });
// 第一次加载本来就会等登录状态恢复，用户 id 从无到有时不用再来一遍（否则卡片会闪一下，“换一套”还会短暂变灰）
watch(() => session.user?.id, (now, before) => { if (loading.value && !before) return; void load(); });

// 衣橱里的搭配没有现成的分数：显示时按需向服务端要一次，要到了就记住
const asked = new Set<string>();
async function ensureScore(entry: DailyEntry | null) {
  if (!entry || entry.score !== null || scores.value[entry.id] || asked.has(entry.id)) return;
  asked.add(entry.id);
  const mine = request;
  try {
    const data = await rateLook({ gender: gender.value, pieces: entry.pieces, ...(entry.source === "wardrobe" ? { sceneCode: sceneCode.value } : {}), ...(temperature.value === null ? {} : { temperature: temperature.value }) } as Parameters<typeof rateLook>[0]);
    if (mine === request) scores.value = { ...scores.value, [entry.id]: { score: data.score, headline: dailyHeadline({ rating: data }) } };
  } catch { asked.delete(entry.id); /* 没有分数也能用 */ }
}
watch(current, (entry) => { void ensureScore(entry); }, { immediate: true });

function syncRecorded() {
  const today = loadDiary(session.user?.id ?? "").find((entry) => entry.date === localDate());
  recorded.value = !!today && !!current.value && JSON.stringify(today.pieces) === JSON.stringify(current.value.pieces);
}
function swap() { if (!canSwap.value) return; shift.value++; syncRecorded(); }
async function record() {
  const entry = current.value;
  if (!entry) return;
  saveDiaryEntry(session.user?.id ?? "", { date: localDate(), score: score.value ?? 0, headline: headline.value, scene: entry.source === "wardrobe" ? sceneName.value : "日常通勤", pieces: entry.pieces });
  recorded.value = true;
  track("daily_worn", { source: entry.source });
  // 用到了衣橱里的衣服：同时记一次“穿了”，衣物的穿着次数和日历才会更新（同一天同一套服务端不会重复算）
  if (entry.itemIds.length && session.user) {
    try { await logWear({ itemIds: entry.itemIds, sceneCode: sceneCode.value, ...(temperature.value === null ? {} : { temperature: temperature.value }) }); toast("已记到今天，衣物穿着次数也更新了"); return; }
    catch { toast("已记到今天的日记，衣橱的穿着记录没有成功，可以稍后在衣物里补记"); return; }
  }
  toast("已记到今天");
}
const rate = () => { if (current.value) go(sharePath(current.value.look, sceneCode.value)); };
</script>

<template>
  <view class="daily" role="region" aria-label="今日一搭">
    <view class="daily-head">
      <text class="daily-title">{{ title }}</text>
      <button v-if="canSwap" class="daily-swap" @tap="swap">换一套</button>
    </view>

    <text v-if="note" class="daily-estimate">{{ note }}</text>

    <view v-if="loading && !current" class="daily-note" role="status">正在挑…</view>
    <view v-else-if="error" class="daily-error"><text class="daily-note" role="alert">{{ error }}</text><button class="daily-link" @tap="load">重试</button></view>
    <template v-else-if="current">
      <view class="daily-body">
        <view class="daily-fig"><Mannequin :look="current.look" :body="body" :width="124" :ruler="false" /></view>
        <view class="daily-info">
          <view v-for="entry in current.names" :key="entry.key" class="daily-piece">
            <ColorDot :color="swatchFromName(entry.color)" /><text class="daily-name">{{ entry.text }}</text>
            <text v-if="current.source === 'wardrobe'" class="daily-tag" :class="{ own: entry.owned }">{{ entry.owned ? '你的' : '建议' }}</text>
          </view>
          <text class="daily-note">{{ headline }}</text>
          <view v-if="score !== null" class="daily-scoreline">
            <text v-if="scoreShown" class="daily-score">{{ score }} 分</text>
            <button class="daily-link inline" @tap="toggleScore">{{ scoreShown ? '收起分数' : '看分数' }}</button>
          </view>
        </view>
      </view>
      <view class="daily-actions">
        <button class="daily-primary" :disabled="recorded" @tap="record">{{ recorded ? '今天已记录' : '就穿这套' }}</button>
        <button class="daily-secondary" @tap="rate">调一调</button>
      </view>
      <text v-if="hint" class="daily-hint">{{ hint }}</text>
      <GenderAsk compact @saved="load" />
    </template>
  </view>
</template>

<style scoped>
.daily { margin-top:12px; padding:14px 16px; border:1px solid var(--line-strong); border-radius:var(--radius-sm); background:var(--surface); }
.daily-head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.daily-title { color:var(--ink); font-size:15px; line-height:22px; font-weight:500; }
.daily-swap,.daily-link { min-height:44px; margin:-8px -8px -8px 0; padding:0 8px; border:0; background:transparent; color:var(--secondary); font-size:13px; line-height:44px; }
.daily-body { display:flex; align-items:center; gap:14px; margin-top:8px; }
.daily-fig { flex:none; width:124px; padding:8px 0 4px; border-radius:var(--radius-sm); background:var(--canvas); }
.daily-estimate { display:block; margin-top:2px; color:var(--muted); font-size:12px; line-height:18px; }
.daily-info { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; }
.daily-piece { display:flex; align-items:center; gap:8px; min-width:0; }
.daily-name { color:var(--ink); font-size:14px; line-height:20px; overflow-wrap:anywhere; }
.daily-tag { flex:none; padding:0 6px; border:1px solid var(--line-strong); border-radius:4px; color:var(--muted); font-size:12px; line-height:16px; }
.daily-tag.own { border-color:var(--ink); color:var(--ink); }
.daily-scoreline { display:flex; align-items:center; gap:8px; margin-top:2px; }
.daily-link.inline { margin:0; padding:0; min-height:44px; text-decoration:underline; }
.daily-hint { display:block; margin-top:10px; color:var(--muted); font-size:12px; line-height:18px; }
.daily-score { margin-top:0; color:var(--ink); font-family:var(--display-font); font-size:22px; line-height:28px; }
.daily-note { color:var(--muted); font-size:12px; line-height:18px; }
.daily-error { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.daily-actions { display:flex; gap:8px; margin-top:12px; }
.daily-primary,.daily-secondary { flex:1; min-height:44px; margin:0; padding:0 12px; border-radius:var(--radius-sm); font-size:14px; line-height:42px; }
.daily-primary { border:1px solid var(--ink); background:var(--ink); color:#fff; }
.daily-primary[disabled] { border-color:var(--line-strong); background:transparent; color:var(--muted); }
.daily-secondary { border:1px solid var(--line-strong); background:transparent; color:var(--ink); }
</style>
