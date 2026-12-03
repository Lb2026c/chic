<script setup lang="ts">
import { onLoad, onShareAppMessage, onShow } from "@dcloudio/uni-app";
import { computed, ref, watch } from "vue";
import type { ClothingItem, Scene } from "../../types/api";
import { listScenes } from "../../services/scenes";
import { defaultForecastDay, getForecast } from "../../services/weather";
import { getPrefs, type Gender } from "../../services/guide";
import { createItem, listItems } from "../../services/wardrobe";
import { completeLook, getColorPartners, rateLook, suggestLooks, type ColorPartners, type StudioImprovement, type StudioPiece, type StudioRating, type StudioRequest, type StudioSuggestion } from "../../services/studio";
import { useSessionStore } from "../../stores/session";
import { COLORS, SLOTS, TYPES, type Slot } from "../../utils/studioOptions";
import { decodeLook, sharePath } from "../../utils/studioShare";
import { hasAny, type Look, type Part } from "../../utils/mannequin";
import { swatchFromName } from "../../utils/color";
import { toast } from "../../utils/navigation";
import { shareMessage } from "../../utils/share";
import { useShowScore } from "../../composables/useShowScore";
import ColorDot from "../../components/ColorDot.vue";
import ItemThumb from "../../components/ItemThumb.vue";
import BodyBar from "../../components/BodyBar.vue";
import Mannequin from "../../components/Mannequin.vue";
import LookBoard from "../../components/LookBoard.vue";
import { anyBoardPhoto, piecesFromLook } from "../../utils/lookBoard";
import { refreshUnlock } from "../../composables/useUnlock";
import { loadDiary, localDate, saveDiaryEntry, weekSummary, type DiaryEntry } from "../../utils/diary";
import { useBody } from "../../composables/useBody";
import ChoiceField from "../../components/ChoiceField.vue";

const session = useSessionStore();
const { body } = useBody();
const { shown: scoreShown, toggle: toggleScore } = useShowScore();

// ---------- 试搭 ----------
const scenes = ref<Scene[]>([]);
const sceneCode = ref("");
const temperature = ref<number | null>(null);
const tempNote = ref("");
const gender = ref<Gender>("any");
const look = ref<Look>({});
const active = ref<Slot>("top");
const rating = ref<StudioRating | null>(null);
const busy = ref(false);
const completing = ref(false);
const error = ref("");
let requestId = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let started = false;
let temperatureTouched = false;
let pendingScene = "";

// 从衣橱选来的衣物带着照片：有照片时舞台默认显示“试搭板”（真实衣物拼在一起），也可以切回人台
const boardPieces = computed(() => piecesFromLook(look.value));
const hasPhoto = computed(() => anyBoardPhoto(boardPieces.value));
const stageChoice = ref<"board" | "figure" | "">("");
const boardMode = computed(() => hasPhoto.value && stageChoice.value === "board");
const activeLabel = computed(() => SLOTS.find((slot) => slot.key === active.value)?.label ?? "");
const activeHas = computed(() => hasAny(look.value[active.value]) || Boolean(look.value[active.value]?.imageUrl));
const activeType = computed(() => look.value[active.value]?.type ?? "");
const activeColor = computed(() => look.value[active.value]?.color ?? "");
const pieces = computed<StudioPiece[]>(() => SLOTS.flatMap(({ key }) => {
  const part = look.value[key];
  const type = (part?.type ?? "").trim();
  const color = (part?.color ?? "").trim();
  if (!type && !color) return [];
  return [{ category: key, ...(type ? { subCategory: type } : {}), ...(color ? { colorName: color } : {}) }];
}));
const sceneName = computed(() => scenes.value.find((scene) => scene.code === sceneCode.value)?.name ?? "");

// ---------- 结果页：展开算法、放进衣橱、记到今天 ----------
const detailsOpen = ref(false);
const historyOpen = ref(false);
const historyPiece = (item: { category: string; subCategory?: string; colorName?: string }) => pieceLabel(item) || slotLabel(item.category);
const slotLabel = (key: string) => SLOTS.find((slot) => slot.key === key)?.label ?? "";
const missingText = computed(() => (rating.value?.friendly.missing ?? []).map(slotLabel).join("、"));
const pieceLabel = (item: { subCategory?: string; colorName?: string }) => [item.colorName, item.subCategory].filter(Boolean).join("");
const ownLabel = (item: StudioPiece) => pieceLabel(item) ? `${pieceLabel(item)}${item.subCategory ? "" : slotLabel(item.category)}` : slotLabel(item.category);
const ownKey = (item: StudioPiece) => `${item.category}|${item.subCategory ?? ""}|${item.colorName ?? ""}`;
const owned = ref<Set<string>>(new Set());
const owning = ref("");
async function ownPiece(item: StudioPiece) {
  const key = ownKey(item);
  if (owning.value || owned.value.has(key)) return;
  owning.value = key;
  try {
    await createItem({ category: item.category, ...(item.subCategory ? { subCategory: item.subCategory } : {}), ...(item.colorName ? { colorName: item.colorName } : {}) });
    owned.value = new Set([...owned.value, key]);
    toast(`已放进衣橱：${ownLabel(item)}`);
    void refreshUnlock();
  } catch (e) { toast(e instanceof Error ? e.message : "添加失败，请重试"); }
  finally { owning.value = ""; }
}

