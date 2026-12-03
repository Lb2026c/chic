<script setup lang="ts">
import { onLoad, onShow } from "@dcloudio/uni-app";
import { computed, ref, watch } from "vue";
import type { ClothingItem, Recommendation, RecommendationResult, Scene, Weather } from "../../types/api";
import { getScene } from "../../services/scenes";
import { defaultForecastDay, getForecast } from "../../services/weather";
import { createRecommendations } from "../../services/recommendations";
import { saveOutfit } from "../../services/outfits";
import { logWear } from "../../services/activity";
import { getItem } from "../../services/wardrobe";
import PrivateImage from "../../components/PrivateImage.vue";
import { go, switchTab, toast } from "../../utils/navigation";
import { useSessionStore } from "../../stores/session";
import UiIcon from "../../components/UiIcon.vue";
import TryOn from "../../components/TryOn.vue";

const session = useSessionStore();
const code = ref("");
const scene = ref<Scene | null>(null);
const forecast = ref<Weather | null>(null);
const temperature = ref("");
const temperatureSource = ref<"manual" | "draft" | "forecast">("manual");
const forecastDay = ref<"today" | "tomorrow">(defaultForecastDay());
// 拿到实时预报时，温度全自动，不让用户填；只有读不到天气才出现手动输入框
const autoTemperature = computed(() => forecast.value?.source === "live" && temperatureSource.value === "forecast");
const answers = ref<Record<string, string>>({});
const submittedSnapshot = ref<{ temperature?: number; answers: Record<string, string> } | null>(null);
const replacementCandidates = ref<Recommendation[]>([]);
const replacementTarget = ref<number | null>(null);
const replacementBaseIndex = ref(0);
const preferencesOpen = ref(false);
const result = ref<RecommendationResult | null>(null);
const selected = ref(0);
const busy = ref(false);
const saving = ref(false);
const error = ref("");
const refreshAfterWardrobe = ref(false);
const savedKeys = ref<string[]>([]);
const resultItems = ref<Record<number, ClothingItem>>({});
const draftKey = "chic.sceneDraft";
const draftLifetime = 24 * 60 * 60 * 1000;
let hydrating = false;
let lastDraftAt = 0;
let ownerVersion = 0;
let requestVersion = 0;
let temperatureEditVersion = 0;
const categoryNames: Record<string, string> = { top: "上装", bottom: "下装", dress: "连衣裙", outerwear: "外套", shoes: "鞋", bag: "包", accessory: "配饰" };
const current = computed(() => result.value?.recommendations[selected.value] ?? null);
// 推荐里的每件衣物：优先用读到的衣物详情（有款式和颜色），读不到就用名称凑一个
const tryOnItems = computed(() => (current.value?.items ?? []).filter((slot) => slot.itemId != null).map((slot) => {
  const item = slot.itemId == null ? undefined : resultItems.value[slot.itemId];
  return { category: slot.category, subCategory: item?.subCategory ?? slot.name ?? null, colorName: item?.colorName ?? slot.name ?? null, name: slot.name ?? null, imageUrl: item?.imageUrl ?? null, thumbUrl: item?.thumbUrl ?? null };
}));
const ownedItems = computed(() => current.value?.items.filter((item) => item.itemId != null) ?? []);
const explanations = computed(() => (current.value?.reasons ?? []).filter(reason => !/#[0-9a-f]{3,8}/i.test(reason)));
const canSave = computed(() => !!current.value?.itemIds.length && current.value.canSave !== false && !current.value.missingCategories.length && current.value.items.every(item => item.itemId != null));
function outfitKey(item: Recommendation) { return `${session.user?.id}:${scene.value?.id}:${[...item.itemIds].sort((a, b) => a - b).join(",")}`; }
const isSaved = computed(() => !!current.value && savedKeys.value.includes(outfitKey(current.value)));
function openGuide() { if (scene.value) go(`pages/guide/index?scene=${encodeURIComponent(scene.value.code)}`); }
const missingNames = computed(() => current.value?.missingCategories.map(category => categoryNames[category] || "其他单品").join("、") ?? "");
const weatherStatus = computed(() => {
  const w = forecast.value;
  if (autoTemperature.value && w && w.tempMin != null && w.tempMax != null) {
    const detail = [w.city, w.text].filter(Boolean).join(" · ");
    return `按${forecastDay.value === "today" ? "今天" : "明天"}的天气推荐：${detail} ${w.tempMin}–${w.tempMax}°`;
  }
  const detail = w ? `${w.city} · ${w.date}${w.source === "stale" ? " · 预报已过期" : ""}` : "暂无可用预报";
  return `暂时读不到实时天气（${detail}），可以手动填写温度，也可以留空。`;
});

// 仅保存非敏感场景草稿；不保存账号、密码、单品或推荐 ID，24 小时后失效。
function persistDraft() {
  if (hydrating || !code.value) return;
  try {
    const at = Date.now();
    uni.setStorageSync(draftKey, { code: code.value, temperature: temperature.value, answers: { ...answers.value }, at });
    lastDraftAt = at;
  } catch { /* 存储不可用时仍可查看当前场景。 */ }
}
function restoreDraft(expectedCode = "") {
  try {
    const draft = uni.getStorageSync(draftKey);
    if (!draft) return false;
    if (typeof draft !== "object" || typeof draft.code !== "string" || !draft.code || draft.code.length > 48 || typeof draft.at !== "number" || !Number.isFinite(draft.at) || Date.now() - draft.at >= draftLifetime || draft.at > Date.now()) {
      uni.removeStorageSync(draftKey); return false;
    }
    if (expectedCode && draft.code !== expectedCode) return false;
    if (typeof draft.temperature !== "string" || !draft.answers || typeof draft.answers !== "object" || Array.isArray(draft.answers)) return false;
    if (Object.entries(draft.answers).some(([key, value]) => key.length > 100 || typeof value !== "string" || value.length > 500)) return false;
    if (lastDraftAt === draft.at && code.value === draft.code) return true;
    hydrating = true;
    code.value = draft.code;
    temperature.value = draft.temperature;
    temperatureSource.value = "draft";
    answers.value = Object.fromEntries(Object.entries(draft.answers)) as Record<string, string>;
    lastDraftAt = draft.at;
    return true;
  } catch { return false; }
  finally { hydrating = false; }
}
watch([temperature, answers], persistDraft, { deep: true, flush: "sync" });
watch(temperature, () => { if (!hydrating) { temperatureEditVersion += 1; temperatureSource.value = "manual"; } }, { flush: "sync" });
watch(() => session.user?.id, () => {
  ownerVersion += 1; requestVersion += 1;
  result.value = null; resultItems.value = {}; selected.value = 0; savedKeys.value = []; error.value = "";
  replacementCandidates.value = []; replacementTarget.value = null; submittedSnapshot.value = null;
  refreshAfterWardrobe.value = false;
}, { flush: "sync" });

onLoad((query) => {
  code.value = String(query?.code ?? "");
  restoreDraft(code.value);
  void initialize();
});
onShow(() => {
  restoreDraft(code.value);
  if (!scene.value && !busy.value) { void initialize(); return; }
  if (!refreshAfterWardrobe.value) return;
  refreshAfterWardrobe.value = false;
  if (scene.value && session.user && !busy.value) void viewOutfits();
});
async function initialize() {
  if (busy.value) return;
  if (!code.value) { error.value = "请先选择场合。"; return; }
  const forecastEditVersion = temperatureEditVersion;
  busy.value = true; error.value = "";
  try {
    scene.value = await getScene(code.value);
    try {
      forecast.value = await getForecast(forecastDay.value);
      // 拿到实时预报就一律用它（不沿用 24 小时内保存的旧草稿温度，那可能是昨天的）
      if (forecastEditVersion === temperatureEditVersion && forecast.value.source === "live" && forecast.value.tempMin != null && forecast.value.tempMax != null) {
        temperature.value = String(Math.round((forecast.value.tempMin + forecast.value.tempMax) / 2));
        temperatureSource.value = "forecast";
      }
    } catch { forecast.value = null; }
    persistDraft();
  } catch (e) { error.value = e instanceof Error ? e.message : "无法读取场合，请稍后重试"; }
  finally { busy.value = false; }
}
async function loadPhotos(recommendations: Recommendation[], owner: string, ownerAtStart: number, requestAtStart: number) {
  const ids = [...new Set(recommendations.flatMap(item => item.itemIds))];
  const photos = await Promise.allSettled(ids.map(id => getItem(id)));
  if (owner === session.user?.id && ownerAtStart === ownerVersion && requestAtStart === requestVersion) {
    resultItems.value = { ...resultItems.value, ...Object.fromEntries(photos.flatMap(photo => photo.status === "fulfilled" ? [[photo.value.id, photo.value]] : [])) };
  }
}
async function viewOutfits() {
  if (busy.value || !scene.value) return;
  persistDraft();
  if (!session.user) { switchTab("pages/account/index"); return; }
  const parsed = temperature.value.trim() === "" ? undefined : Number(temperature.value);
  if (parsed !== undefined && (!Number.isFinite(parsed) || parsed < -50 || parsed > 60)) { toast("温度请填写 -50 到 60 之间的数字"); return; }
  busy.value = true; error.value = "";
  const requestOwner = session.user.id;
  const requestOwnerVersion = ownerVersion;
  const requestAtStart = ++requestVersion;
  const answerSnapshot = { ...answers.value };
  try {
    const next = await createRecommendations(scene.value.code, parsed, answerSnapshot);
    if (requestOwner === session.user?.id && requestOwnerVersion === ownerVersion && requestAtStart === requestVersion) {
      result.value = next; selected.value = 0; resultItems.value = {};
      submittedSnapshot.value = { temperature: parsed, answers: answerSnapshot };
      replacementCandidates.value = []; replacementTarget.value = null;
      await loadPhotos(next.recommendations, requestOwner, requestOwnerVersion, requestAtStart);
    }
  } catch (e) { if (requestOwner === session.user?.id && requestOwnerVersion === ownerVersion && requestAtStart === requestVersion) error.value = e instanceof Error ? e.message : "搭配暂时不可用，请稍后重试"; }
  finally { if (requestAtStart === requestVersion) busy.value = false; }
}
async function findReplacements(itemId: number) {
  if (busy.value || !scene.value || !current.value || !submittedSnapshot.value || !session.user) return;
  busy.value = true; error.value = "";
  replacementTarget.value = itemId; replacementBaseIndex.value = selected.value; replacementCandidates.value = [];
  const requestOwner = session.user.id;
  const requestOwnerVersion = ownerVersion;
  const requestAtStart = ++requestVersion;
  try {
    const next = await createRecommendations(scene.value.code, submittedSnapshot.value.temperature, { ...submittedSnapshot.value.answers }, { baseItemIds: [...current.value.itemIds], targetItemId: itemId });
    if (requestOwner !== session.user?.id || requestOwnerVersion !== ownerVersion || requestAtStart !== requestVersion) return;
    replacementCandidates.value = next.recommendations;
    if (next.searchStatus === "no_replacement" || !next.recommendations.length) toast("暂时没有可替换单品，当前搭配未更改");
    await loadPhotos(next.recommendations, requestOwner, requestOwnerVersion, requestAtStart);
  } catch (e) { if (requestOwner === session.user?.id && requestOwnerVersion === ownerVersion && requestAtStart === requestVersion) { replacementTarget.value = null; error.value = e instanceof Error ? e.message : "换件暂时不可用，请稍后重试"; } }
  finally { if (requestAtStart === requestVersion) busy.value = false; }
}
function applyReplacement(candidate: Recommendation) {
  if (!result.value || replacementTarget.value == null || !replacementCandidates.value.includes(candidate)) return;
  const recommendations = [...result.value.recommendations];
  recommendations[replacementBaseIndex.value] = candidate;
  result.value = { ...result.value, recommendations };
  selected.value = replacementBaseIndex.value;
  replacementCandidates.value = []; replacementTarget.value = null;
}
// 再点一次已选的答案就取消；整体换一个新对象，不在模板里直接改
function toggleAnswer(key: string, option: string) {
  const next = { ...answers.value };
  if (next[key] === option) delete next[key]; else next[key] = option;
  answers.value = next;
}
function dismissReplacements() { replacementCandidates.value = []; replacementTarget.value = null; }
const wearing = ref(false);
const wornKeys = ref<string[]>([]);
const isWorn = computed(() => !!current.value && wornKeys.value.includes(outfitKey(current.value)));
async function wearCurrent() {
  const item = current.value;
  if (!item || busy.value || wearing.value || isWorn.value || !session.user) return;
  const key = outfitKey(item);
  wearing.value = true;
  try {
    const temperature = result.value?.temperature ?? undefined;
    await logWear({ itemIds: item.itemIds, sceneCode: scene.value?.code, ...(temperature === undefined ? {} : { temperature }) });
    wornKeys.value = [...wornKeys.value, key];
    toast("已记录今天穿了这套");
  } catch (e) { toast(e instanceof Error ? e.message : "记录失败，请重试"); }
  finally { wearing.value = false; }
}
async function saveCurrent() {
  if (busy.value || isSaved.value || !session.user) return;
  if (!current.value || !canSave.value) { toast("先补齐缺少的单品，再保存完整搭配"); return; }
  const item = current.value;
  const requestOwner = session.user.id;
  const requestVersion = ownerVersion;
  const key = outfitKey(item);
  busy.value = true; saving.value = true;
  try {
    await saveOutfit(item.itemIds, `${scene.value?.name ?? "场景"}搭配`, scene.value?.id);
    if (requestOwner === session.user?.id && requestVersion === ownerVersion) { savedKeys.value = [...savedKeys.value, key]; toast("搭配已保存"); }
  } catch (e) { if (requestOwner === session.user?.id && requestVersion === ownerVersion) toast(e instanceof Error ? e.message : "保存失败，请重试"); }
  finally { busy.value = false; saving.value = false; }
}
function addClothing() {
  if (busy.value) return;
  persistDraft();
  refreshAfterWardrobe.value = true;
  go("pages/wardrobe/edit");
}
</script>

<template>
  <view class="screen page-screen">
    <view v-if="busy && !scene" class="state-block" role="status">正在加载场合…</view>
    <view v-else-if="error && !scene" class="state-block" role="alert"><text>{{ error }}</text><button class="secondary-button" @tap="code ? initialize() : go('pages/scenes/index')">{{ code ? '重新加载' : '选择场合' }}</button></view>
    <template v-else-if="scene">
      <view class="editorial-heading">
        <text class="editorial-title" role="heading" aria-level="1">{{ scene.name }}</text>
      </view>
      <view class="form-panel">
        <text v-if="autoTemperature" class="field-note weather-line">{{ weatherStatus }}</text>
        <button class="preference-toggle" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" :aria-expanded="preferencesOpen" :disabled="busy" @tap="preferencesOpen = !preferencesOpen"><text>{{ autoTemperature ? '偏好（可选）' : '温度与偏好（可选）' }}</text><view class="preference-icon" :class="{ open: preferencesOpen }"><UiIcon name="chevron" /></view></button>
        <view v-show="preferencesOpen" class="preferences rise">
          <label v-if="!autoTemperature" class="field-title" for="recommend-temperature">当天温度（°C）</label>
          <view v-if="!autoTemperature" class="temperature-input"><input id="recommend-temperature" v-model="temperature" type="text" inputmode="decimal" aria-label="当天温度，摄氏度，可留空" placeholder="可留空，范围 -50 至 60" /></view>
          <text v-if="!autoTemperature" class="field-note">{{ weatherStatus }}</text>
          <text v-if="forecast?.notice" class="field-note">{{ forecast.notice }}</text>
          <view v-for="question in scene.questions || []" :key="question.key" class="question-block"><text class="field-title">{{ question.text }}</text><view class="options"><button v-for="option in question.options" :key="option" class="option motion-selection" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" :class="{ chosen: answers[question.key] === option }" :aria-pressed="answers[question.key] === option" :disabled="busy" @tap="toggleAnswer(question.key, option)">{{ option }}</button></view></view>
        </view>
        <text v-if="!session.user" class="field-note">登录后可查看搭配，也可以从首页继续此场合。</text>
        <button class="primary-button" :disabled="busy" :loading="busy && !saving" @tap="viewOutfits">{{ saving ? '正在保存…' : busy ? '正在读取搭配…' : result ? '更新搭配' : '查看搭配' }}</button>
      </view>
      <view v-if="error && scene" class="error-line" role="alert">{{ error }}<text>请点击{{ result ? '更新搭配' : '查看搭配' }}重试。</text></view>
      <view v-if="result" class="results-block">
        <text v-if="result.comfortOffset" class="field-note">已按你的冷热感觉，把温度校准了 {{ result.comfortOffset > 0 ? '+' : '' }}{{ result.comfortOffset }}°（在“我的”里查看）</text>
        <scroll-view v-if="result.recommendations.length > 1" scroll-x class="filters"><view class="recommend-tabs"><button v-for="(item, index) in result.recommendations" :key="item.id" class="motion-selection" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" :class="{ active: selected === index }" :aria-pressed="selected === index" :disabled="busy" @tap="selected = index">搭配 {{ index + 1 }}</button></view></scroll-view>
        <view v-if="current" class="recommend-card rise" :key="current.id">
          <view class="card-heading"><text class="section-title">搭配 {{ selected + 1 }}</text><text class="recommend-badge">{{ current.missingCategories.length ? '待补齐' : '单品齐全' }}</text></view>
          <TryOn v-if="tryOnItems.length" :items="tryOnItems" :width="132" />
          <view class="slot-list">
            <view v-for="slot in ownedItems" :key="slot.itemId ?? slot.category" class="slot-row">
              <view class="slot-photo"><PrivateImage thumb v-if="slot.itemId && (resultItems[slot.itemId]?.thumbUrl || resultItems[slot.itemId]?.imageUrl)" :src="resultItems[slot.itemId]?.thumbUrl || resultItems[slot.itemId]?.imageUrl" :alt="slot.name || slot.label" /><text v-else>未添加照片</text></view>
              <view class="slot-copy"><text class="slot-label">{{ categoryNames[slot.category] || slot.label }}</text><text class="slot-name">{{ slot.name || slot.label }}</text><button v-if="slot.itemId != null && submittedSnapshot" class="inline-action" :disabled="busy" @tap="findReplacements(slot.itemId)">换一件</button></view>
            </view>
          </view>
          <text v-if="!ownedItems.length" class="field-note">衣橱中暂无可用单品。</text>
          <view v-if="current.missingCategories.length" class="missing-note"><text class="detail-heading">还缺这些</text><text v-for="advice in current.missingAdvice ?? []" :key="advice.category" class="reason-line">{{ advice.label }}：{{ advice.hint }}</text><text v-if="!current.missingAdvice?.length">{{ missingNames }}</text><button class="inline-action" :disabled="busy" @tap="addClothing">补录单品</button><button class="inline-action" @tap="openGuide">不想录入？看看指南</button></view>
          <view v-if="explanations.length" class="explanation"><text class="detail-heading">搭配参考</text><text v-for="reason in explanations" :key="reason" class="reason-line">{{ reason }}</text></view>
          <text v-if="replacementTarget != null && !replacementCandidates.length && !busy" class="field-note">没有可用替换候选，当前搭配保持不变。</text>
          <view v-if="replacementTarget != null && replacementCandidates.length" class="replacement-panel"><text class="detail-heading">选择替换单品</text><view v-for="(candidate, index) in replacementCandidates" :key="`${candidate.id}-${index}`" class="replacement-row"><view class="replacement-items"><text v-for="slot in candidate.items" :key="slot.category" class="replacement-item">{{ categoryNames[slot.category] || slot.label }}：{{ slot.name || slot.label }}</text></view><button class="inline-action" :disabled="busy" @tap="applyReplacement(candidate)">应用候选</button></view><button class="secondary-button" :disabled="busy" @tap="dismissReplacements">取消</button></view>
          <view v-if="current.cautions.length" class="caution-box"><text class="detail-heading">着装要求</text><text v-for="caution in current.cautions" :key="caution" class="caution-line">{{ caution }}</text></view>
          <button v-if="canSave" class="primary-button" :disabled="busy || isSaved" :loading="saving" @tap="saveCurrent">{{ saving ? '正在保存…' : isSaved ? '已保存' : '保存搭配' }}</button>
          <button v-if="current.itemIds.length && !current.missingCategories.length" class="secondary-button wear-button" :disabled="busy || wearing || isWorn" @tap="wearCurrent">{{ isWorn ? '已记录今天穿了' : '今天穿这套' }}</button>
        </view>
        <view v-else class="state-block">暂无搭配，请补录衣物后重试。</view>
        <button v-if="!current?.missingCategories.length" class="secondary-button" :disabled="busy" @tap="addClothing">补录单品</button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.page-screen { max-width:900px; padding-top:24px; padding-bottom:28px; color:var(--ink); font-size:15px; }
.form-panel,.recommend-card { padding:20px; background:var(--surface); border:1px solid var(--line); border-radius:var(--radius,12px); }.section-title { display:block; font-size:16px; font-weight:500; line-height:1.5; }
button { box-sizing:border-box; margin:0; }button::after { border:0; }button:focus-visible,input:focus-visible { outline:2px solid var(--brand); outline-offset:3px; }
.preference-toggle { display:flex; align-items:center; justify-content:space-between; width:100%; min-height:44px; padding:0; text-align:left; font-size:15px; line-height:1.5; color:var(--ink); background:transparent; }.preference-icon { transition:transform var(--motion-fast) var(--ease-out); }.preference-icon.open { transform:rotate(180deg); }.preferences { padding-top:16px; }.field-title { display:block; font-size:15px; font-weight:500; line-height:1.5; }.temperature-input { display:flex; align-items:center; min-height:48px; margin-top:8px; padding:0 12px; border:1px solid var(--line); border-radius:var(--radius-sm,8px); background:var(--surface); }.temperature-input input { flex:1; min-width:0; height:48px; font-size:16px; color:var(--ink); }.field-note { display:block; margin-top:12px; color:var(--muted); font-size:14px; line-height:1.6; }.question-block { margin-top:20px; }.options { display:flex; flex-wrap:wrap; gap:8px; margin-top:8px; }.option { width:auto; min-height:44px; display:flex; align-items:center; padding:8px 12px; border:1px solid var(--line); border-radius:var(--radius-sm,8px); color:var(--ink); background:var(--surface); font-size:14px; line-height:1.5; }.option.chosen { color:var(--brand); border-color:var(--brand); background:var(--brand-soft); }
.primary-button,.secondary-button { display:flex; align-items:center; justify-content:center; width:100%; min-height:48px; margin-top:16px; padding:12px 16px; border-radius:var(--radius-sm,8px); background:var(--brand); color:#fff; font-size:15px; font-weight:500; line-height:1.5; }.primary-button[disabled] { color:#fff; background:var(--brand); opacity:.55; }.secondary-button { background:var(--surface); border:1px solid var(--line); color:var(--brand); }button[disabled] { opacity:.6; }
.results-block { margin-top:20px; }.filters { width:100%; margin-bottom:12px; white-space:nowrap; }.recommend-tabs { display:flex; gap:8px; padding:4px 0; }.recommend-tabs button { flex-shrink:0; width:auto; min-height:44px; padding:8px 16px; display:flex; align-items:center; border-radius:var(--radius-sm,8px); border:1px solid var(--line); background:var(--surface); color:var(--ink); font-size:15px; line-height:1.5; }.recommend-tabs button.active { background:var(--brand-soft); border-color:var(--brand); color:var(--brand); }.card-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; }.recommend-badge { color:var(--muted); font-size:14px; }.slot-list { margin-top:8px; }.slot-row { min-height:64px; padding:12px 0; display:flex; align-items:center; gap:12px; border-bottom:1px solid var(--line); }.slot-photo { flex-shrink:0; width:64px; height:80px; border-radius:var(--radius-sm); overflow:hidden; display:flex; align-items:center; justify-content:center; padding:0; background:var(--canvas); color:var(--muted); }.slot-photo>text { padding:8px; text-align:center; font-size:12px; line-height:1.5; }.slot-copy { flex:1; min-width:0; }.slot-label { display:block; font-size:14px; color:var(--muted); }.slot-name { display:block; margin-top:4px; font-size:16px; line-height:1.5; overflow-wrap:anywhere; }.slot-status { flex-shrink:0; color:var(--brand); font-size:14px; }
.explanation { margin-top:20px; }.reason-line { display:block; color:var(--secondary); font-size:14px; line-height:1.7; margin-top:8px; }.check-line { display:flex; gap:8px; margin-top:8px; color:var(--secondary); font-size:14px; line-height:1.6; }.check-status { flex-shrink:0; color:var(--ink); font-weight:500; }.replacement-panel { margin-top:20px; padding-top:16px; border-top:1px solid var(--line); }.replacement-row { display:flex; align-items:center; gap:12px; padding:12px 0; border-bottom:1px solid var(--line); }.replacement-items { flex:1; min-width:0; }.replacement-item { display:block; color:var(--secondary); font-size:14px; line-height:1.6; overflow-wrap:anywhere; }
.missing-note,.caution-box { margin-top:16px; padding:12px; border-radius:var(--radius-sm,8px); background:var(--canvas); font-size:15px; line-height:1.6; }.detail-heading { display:block; font-size:15px; font-weight:500; margin-bottom:8px; }.inline-action { display:inline-flex; align-items:center; min-height:44px; padding:8px 0; color:var(--brand); background:transparent; font-size:15px; text-decoration:underline; }.caution-line { display:block; margin-top:4px; color:var(--muted); font-size:14px; line-height:1.6; }.return-note { display:block; margin-top:12px; color:var(--muted); font-size:14px; line-height:1.6; }.state-block { margin-top:16px; padding:20px; background:var(--surface); border:1px solid var(--line); border-radius:var(--radius,12px); text-align:center; color:var(--muted); font-size:15px; line-height:1.7; }.error-line { margin-top:16px; padding:12px; border-radius:var(--radius-sm,8px); background:#fff1ed; color:#8c3e29; font-size:14px; line-height:1.6; }.error-line text { display:block; }
.wear-button { margin-top:8px; }
.weather-line { margin-bottom:12px; }
</style>
