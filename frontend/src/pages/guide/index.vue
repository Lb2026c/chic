<script setup lang="ts">
import { onLoad, onShareAppMessage, onShow } from "@dcloudio/uni-app";
import { computed, getCurrentInstance, ref, watch } from "vue";
import type { Scene, Weather } from "../../types/api";
import { listScenes } from "../../services/scenes";
import { defaultForecastDay, getForecast } from "../../services/weather";
import { createGuide, getPrefs, savePrefs, type GuideCategory, type GuidePiece, type GuideResult, type Prefs } from "../../services/guide";
import { useSessionStore } from "../../stores/session";
import { drawPoster, POSTER_HEIGHT, POSTER_WIDTH } from "../../utils/poster";
import { swatchFromName } from "../../utils/color";
import { switchTab, toast } from "../../utils/navigation";
import ColorDot from "../../components/ColorDot.vue";
import ItemThumb from "../../components/ItemThumb.vue";

const session = useSessionStore();
const instance = getCurrentInstance();
const scenes = ref<Scene[]>([]);
const sceneCode = ref("");
const temperature = ref<number | null>(null);
const tempNote = ref("");
// 气温自动取：白天看今天，晚上 8 点以后看明天，也可以切换。只有天气读不到时才让用户手动设置
const day = ref<"today" | "tomorrow">(defaultForecastDay());
const weather = ref<Weather | null>(null);
const weatherLoading = ref(true);
const manual = ref(false);
const dayOptions = [{ key: "today", label: "今天" }, { key: "tomorrow", label: "明天" }] as const;
const weatherLine = computed(() => {
  const value = weather.value;
  if (!value || value.tempMin == null || value.tempMax == null) return "";
  return `${value.tempMin}–${value.tempMax}°`;
});
const weatherDesc = computed(() => {
  const value = weather.value;
  if (!value) return "";
  return [value.city, value.text, value.source === "stale" ? "预报已过期" : ""].filter(Boolean).join(" · ");
});
const pieces = ref<GuidePiece[]>([]);
const useWardrobe = ref(true);
const anchorId = ref<number | null>(null);
const result = ref<GuideResult | null>(null);
const busy = ref(false);
const error = ref("");
const prefs = ref<Prefs | null>(null);
const prefsOpen = ref(false);
const draft = ref<{ scenes: string[]; styles: string[]; avoidColors: string[] }>({ scenes: [], styles: [], avoidColors: [] });
const pieceOpen = ref(false);
const pieceCategory = ref<GuideCategory>("top");
const pieceColor = ref("");
const pieceName = ref("");
const posterBusy = ref(false);
let requestId = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let started = false;

const categoryOptions: Array<{ key: GuideCategory; label: string }> = [
  { key: "top", label: "上装" }, { key: "bottom", label: "下装" }, { key: "dress", label: "连衣裙" }, { key: "outerwear", label: "外套" }, { key: "shoes", label: "鞋" },
];
const categoryLabel = Object.fromEntries(categoryOptions.map((option) => [option.key, option.label])) as Record<GuideCategory, string>;
const colorOptions = ["黑色", "白色", "灰色", "米色", "卡其", "棕色", "藏青", "蓝色", "浅蓝", "红色", "粉色", "绿色", "黄色"];
const styleOptions = ["简约", "通勤", "休闲", "优雅", "运动", "复古"];
const avoidOptions = ["黑", "白", "灰", "红", "粉", "黄", "绿", "蓝", "紫", "橙", "棕"];
const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const now = new Date();
const dateText = `${now.getMonth() + 1}月${now.getDate()}日 ${weekdays[now.getDay()]}`;