// 穿搭日记：只存在这台手机上，每天一条
const diary = ref<DiaryEntry[]>([]);
const week = computed(() => weekSummary(diary.value));
const diaryUser = () => session.user?.id ?? "";
const recordedToday = computed(() => {
  const entry = diary.value.find((item) => item.date === localDate());
  return !!entry && !!rating.value && entry.score === rating.value.score && JSON.stringify(entry.pieces) === JSON.stringify(pieces.value);
});
function recordToday() {
  if (!rating.value || !pieces.value.length) return;
  diary.value = saveDiaryEntry(diaryUser(), {
    date: localDate(), score: rating.value.score, headline: rating.value.friendly.headline,
    scene: sceneName.value, pieces: pieces.value.map((item) => ({ category: item.category, ...(item.subCategory ? { subCategory: item.subCategory } : {}), ...(item.colorName ? { colorName: item.colorName } : {}) })),
  });
  toast("已记到今天");
}

function payload(): StudioRequest {
  return {
    ...(sceneCode.value ? { sceneCode: sceneCode.value } : {}),
    ...(temperature.value === null ? {} : { temperature: temperature.value }),
    gender: gender.value, pieces: pieces.value,
  };
}

// 连衣裙和上装、下装二选一：选了一边，另一边就收起来
function setPart(slot: Slot, change: Part) {
  const next: Look = { ...look.value };
  if (slot === "dress") { delete next.top; delete next.bottom; }
  if (slot === "top" || slot === "bottom") delete next.dress;
  const merged: Part = { ...next[slot], ...change };
  // 改了款式或颜色，原来那张衣橱照片就对不上了
  if (!("imageUrl" in change) && ("type" in change || "color" in change)) delete merged.imageUrl;
  if (hasAny(merged) || merged.imageUrl) next[slot] = merged; else delete next[slot];
  look.value = next;
}
const pickType = (type: string) => setPart(active.value, { type: activeType.value === type ? "" : type });
const typeChoices = computed(() => TYPES[active.value].map((name) => ({ key: name, label: name })));
function setActiveType(value: string | string[]) { setPart(active.value, { type: typeof value === "string" ? value : "" }); }
// 清单里没有的款式，自己输入：旗袍、皮夹克、马丁靴……人台认得出的都会画出来
const customType = ref("");
watch(active, () => { customType.value = ""; });
function applyCustomType() {
  const text = customType.value.trim().slice(0, 12);
  if (!text) return;
  setPart(active.value, { type: text });
  customType.value = "";
}
const colorChoices = COLORS.map((name) => ({ key: name, label: name, swatch: swatchFromName(name) || undefined }));
function setActiveColor(value: string | string[]) { setPart(active.value, { color: typeof value === "string" ? value : "" }); }
const pickColor = (color: string) => setPart(active.value, { color: activeColor.value === color ? "" : color });
function clearSlot() { const next: Look = { ...look.value }; delete next[active.value]; look.value = next; }
function reset() { look.value = {}; }

// ---------- 点颜色就能打分：上装、下装、鞋各一行，点一个颜色就算选好了 ----------
const QUICK_COLORS = ["黑色", "白色", "灰色", "米色", "藏青", "卡其", "蓝色", "浅蓝", "棕色", "红色", "粉色", "绿色"];
const quickRows: Array<{ key: Slot; label: string }> = [{ key: "top", label: "上装" }, { key: "bottom", label: "下装" }, { key: "shoes", label: "鞋" }];
function quickPick(slot: Slot, color: string) {
  active.value = slot;
  setPart(slot, { color: look.value[slot]?.color === color ? "" : color });
}

function schedule() {
  if (timer) clearTimeout(timer);
  if (!pieces.value.length) { requestId++; rating.value = null; error.value = ""; busy.value = false; return; }
  timer = setTimeout(() => { void run(); }, 350);
}
watch([pieces, sceneCode, temperature], schedule);

async function run() {
  const id = ++requestId;
  busy.value = true; error.value = "";
  try {
    const data = await rateLook(payload());
    if (id === requestId) rating.value = data;
  } catch (e) { if (id === requestId) error.value = e instanceof Error ? e.message : "评分失败，请重试"; }
  finally { if (id === requestId) busy.value = false; }
}

async function complete() {
  if (completing.value) return;
  if (!pieces.value.length) { toast("先选一件，我来帮你配齐"); return; }
  completing.value = true;
  try {
    const result = await completeLook(payload());
    const next: Look = {};
    let added = 0;
    for (const piece of result.pieces) {
      next[piece.category] = { type: piece.subCategory ?? "", color: piece.colorName ?? "" };
      if (piece.added) added++;
    }
    look.value = next;
    toast(added ? `补上了 ${added} 件` : "已经很齐了");
  } catch (e) { toast(e instanceof Error ? e.message : "补全失败，请重试"); }
  finally { completing.value = false; }
}

// ---------- 给我推荐几套 ----------
const suggestions = ref<StudioSuggestion[]>([]);
const suggesting = ref(false);
const suggestError = ref("");
const suggestedFor = ref("");
let suggestRequest = 0;
async function suggest() {
  if (suggesting.value) return;
  const id = ++suggestRequest;
  suggesting.value = true; suggestError.value = "";
  try {
    const data = await suggestLooks(payload());
    if (id !== suggestRequest) return;
    suggestions.value = data.suggestions;
    suggestedFor.value = [sceneName.value, temperature.value === null ? "" : `${temperature.value}°`].filter(Boolean).join(" · ") || "不限场合";
    if (!data.suggestions.length) toast("暂时没有合适的，换个场合试试");
  } catch (e) { if (id === suggestRequest) suggestError.value = e instanceof Error ? e.message : "推荐失败，请重试"; }
  finally { if (id === suggestRequest) suggesting.value = false; }
}
function useSuggestion(entry: StudioSuggestion) {
  const next: Look = {};
  for (const item of entry.pieces) next[item.category] = { type: item.subCategory ?? "", color: item.colorName ?? "" };
  look.value = next;
  const first = SLOTS.find((slot) => next[slot.key]);
  if (first) active.value = first.key;
  toast("已放到人台上");
}
const pieceText = (item: { subCategory?: string; colorName?: string }) => [item.colorName, item.subCategory].filter(Boolean).join("");

function apply(change: StudioImprovement) {
  if (change.kind === "remove") { const next: Look = { ...look.value }; delete next[change.category]; look.value = next; return; }
  setPart(change.category, change.kind === "color" ? { color: change.to } : { type: change.to });
}

function stepTemperature(delta: number) {
  temperatureTouched = true;
  temperature.value = Math.min(45, Math.max(-30, (temperature.value ?? 20) + delta));
  tempNote.value = "手动设置";
}
function clearTemperature() { temperatureTouched = true; temperature.value = null; tempNote.value = "没有气温，天气这一项不计分"; }

async function loadTemperature() {
  try {
    const weather = await getForecast(defaultForecastDay());
    if (temperatureTouched) return;
    if (weather.source !== "unavailable" && weather.tempMin != null && weather.tempMax != null) {
      temperature.value = Math.round((weather.tempMin + weather.tempMax) / 2);
      tempNote.value = [weather.city, weather.text].filter(Boolean).join(" · ");
      return;
    }
  } catch { /* 读不到天气就不按气温评分 */ }
  if (!temperatureTouched) tempNote.value = "没读到天气，天气这一项先不计分，也可以手动设置";
}
async function loadScenes() {
  try {
    scenes.value = await listScenes();
    if (pendingScene && scenes.value.some((scene) => scene.code === pendingScene)) sceneCode.value = pendingScene;
    pendingScene = "";
    // 没指定场合时先按“日常通勤”来看，用户不用先选场合就有分数；想换随时可以改
    if (!sceneCode.value) sceneCode.value = scenes.value.find((scene) => scene.code === "daily_commute")?.code ?? "";
  } catch { /* 没有场合列表也能用，只是不能按场合评分 */ }
}
// 朋友转发过来的：把那一套直接穿到人台上
onLoad((query) => {
  const shared = decodeLook(String(query?.look ?? ""));
  const first = SLOTS.find((slot) => shared[slot.key]);
  if (first) { look.value = shared; active.value = first.key; }
  if (query?.scene) pendingScene = String(query.scene).slice(0, 48);
});
onShareAppMessage(() => shareMessage(rating.value ? `我搭的这身 ${rating.value.score} 分，你看看` : "来看看我搭的这身", sharePath(look.value, sceneCode.value)));
onShow(async () => {
  await session.restore();
  diary.value = loadDiary(diaryUser());
  if (!started) { started = true; void loadScenes(); void loadTemperature(); }
  if (session.user) { try { gender.value = (await getPrefs()).gender; } catch { /* 读不到偏好就按“都可以” */ } }
  else gender.value = "any";
});

// ---------- 从衣橱选一件（登录后） ----------
const pickerOpen = ref(false);
const pickerItems = ref<ClothingItem[]>([]);
const pickerLoading = ref(false);
const pickerError = ref("");
let pickerRequest = 0;
async function loadPicker() {
  const id = ++pickerRequest;
  pickerLoading.value = true; pickerError.value = "";
  try {
    const page = await listItems(1, 30, { category: active.value });
    if (id === pickerRequest) pickerItems.value = page.items;
  } catch (e) { if (id === pickerRequest) pickerError.value = e instanceof Error ? e.message : "读取衣橱失败"; }
  finally { if (id === pickerRequest) pickerLoading.value = false; }
}
function togglePicker() {
  if (!session.user) { toast("登录后可以直接从衣橱里选"); return; }
  pickerOpen.value = !pickerOpen.value;
  if (pickerOpen.value) void loadPicker();
}
watch(active, () => { if (pickerOpen.value) void loadPicker(); });
function chooseItem(item: ClothingItem) {
  setPart(active.value, { type: item.subCategory ?? "", color: item.colorName ?? "", imageUrl: item.imageUrl || item.thumbUrl || undefined });
  pickerOpen.value = false;
  toast("已选用这件");
}
const itemName = (item: ClothingItem) => item.subCategory || item.colorName || "未命名";