const orderedScenes = computed(() => {
  const favorites = prefs.value?.scenes ?? [];
  return [...scenes.value].sort((a, b) => Number(favorites.includes(b.code)) - Number(favorites.includes(a.code)));
});
const modeText = computed(() => result.value?.mode === "wardrobe" ? "用你的衣服就能搭" : result.value?.mode === "mixed" ? "用你的衣服，缺的我来补" : "参考指南");
const modeNote = computed(() => result.value?.mode === "wardrobe" ? "下面的搭配全部来自你的衣橱和你说的衣服。"
  : result.value?.mode === "mixed" ? "标“你有”的是你的衣服，标“建议”的是可以准备的类型和颜色。"
    : "还没用到你的衣服。说一件你有的，参考会更贴近你。");
const prefsSummary = computed(() => {
  if (!session.user) return "登录或开启游客体验后，可以保存偏好。";
  const value = prefs.value;
  if (!value?.set) return "回答 3 个小问题，指南会更贴近你。";
  const names = value.scenes.map((code) => scenes.value.find((scene) => scene.code === code)?.name).filter(Boolean).join("、");
  return [names && `常去：${names}`, value.styles.length && `风格：${value.styles.join("、")}`, value.avoidColors.length && `不想穿：${value.avoidColors.join("、")}`].filter(Boolean).join("；") || "已保存，没有特别的偏好。";
});
const shareTitle = computed(() => {
  const first = result.value?.formulas[0];
  return first ? `${result.value?.scene.name}穿什么：${first.title}` : "今天穿什么";
});
const pieceText = (piece: GuidePiece) => `${piece.colorName ?? ""}${piece.subCategory || categoryLabel[piece.category]}`;
const slotTag = (status: string) => (status === "owned" ? "你有" : status === "temp" ? "临时" : "建议");
const slotText = (slot: GuideResult["formulas"][number]["slots"][number]) => slot.item
  ? [slot.item.colorName, slot.item.name].filter(Boolean).join(" ")
  : `建议 ${slot.colors.join(" / ")}${slot.types.length ? `，${slot.types.slice(0, 2).join("、")}` : ""}`;

onLoad((query) => {
  if (query?.scene) sceneCode.value = String(query.scene);
  if (query?.item) {
    const value = Number(query.item);
    if (Number.isSafeInteger(value) && value > 0) anchorId.value = value;
  }
});
onShareAppMessage(() => ({ title: shareTitle.value, path: `pages/guide/index?scene=${encodeURIComponent(sceneCode.value)}` }));
onShow(async () => {
  await session.restore();
  if (!scenes.value.length) {
    try { scenes.value = await listScenes(); }
    catch { error.value = "暂时读不到场合列表，请检查网络后重试"; return; }
  }
  if (session.user) { try { prefs.value = await getPrefs(); } catch { prefs.value = null; } }
  else prefs.value = null;
  if (!started) {
    started = true;
    if (!scenes.value.some((scene) => scene.code === sceneCode.value)) sceneCode.value = prefs.value?.scenes[0] ?? "daily_commute";
    if (session.user && prefs.value && !prefs.value.set) { fillDraft(); prefsOpen.value = true; }
    await loadTemperature();
  }
  await run();
});
watch([sceneCode, useWardrobe], () => { if (started) schedule(); });
watch(day, () => { if (started) void loadTemperature().then(schedule); });

async function loadTemperature() {
  weatherLoading.value = true;
  try {
    const value = await getForecast(day.value);
    weather.value = value;
    if (value.source !== "unavailable" && value.tempMin != null && value.tempMax != null) {
      temperature.value = Math.round((value.tempMin + value.tempMax) / 2);
      tempNote.value = ""; manual.value = false;
      return;
    }
  } catch { weather.value = null; }
  finally { weatherLoading.value = false; }
  // 天气读不到：让用户手动设置一个，但这只是兜底
  manual.value = true;
  tempNote.value = "暂时读不到天气，可以先手动设置气温";
}
async function run() {
  if (!sceneCode.value) return;
  const id = ++requestId;
  busy.value = true; error.value = "";
  try {
    const data = await createGuide({
      sceneCode: sceneCode.value, ...(temperature.value === null ? {} : { temperature: temperature.value }),
      pieces: pieces.value, anchorItemIds: anchorId.value ? [anchorId.value] : [], useWardrobe: useWardrobe.value,
    });
    if (id === requestId) result.value = data;
  } catch (e) { if (id === requestId) error.value = e instanceof Error ? e.message : "读取失败，请重试"; }
  finally { if (id === requestId) busy.value = false; }
}
function schedule() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void run(); }, 250);
}
function stepTemperature(delta: number) {
  temperature.value = Math.min(45, Math.max(-30, (temperature.value ?? 20) + delta));
  tempNote.value = "手动设置";
  schedule();
}
function clearTemperature() { temperature.value = null; tempNote.value = "没有气温，按一般情况给参考"; schedule(); }