// ---------- 配色：选了颜色，就在这里看它和哪些颜色搭，点一下直接穿到人台上 ----------
const partners = ref<ColorPartners | null>(null);
const partnersBusy = ref(false);
const partnersError = ref("");
const pairNote = ref("");
const partnerCache = new Map<string, ColorPartners>();
let partnerRequest = 0;
async function loadPartners(name: string) {
  pairNote.value = "";
  const cached = partnerCache.get(name);
  if (cached) { partners.value = cached; partnersError.value = ""; partnersBusy.value = false; partnerRequest++; return; }
  const id = ++partnerRequest;
  partnersBusy.value = true; partnersError.value = "";
  try {
    const data = await getColorPartners(name);
    if (id !== partnerRequest) return;
    partnerCache.set(name, data);
    partners.value = data;
  } catch (e) { if (id === partnerRequest) { partners.value = null; partnersError.value = e instanceof Error ? e.message : "读取失败，请重试"; } }
  finally { if (id === partnerRequest) partnersBusy.value = false; }
}
watch(activeColor, (name) => {
  if (name) void loadPartners(name);
  else { partnerRequest++; partners.value = null; partnersError.value = ""; partnersBusy.value = false; pairNote.value = ""; }
});
// 搭档色用在哪一件：上装配下装、下装配上装、连衣裙配鞋、外套和鞋配里面的衣服
const partnerTarget = computed<Slot>(() => {
  const hasDress = hasAny(look.value.dress);
  switch (active.value) {
    case "top": return "bottom";
    case "bottom": return "top";
    case "dress": return "shoes";
    case "outerwear": return hasDress ? "dress" : "top";
    default: return hasDress ? "dress" : "bottom";
  }
});
const partnerTargetLabel = computed(() => SLOTS.find((slot) => slot.key === partnerTarget.value)?.label ?? "");
function usePartner(entry: { name: string; reason: string }) {
  setPart(partnerTarget.value, { color: entry.name });
  pairNote.value = `${partnerTargetLabel.value}换成${entry.name}：${entry.reason}`;
}
const lookSummary = computed(() => pieces.value.map((entry) => [entry.colorName, entry.subCategory].filter(Boolean).join("")).filter(Boolean).join(" · "));
const fillWidth = (score: number, max: number) => `${Math.max(0, Math.min(100, Math.round((score / max) * 100)))}%`;
</script>