function addPiece() {
  if (pieces.value.length >= 6) { toast("最多说 6 件"); return; }
  const name = pieceName.value.trim();
  pieces.value = [...pieces.value, { category: pieceCategory.value, ...(name ? { subCategory: name } : {}), ...(pieceColor.value ? { colorName: pieceColor.value } : {}) }];
  pieceName.value = ""; pieceColor.value = ""; pieceOpen.value = false;
  schedule();
}
function removePiece(index: number) { pieces.value = pieces.value.filter((_, position) => position !== index); schedule(); }

function fillDraft() {
  draft.value = { scenes: [...(prefs.value?.scenes ?? [])], styles: [...(prefs.value?.styles ?? [])], avoidColors: [...(prefs.value?.avoidColors ?? [])] };
}
function togglePrefs() { if (!prefsOpen.value) fillDraft(); prefsOpen.value = !prefsOpen.value; }
function pick(list: string[], value: string, max: number): string[] {
  if (list.includes(value)) return list.filter((entry) => entry !== value);
  if (list.length >= max) { toast(`最多选 ${max} 个`); return list; }
  return [...list, value];
}
async function submitPrefs() {
  try {
    prefs.value = await savePrefs(draft.value);
    prefsOpen.value = false;
    toast("已保存");
    await run();
  } catch (e) { toast(e instanceof Error ? e.message : "保存失败，请重试"); }
}

async function makePoster() {
  const data = result.value;
  const first = data?.formulas[0];
  if (!data || !first || posterBusy.value) return;
  posterBusy.value = true;
  try {
    const slots = first.slots.map((slot) => {
      const have = slot.status !== "suggest";
      return {
        label: slot.label, have, text: slotText(slot).replace(/^建议 /, ""),
        color: swatchFromName(slot.item?.colorName ?? slot.colors[0]),
      };
    });
    const sub = [data.temperature !== null ? `${data.temperature}°` : "", data.band?.layers ?? ""].filter(Boolean).join(" · ") || first.title;
    const path = await drawPoster("poster", { date: dateText, scene: data.scene.name, sub, slots, footer: "一橱晴好 · 仅供参考" }, instance?.proxy);
    uni.previewImage({ urls: [path], current: path });
  } catch (e) { toast(e instanceof Error ? e.message : "生成失败，请重试"); }
  finally { posterBusy.value = false; }
}
</script>

<template>
  <view class="screen guide-screen">
    <view class="editorial-heading flat">
      <text class="editorial-title" role="heading" aria-level="1">今天穿什么</text>
      <text class="editorial-deck">不用先录衣橱：选个场合，就知道大体怎么穿</text>
    </view>

    <scroll-view scroll-x class="chip-scroll" :show-scrollbar="false">
      <view class="chip-row">
        <button v-for="scene in orderedScenes" :key="scene.code" class="fx-chip scene-chip" :class="{ on: sceneCode === scene.code }" :aria-pressed="sceneCode === scene.code" @tap="sceneCode = scene.code">{{ scene.name }}</button>
      </view>
    </scroll-view>

    <view class="weather">
      <view class="day-switch"><button v-for="option in dayOptions" :key="option.key" class="fx-chip" :class="{ on: day === option.key }" :aria-pressed="day === option.key" @tap="day = option.key">{{ option.label }}</button></view>
      <view v-if="weatherLine" class="w-line"><text class="w-temp">{{ weatherLine }}</text><text class="w-desc">{{ weatherDesc }}</text></view>
      <text v-else-if="weatherLoading" class="fx-note">正在读取天气…</text>
    </view>
    <view v-if="manual" class="temp-row">
      <text class="temp-label">气温</text>
      <view class="stepper">
        <button class="step" @tap="stepTemperature(-1)">−</button>
        <text class="val">{{ temperature === null ? '—' : `${temperature}°` }}</text>
        <button class="step" @tap="stepTemperature(1)">+</button>
      </view>
      <button v-if="temperature !== null" class="fx-text-btn" @tap="clearTemperature">不填</button>
    </view>
    <view v-if="manual" class="manual-row"><text v-if="tempNote" class="fx-note temp-note">{{ tempNote }}</text><button class="fx-text-btn" @tap="loadTemperature().then(schedule)">重新读取天气</button></view>

    <view class="mine">
      <view class="head"><text class="fx-title">我有的衣服</text><button class="fx-text-btn" @tap="pieceOpen = !pieceOpen">{{ pieceOpen ? '收起' : '＋ 说一件' }}</button></view>
      <text class="fx-note">一件也行，不用拍照，也不会存进衣橱，只用于这次参考。</text>
      <view v-if="pieces.length" class="fx-chips">
        <button v-for="(piece, index) in pieces" :key="`${index}-${pieceText(piece)}`" class="fx-chip on" @tap="removePiece(index)">{{ pieceText(piece) }} ×</button>
      </view>
      <view v-if="pieceOpen" class="piece-form">
        <view class="fx-chips"><button v-for="option in categoryOptions" :key="option.key" class="fx-chip" :class="{ on: pieceCategory === option.key }" @tap="pieceCategory = option.key">{{ option.label }}</button></view>
        <text class="fx-label">颜色（不确定可以不选）</text>
        <view class="fx-chips"><button v-for="name in colorOptions" :key="name" class="fx-chip" :class="{ on: pieceColor === name }" @tap="pieceColor = pieceColor === name ? '' : name"><ColorDot v-if="pieceColor !== name" :color="swatchFromName(name)" />{{ name }}</button></view>
        <text class="fx-label">名称（选填）</text>
        <input v-model="pieceName" class="fx-input" placeholder="例如：针织衫、牛仔裤" maxlength="24" confirm-type="done" @confirm="addPiece" />
        <button class="fx-btn block add" @tap="addPiece">加入</button>
      </view>
      <button v-if="session.user" class="fx-chip wardrobe-toggle" :class="{ on: useWardrobe }" :aria-pressed="useWardrobe" @tap="useWardrobe = !useWardrobe">
        {{ useWardrobe ? '已用上衣橱里的衣服' : '没有用衣橱里的衣服' }}{{ result && useWardrobe ? `（${result.pool.wardrobe} 件）` : '' }}
      </button>
    </view>

    <text v-if="error" class="fx-error" role="alert">{{ error }}</text>
    <view v-if="!result && busy" class="fx-note" role="status">正在整理…</view>

    <view v-if="result" class="result" :class="{ loading: busy }">
      <text class="mode">{{ modeText }}</text>
      <text class="fx-note">{{ modeNote }}</text>

      <view v-if="result.band" class="band">
        <text class="band-main">{{ result.band.layers }}</text>
        <text class="fx-note">{{ result.band.items.join('、') }}</text>
        <text v-if="result.fabric" class="fx-note">{{ result.fabric }}</text>
        <text v-if="result.comfortOffset" class="fx-note">已按你的冷热感觉校准了 {{ result.comfortOffset > 0 ? '+' : '' }}{{ result.comfortOffset }}°</text>
      </view>
      <text v-else class="fx-note band">没填气温，先按一般情况给参考。</text>

      <view v-if="result.palettes.length" class="fx-section">
        <text class="fx-title">配色</text>
        <view v-for="(palette, index) in result.palettes" :key="index" class="palette">
          <view v-for="name in palette" :key="name" class="pal"><ColorDot :color="swatchFromName(name)" /><text>{{ name }}</text></view>
        </view>
      </view>

      <view v-for="formula in result.formulas" :key="formula.id" class="formula">
        <view class="f-head">
          <text class="f-title">{{ formula.title }}</text>
          <text v-if="formula.complete" class="tag">都是你的</text>
          <text v-else-if="formula.filled" class="tag">{{ formula.filled }} / {{ formula.total }} 件你有</text>
        </view>
        <view v-for="slot in formula.slots" :key="slot.category" class="slot">
          <ItemThumb v-if="slot.status === 'owned' && slot.item" :item="slot.item" :width="40" />
          <view v-else class="swatch-box" :style="{ backgroundColor: swatchFromName(slot.item?.colorName ?? slot.colors[0]) || '#ebeae5' }" />
          <view class="slot-copy">
            <text class="slot-label">{{ slot.label }}</text>
            <text class="slot-main" :class="{ suggest: slot.status === 'suggest' }">{{ slotText(slot) }}</text>
          </view>
          <text class="slot-tag" :class="slot.status">{{ slotTag(slot.status) }}</text>
        </view>
        <text v-if="formula.note" class="fx-note">{{ formula.note }}</text>
      </view>

      <view class="fx-section">
        <text class="fx-title">廓形和避开</text>
        <text class="line">{{ result.silhouette }}</text>
        <text v-for="text in result.avoid" :key="text" class="line avoid">避开：{{ text }}</text>
      </view>

      <view class="actions">
        <button class="fx-btn" :disabled="posterBusy" @tap="makePoster">{{ posterBusy ? '正在生成…' : '生成分享图' }}</button>
        <!-- #ifdef MP-WEIXIN -->
        <button class="fx-btn ghost" open-type="share">转发给朋友</button>
        <!-- #endif -->
      </view>
      <text class="fx-note disclaimer">这些是穿搭常识和规则，不是 AI，也不保证好看，仅供参考。</text>
    </view>

    <view class="fx-section prefs">
      <view class="head"><text class="fx-title">我的偏好</text><button class="fx-text-btn" @tap="togglePrefs">{{ prefsOpen ? '收起' : prefs?.set ? '修改' : '设置' }}</button></view>
      <text v-if="!prefsOpen" class="fx-note">{{ prefsSummary }}</text>
      <view v-else-if="!session.user" class="fx-empty">
        <text>登录或开启游客体验后，才能保存偏好。</text>
        <button class="fx-btn small" @tap="switchTab('pages/account/index')">去登录</button>
      </view>
      <view v-else>
        <text class="fx-label">1. 常去的场合（最多 5 个）</text>
        <view class="fx-chips"><button v-for="scene in scenes" :key="scene.code" class="fx-chip" :class="{ on: draft.scenes.includes(scene.code) }" @tap="draft.scenes = pick(draft.scenes, scene.code, 5)">{{ scene.name }}</button></view>
        <text class="fx-label">2. 偏爱的风格（最多 4 个）</text>
        <view class="fx-chips"><button v-for="name in styleOptions" :key="name" class="fx-chip" :class="{ on: draft.styles.includes(name) }" @tap="draft.styles = pick(draft.styles, name, 4)">{{ name }}</button></view>
        <text class="fx-label">3. 不想穿的颜色（最多 6 个）</text>
        <view class="fx-chips"><button v-for="name in avoidOptions" :key="name" class="fx-chip" :class="{ on: draft.avoidColors.includes(name) }" @tap="draft.avoidColors = pick(draft.avoidColors, name, 6)"><ColorDot v-if="!draft.avoidColors.includes(name)" :color="swatchFromName(name)" />{{ name }}</button></view>
        <button class="fx-btn block add" @tap="submitPrefs">保存</button>
      </view>
    </view>

    <canvas canvas-id="poster" class="poster-canvas" :style="{ width: `${POSTER_WIDTH}px`, height: `${POSTER_HEIGHT}px` }" />
  </view>