<template>
  <view class="screen studio-screen">
    <view class="editorial-heading flat">
      <text class="editorial-title" role="heading" aria-level="1">今天这身，打个分</text>
      <text class="editorial-deck">不用衣橱、不用拍照：点几个颜色，马上告诉你这身的亮点，还有怎么会更好</text>
      <text v-if="week.days" class="diary-line">这周已经记了 {{ week.days }} 天，平均 {{ week.average }} 分</text>
    </view>

      <view class="stage-wrap">
        <view class="stage-row">
          <view class="stage-fig">
            <LookBoard v-if="boardMode" :pieces="boardPieces" :width="132" />
            <Mannequin v-else :look="look" :body="body" :width="124" />
            <view v-if="hasPhoto" class="stage-switch">
              <button class="stage-tab" :class="{ on: !boardMode }" :aria-pressed="!boardMode" @tap="stageChoice = 'figure'">上身</button>
              <button class="stage-tab" :class="{ on: boardMode }" :aria-pressed="boardMode" @tap="stageChoice = 'board'">平铺</button>
            </view>
          </view>
          <view class="stage-info">
            <view v-if="rating" class="badge" :class="{ loading: busy }" role="status">
              <text v-if="scoreShown" class="badge-num">{{ rating.score }}</text>
              <text class="badge-grade" :class="{ big: !scoreShown }">{{ rating.friendly.grade }}</text>
            </view>
            <text v-else class="stage-hint">在下面选款式和颜色，选好的会立刻穿在人台上，亮点和怎么更好也在这里。</text>
            <text v-if="lookSummary" class="stage-summary">{{ lookSummary }}</text>
            <button v-if="pieces.length" class="fx-text-btn stage-clear" @tap="reset">清空</button>
          </view>
        </view>
      </view>
      <BodyBar :look="look" />

      <view class="quick" role="group" aria-label="点颜色快速搭配">
        <view v-for="row in quickRows" :key="row.key" class="quick-row">
          <text class="quick-label">{{ row.label }}</text>
          <scroll-view class="quick-scroll" scroll-x enable-flex :show-scrollbar="false">
            <view class="quick-track">
              <button v-for="name in QUICK_COLORS" :key="name" class="quick-dot" :class="{ on: look[row.key]?.color === name }" :aria-label="`${row.label}${name}`" :aria-pressed="look[row.key]?.color === name" @tap="quickPick(row.key, name)">
                <view class="quick-fill" :style="{ backgroundColor: swatchFromName(name) || '#ebe9e3' }" />
              </button>
            </view>
          </scroll-view>
        </view>
        <text class="quick-hint">点一个颜色就行，下面还能选具体款式；连衣裙、外套在下面的标签里。</text>
      </view>

      <view class="slots">
        <button v-for="slot in SLOTS" :key="slot.key" class="fx-chip" :class="{ on: active === slot.key }" :aria-pressed="active === slot.key" @tap="active = slot.key">
          {{ slot.label }}<text v-if="look[slot.key]" class="dot"> ●</text>
        </button>
      </view>

      <view class="editor">
        <view class="head">
          <text class="fx-title">{{ activeLabel }}</text>
          <view class="head-actions">
            <button v-if="session.user" class="fx-text-btn" @tap="togglePicker">{{ pickerOpen ? '收起衣橱' : '从衣橱选' }}</button>
            <button v-if="activeHas" class="fx-text-btn" @tap="clearSlot">清除</button>
          </view>
        </view>
        <view v-if="pickerOpen" class="picker">
          <text v-if="pickerLoading" class="fx-note" role="status">正在读取…</text>
          <text v-else-if="pickerError" class="fx-error" role="alert">{{ pickerError }}</text>
          <text v-else-if="!pickerItems.length" class="fx-note">衣橱里还没有这一类的衣物。</text>
          <view v-else class="picker-list">
            <view v-for="item in pickerItems" :key="item.id" class="picker-item" @tap="chooseItem(item)">
              <ItemThumb :item="item" :width="48" />
              <text class="picker-name">{{ itemName(item) }}</text>
            </view>
          </view>
        </view>
        <ChoiceField label="款式" :options="typeChoices" :model-value="activeType" empty="未选择" clearable @update:model-value="setActiveType" />
        <view class="custom-type">
          <input v-model="customType" class="fx-input" placeholder="清单里没有？自己输入：旗袍、皮夹克、马丁靴…" maxlength="12" confirm-type="done" @confirm="applyCustomType" />
          <button class="fx-text-btn" @tap="applyCustomType">使用</button>
        </view>
        <ChoiceField label="颜色" :options="colorChoices" :model-value="activeColor" empty="未选择" clearable @update:model-value="setActiveColor" />

        <view v-if="activeColor" class="pairing">
          <text class="fx-title">和{{ activeColor }}搭的颜色</text>
          <text class="fx-note">点一个颜色，直接穿到{{ partnerTargetLabel }}上，人台和分数马上变。</text>
          <text v-if="partnersError" class="fx-error" role="alert">{{ partnersError }}</text>
          <text v-else-if="partnersBusy && !partners" class="fx-note" role="status">正在整理…</text>
          <view v-if="partners && partners.color.name === activeColor" class="partners" :class="{ loading: partnersBusy }">
            <view v-for="group in partners.groups" :key="group.key" class="pair-group">
              <text class="pair-title">{{ group.title }}<text class="pair-note"> · {{ group.note }}</text></text>
              <view class="pair-chips">
                <button v-for="entry in group.colors" :key="entry.name" class="pair-chip" :class="{ on: look[partnerTarget]?.color === entry.name }" :aria-pressed="look[partnerTarget]?.color === entry.name" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="usePartner(entry)">
                  <view class="pair-dot" :style="{ backgroundColor: entry.hex || swatchFromName(entry.name) || '#ebe9e3' }" /><text>{{ entry.name }}</text>
                </button>
              </view>
            </view>
            <text v-if="pairNote" class="pair-reason">{{ pairNote }}</text>
          </view>
        </view>
      </view>

      <view class="context">
        <text class="fx-label">场合（不选就不按场合评）</text>
        <scroll-view scroll-x class="chip-scroll" :show-scrollbar="false">
          <view class="chip-row">
            <button class="fx-chip scene-chip" :class="{ on: sceneCode === '' }" :aria-pressed="sceneCode === ''" @tap="sceneCode = ''">不限</button>
            <button v-for="scene in scenes" :key="scene.code" class="fx-chip scene-chip" :class="{ on: sceneCode === scene.code }" :aria-pressed="sceneCode === scene.code" @tap="sceneCode = scene.code">{{ scene.name }}</button>
          </view>
        </scroll-view>
        <view class="temp-row">
          <text class="temp-label">气温</text>
          <view class="stepper">
            <button class="step" aria-label="降低气温" @tap="stepTemperature(-1)">−</button>
            <text class="val">{{ temperature === null ? '—' : `${temperature}°` }}</text>
            <button class="step" aria-label="升高气温" @tap="stepTemperature(1)">+</button>
          </view>
          <button v-if="temperature !== null" class="fx-text-btn" @tap="clearTemperature">不填</button>
        </view>
        <text v-if="tempNote" class="fx-note">{{ tempNote }}</text>
      </view>

      <view class="actions">
        <button class="fx-btn" :disabled="completing || !pieces.length" @tap="complete">{{ completing ? '正在配…' : '帮我补全' }}</button>
        <button class="fx-btn ghost" :disabled="!pieces.length" @tap="reset">清空</button>
      </view>
      <button class="fx-btn ghost block suggest-btn" :disabled="suggesting" @tap="suggest">{{ suggesting ? '正在挑…' : pieces.length ? '按已选的，再推荐几套' : '什么都不选，直接推荐几套' }}</button>

      <view v-if="suggestError" class="fx-empty"><text class="fx-error" role="alert">{{ suggestError }}</text><button class="fx-btn small" :disabled="suggesting" @tap="suggest">重试</button></view>
      <view v-if="suggestions.length" class="suggest" :class="{ loading: suggesting }">
        <text class="fx-title">推荐 · {{ suggestedFor }}</text>
        <view v-for="(entry, index) in suggestions" :key="`${index}-${entry.anchor}`" class="sg">
          <view class="sg-top"><text class="sg-no">第 {{ index + 1 }} 套</text><text class="sg-score">{{ entry.rating.score }} 分</text></view>
          <view class="sg-line"><view v-for="item in entry.pieces" :key="item.category" class="sg-piece"><ColorDot :color="swatchFromName(item.colorName)" /><text>{{ pieceText(item) }}</text></view></view>
          <text v-if="entry.rating.strengths[0]" class="fx-note">{{ entry.rating.strengths[0] }}</text>
          <button class="fx-btn small" @tap="useSuggestion(entry)">放到人台上看看</button>
        </view>
        <text class="fx-note">每套的起点款式和颜色都不一样。分数相近时，我优先放了更常见、更稳妥的搭法。</text>
      </view>

      <view v-if="error" class="fx-empty"><text class="fx-error" role="alert">{{ error }}</text><button class="fx-btn small" :disabled="busy" @tap="run">重试</button></view>

      <view v-if="rating" class="result" :class="{ loading: busy }">
        <view class="score-line">
          <text class="grade-main">{{ rating.friendly.grade }}</text>
          <text v-if="scoreShown" class="score">{{ rating.score }}</text><text v-if="scoreShown" class="of">/ 100</text>
          <button class="score-toggle" @tap="toggleScore">{{ scoreShown ? '收起分数' : '看分数' }}</button>
        </view>
        <text v-if="sceneName" class="fx-note">按「{{ sceneName }}」来看</text>

        <view class="fx-section">
          <text class="fx-title">这身的亮点</text>
          <text v-for="(line, index) in rating.friendly.highlights" :key="`h${index}`" class="line">· {{ line }}</text>
        </view>

        <view v-if="rating.friendly.upgrades.length || rating.friendly.missing.length" class="fx-section">
          <text class="fx-title">再升一级</text>
          <view v-for="change in rating.friendly.upgrades" :key="`${change.category}-${change.kind}-${change.to}`" class="imp">
            <view class="imp-copy"><text class="imp-main">{{ change.text }}</text><text class="fx-note">{{ change.why }}，约 {{ change.predicted }} 分</text></view>
            <button class="fx-btn small" @tap="apply(change)">换上看看</button>
          </view>
          <view v-if="rating.friendly.missing.length" class="imp">
            <view class="imp-copy"><text class="imp-main">还可以补上：{{ missingText }}</text><text class="fx-note">配齐之后，整体会更完整</text></view>
            <button class="fx-btn small" :disabled="completing" @tap="complete">{{ completing ? '正在配…' : '帮我配齐' }}</button>
          </view>
        </view>

        <view v-if="session.user && pieces.length" class="fx-section">
          <text class="fx-title">这几件你正好有？</text>
          <text class="fx-note">点一下放进衣橱，不用拍照；衣橱就是这样一件件攒起来的。</text>
          <view v-for="item in pieces" :key="ownKey(item)" class="own-row">
            <ColorDot :color="swatchFromName(item.colorName)" /><text class="own-name">{{ ownLabel(item) }}</text>
            <button class="fx-text-btn" :disabled="owned.has(ownKey(item)) || owning === ownKey(item)" @tap="ownPiece(item)">{{ owned.has(ownKey(item)) ? '已放进衣橱' : '放进衣橱' }}</button>
          </view>
        </view>

        <view class="actions">
          <button class="fx-btn" :disabled="recordedToday" @tap="recordToday">{{ recordedToday ? '今天已记录' : '记到今天' }}</button>
          <!-- #ifdef MP-WEIXIN -->
          <button class="fx-btn ghost" open-type="share">转发给朋友</button>
          <!-- #endif -->
        </view>
        <text v-if="week.days" class="fx-note">这周记了 {{ week.days }} 天，平均 {{ week.average }} 分{{ week.best ? `，最高的一天是 ${week.best.score} 分` : '' }}。记录只存在这台手机上。</text>

        <button class="details-toggle" :aria-expanded="detailsOpen" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起每一项的算法' : '看每一项是怎么算的' }}</button>
        <template v-if="detailsOpen">
          <view v-for="dimension in rating.dimensions" :key="dimension.key" class="dim" :class="{ off: !dimension.applicable }">
            <view class="dim-top"><text class="dim-label">{{ dimension.label }}</text><text class="dim-val">{{ dimension.applicable ? `${Math.round(dimension.score)} / ${dimension.max}` : '不计分' }}</text></view>
            <view class="bar"><view class="fill" :style="{ width: dimension.applicable ? fillWidth(dimension.score, dimension.max) : '0%' }" /></view>
            <text class="dim-note">{{ dimension.comment }}</text>
          </view>
          <text class="fx-note disclaimer">分数是按颜色、场合、气温、是否齐全、各件是否统一这几条写好的规则算的，不是人工智能，也不代表好不好看，只是给你一个参考。</text>
        </template>
      </view>
      <view v-else-if="!pieces.length && !error" class="fx-empty"><text>点上面的颜色，这身的亮点和分数马上出现。</text></view>

      <view v-if="diary.length" class="fx-section history">
        <button class="details-toggle" :aria-expanded="historyOpen" @tap="historyOpen = !historyOpen">{{ historyOpen ? '收起最近的记录' : `最近的记录（${diary.length} 天）` }}</button>
        <template v-if="historyOpen">
          <view v-for="entry in diary.slice(0, 14)" :key="entry.date" class="hist-row">
            <text class="hist-date">{{ entry.date.slice(5) }}</text>
            <view class="hist-copy"><text class="hist-pieces">{{ entry.pieces.map(historyPiece).join('、') }}</text><text class="fx-note">{{ entry.headline }}</text></view>
            <text class="hist-score">{{ entry.score }}</text>
          </view>
          <text class="fx-note">只存在这台手机上，最多留 60 天。</text>
        </template>
      </view>
  </view>