</template>

<style scoped>
.guide-screen { padding-top:16px; }
.chip-scroll { width:100%; white-space:nowrap; margin-top:4px; }
.chip-row { display:flex; gap:8px; padding:4px 0 8px; }
.scene-chip { flex:none; }
.temp-row { display:flex; align-items:center; gap:12px; min-height:56px; margin-top:8px; border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
.temp-label { flex:none; font-size:15px; }
.stepper { display:flex; align-items:center; gap:4px; margin-left:auto; }
.step { width:44px; height:44px; min-height:44px; margin:0; padding:0; border:1px solid var(--line-strong); border-radius:50%; background:transparent; color:var(--ink); font-size:20px; font-weight:400; line-height:42px; }
.val { min-width:64px; text-align:center; font-family:var(--display-font); font-size:22px; font-weight:500; }
.temp-note { margin-top:6px; }
.weather { margin-top:8px; padding:12px 0; border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
.day-switch { display:flex; gap:8px; }
.w-line { display:flex; align-items:baseline; gap:12px; margin-top:12px; }
.w-temp { font-family:var(--display-font); font-size:26px; line-height:34px; font-weight:500; }
.w-desc { min-width:0; font-size:14px; color:var(--secondary); overflow-wrap:anywhere; }
.manual-row { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.mine { margin-top:28px; }
.head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.piece-form { margin-top:12px; padding:4px 0 8px; }
.add { margin-top:16px; }
.wardrobe-toggle { margin-top:12px; }
.result { margin-top:32px; padding-top:20px; border-top:1px solid var(--ink); transition:opacity 200ms var(--ease-out); }
.result.loading { opacity:.5; }
.mode { display:block; font-family:var(--display-font); font-size:28px; line-height:38px; font-weight:500; }
.band { margin-top:16px; padding:12px 0; border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
.band-main { display:block; font-size:18px; line-height:28px; font-weight:600; color:var(--accent); }
.palette { display:flex; gap:16px; padding:10px 0; border-bottom:1px solid var(--line); }
.pal { display:flex; align-items:center; font-size:14px; }
.formula { margin-top:28px; }
.f-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding-bottom:8px; border-bottom:1px solid var(--line); }
.f-title { min-width:0; font-size:17px; line-height:26px; font-weight:600; letter-spacing:-.01em; overflow-wrap:anywhere; }
.tag { flex:none; font-size:12px; color:var(--muted); }
.slot { display:flex; align-items:center; gap:12px; padding:10px 0; border-bottom:1px solid var(--line); }
.swatch-box { flex:none; width:40px; height:50px; border-radius:6px; box-shadow:inset 0 0 0 1px rgba(21,23,26,.1); }
.slot-copy { min-width:0; flex:1; }
.slot-label { display:block; font-size:12px; line-height:18px; color:var(--muted); }
.slot-main { display:block; font-size:15px; line-height:22px; font-weight:500; overflow-wrap:anywhere; }
.slot-main.suggest { font-weight:400; color:var(--secondary); }
.slot-tag { flex:none; font-size:12px; line-height:18px; }
.slot-tag.owned { color:var(--ink); font-weight:600; }
.slot-tag.temp { color:var(--secondary); }
.slot-tag.suggest { color:var(--accent); }
.line { display:block; margin-top:8px; font-size:14px; line-height:22px; color:var(--secondary); }
.line.avoid { color:var(--accent); margin-top:4px; }
.actions { display:flex; gap:8px; margin-top:28px; }
.disclaimer { margin-top:16px; }
.prefs { margin-top:40px; }
.poster-canvas { position:fixed; left:-9999px; top:0; }
</style>