</template>

<style scoped>
.studio-screen { padding-top:16px; padding-bottom:calc(32px + env(safe-area-inset-bottom)); }
.custom-type { display:flex; align-items:center; gap:8px; margin-top:8px; }
.custom-type .fx-input { flex:1; min-width:0; }
.stage-wrap { position:sticky; top:var(--window-top, 0px); z-index:5; margin-top:16px; padding:10px 0 6px; border-top:1px solid var(--line); border-bottom:1px solid var(--line); background:var(--surface); }
.stage-row { display:flex; align-items:center; gap:12px; }
.stage-fig { flex:none; width:132px; }
.stage-switch { display:flex; justify-content:center; gap:4px; margin-top:6px; }
.stage-tab { min-width:44px; min-height:28px; margin:0; padding:0 10px; border:1px solid var(--line); border-radius:14px; background:transparent; color:var(--muted); font-size:12px; line-height:26px; }
.stage-tab.on { border-color:var(--ink); color:var(--ink); }
.stage-info { flex:1; min-width:0; display:flex; flex-direction:column; align-items:flex-start; gap:8px; }
.stage-hint { color:var(--muted); font-size:13px; line-height:20px; }
.stage-summary { color:var(--secondary); font-size:13px; line-height:20px; overflow-wrap:anywhere; }
.stage-clear { align-self:flex-start; }
.badge { display:flex; flex-direction:column; align-items:center; min-width:64px; padding:8px 12px; border:1px solid var(--ink); border-radius:var(--radius); background:var(--canvas); transition:opacity 200ms var(--ease-out); }
.badge.loading { opacity:.5; }
.badge-num { font-family:var(--display-font); font-size:30px; line-height:36px; font-weight:600; }
.badge-grade { font-size:12px; line-height:18px; color:var(--secondary); }
.badge-grade.big { font-size:16px; line-height:24px; color:var(--ink); font-weight:500; }
.grade-main { font-family:var(--display-font); font-size:28px; line-height:36px; font-weight:500; }
.score-toggle { width:auto; min-height:44px; margin:0 0 0 auto; padding:0 4px; border:0; background:transparent; color:var(--muted); font-size:13px; line-height:44px; text-decoration:underline; }
.center { display:block; margin-top:8px; text-align:center; }
.slots { display:flex; flex-wrap:wrap; gap:8px; margin-top:16px; }
.dot { color:var(--accent); font-size:12px; }
.editor { margin-top:16px; padding-top:12px; border-top:1px solid var(--line); }
.head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.head-actions { display:flex; gap:4px; }
.picker { margin-top:8px; padding:8px 0; border-bottom:1px solid var(--line); }
.picker-list { display:flex; flex-wrap:wrap; gap:12px; }
.picker-item { display:flex; flex-direction:column; align-items:center; gap:4px; width:64px; }
.picker-name { max-width:64px; font-size:12px; line-height:16px; text-align:center; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.context { margin-top:20px; padding-top:12px; border-top:1px solid var(--line); }
.chip-scroll { width:100%; white-space:nowrap; }
.chip-row { display:flex; gap:8px; padding:4px 0 8px; }
.scene-chip { flex:none; }
.temp-row { display:flex; align-items:center; gap:12px; min-height:56px; }
.temp-label { flex:none; font-size:15px; }
.stepper { display:flex; align-items:center; gap:4px; margin-left:auto; }
.step { width:44px; height:44px; min-height:44px; margin:0; padding:0; border:1px solid var(--line-strong); border-radius:50%; background:transparent; color:var(--ink); font-size:20px; font-weight:400; line-height:42px; }
.val { min-width:64px; text-align:center; font-family:var(--display-font); font-size:22px; font-weight:500; }
.actions { display:grid; grid-template-columns:minmax(0,1.4fr) minmax(0,1fr); gap:8px; margin-top:16px; }
.suggest-btn { margin-top:8px; }
.suggest { margin-top:20px; padding-top:12px; border-top:1px solid var(--line); transition:opacity 200ms var(--ease-out); }
.suggest.loading { opacity:.55; }
.sg { padding:12px 0; border-bottom:1px solid var(--line); }
.sg-top { display:flex; align-items:baseline; justify-content:space-between; }
.sg-no { font-size:15px; font-weight:600; }
.sg-score { font-family:var(--display-font); font-size:20px; font-weight:600; color:var(--accent); }
.sg-line { display:flex; flex-wrap:wrap; gap:4px 14px; margin:6px 0 4px; }
.sg-piece { display:flex; align-items:center; font-size:14px; line-height:22px; }
.warn { color:var(--danger); }
.sg .fx-btn { margin-top:8px; }
.result { margin-top:28px; padding-top:20px; border-top:1px solid var(--ink); transition:opacity 200ms var(--ease-out); }
.result.loading { opacity:.55; }
.score-line { display:flex; align-items:baseline; gap:8px; }
.score { font-family:var(--display-font); font-size:48px; line-height:56px; font-weight:600; }
.of { font-size:14px; color:var(--muted); }
.grade { margin-left:auto; font-size:16px; font-weight:600; color:var(--accent); }
.dim { margin-top:16px; }
.dim.off { opacity:.5; }
.dim-top { display:flex; justify-content:space-between; align-items:baseline; }
.dim-label { font-size:15px; font-weight:600; }
.dim-val { font-size:13px; color:var(--muted); }
.bar { height:6px; margin-top:6px; border-radius:3px; background:var(--raised); overflow:hidden; }
.fill { height:100%; border-radius:3px; background:var(--ink); transition:width 300ms var(--ease-out); }
.dim-note { display:block; margin-top:6px; font-size:13px; line-height:20px; color:var(--secondary); overflow-wrap:anywhere; }
.line { display:block; margin-top:6px; font-size:14px; line-height:22px; color:var(--secondary); overflow-wrap:anywhere; }
.line.warn { color:var(--danger); }
.imp { display:flex; align-items:center; gap:12px; padding:10px 0; border-bottom:1px solid var(--line); }
.imp-copy { min-width:0; flex:1; }
.imp-main { display:block; font-size:14px; line-height:22px; overflow-wrap:anywhere; }
.disclaimer { margin-top:20px; }
.pairing { margin-top:16px; padding-top:12px; border-top:1px solid var(--line); }
.partners { margin-top:8px; transition:opacity 200ms var(--ease-out); }
.pair-group { margin-top:12px; }
.pair-title { display:block; font-size:14px; font-weight:600; line-height:22px; }
.pair-note { color:var(--muted); font-size:12px; font-weight:400; }
.pair-chips { display:flex; flex-wrap:wrap; gap:8px; margin-top:6px; }
.pair-chip { display:inline-flex; align-items:center; gap:8px; width:auto; min-height:44px; margin:0; padding:0 14px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--secondary); font-size:14px; line-height:44px; }
.pair-chip.on { border-color:var(--line-strong); background:var(--brand-soft); color:var(--ink); font-weight:500; }
.pair-dot { width:16px; height:16px; border-radius:8px; box-shadow:inset 0 0 0 1px rgba(21,23,26,.16); }
.pair-reason { display:block; margin-top:12px; padding:8px 12px; border-left:2px solid var(--ink); background:var(--brand-soft); color:var(--secondary); font-size:13px; line-height:20px; }
.partners.loading { opacity:.5; }
.diary-line { display:block; margin-top:6px; color:var(--secondary); font-size:13px; line-height:20px; }
.quick { margin-top:12px; }
.quick-row { display:flex; align-items:center; gap:8px; min-height:48px; border-bottom:1px solid var(--line); }
.quick-label { flex:none; width:36px; color:var(--ink); font-size:14px; line-height:20px; }
.quick-scroll { flex:1; min-width:0; white-space:nowrap; }
.quick-track { display:flex; gap:4px; padding:2px 0; }
.quick-dot { flex:none; display:flex; align-items:center; justify-content:center; width:44px; height:44px; margin:0; padding:0; border:0; border-radius:50%; background:transparent; }
.quick-fill { width:26px; height:26px; border:1px solid var(--line-strong); border-radius:50%; }
.quick-dot.on .quick-fill { box-shadow:0 0 0 2px var(--surface, #fff), 0 0 0 4px var(--ink); }
.quick-hint { display:block; margin-top:8px; color:var(--muted); font-size:12px; line-height:18px; }
.own-row { display:flex; align-items:center; gap:10px; min-height:44px; border-bottom:1px solid var(--line); }
.own-name { flex:1; min-width:0; color:var(--ink); font-size:14px; line-height:20px; }
.details-toggle { display:block; margin:16px 0 4px; padding:0; min-height:44px; border:0; background:transparent; color:var(--secondary); font-size:13px; text-align:left; text-decoration:underline; }
.hist-row { display:flex; align-items:center; gap:12px; min-height:52px; padding:6px 0; border-bottom:1px solid var(--line); }
.hist-date { flex:none; width:44px; color:var(--muted); font-size:13px; line-height:20px; font-variant-numeric:tabular-nums; }
.hist-copy { flex:1; min-width:0; }
.hist-pieces { display:block; color:var(--ink); font-size:14px; line-height:20px; overflow-wrap:anywhere; }
.hist-score { flex:none; color:var(--ink); font-family:var(--display-font); font-size:20px; line-height:26px; }
</style>
