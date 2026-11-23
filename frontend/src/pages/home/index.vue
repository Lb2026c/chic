<script setup lang="ts">
import { onHide, onShow } from "@dcloudio/uni-app";
import { computed, ref, watch } from "vue";
import type { ClothingItem, Outfit, Weather } from "../../types/api";
import { getForecast } from "../../services/weather";
import { listItems } from "../../services/wardrobe";
import { listOutfits } from "../../services/outfits";
import { useSessionStore } from "../../stores/session";
import PrivateImage from "../../components/PrivateImage.vue";
import UiIcon from "../../components/UiIcon.vue";
import { go, switchTab } from "../../utils/navigation";

const session = useSessionStore();
const weather = ref<Weather | null>(null);
const weatherError = ref("");
const loading = ref(false);
const inventoryLoading = ref(false);
const inventoryError = ref("");
const clothingTotal = ref<number | null>(null);
const outfitTotal = ref<number | null>(null);
const items = ref<ClothingItem[]>([]);
const outfits = ref<Outfit[]>([]);
const today = new Date();
const weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const dateLabel = `${today.getMonth() + 1}月${today.getDate()}日 · ${weekdays[today.getDay()]}`;
const categories: Record<string, string> = { top: "上装", bottom: "下装", dress: "连衣裙", outerwear: "外套", shoes: "鞋", bag: "包", accessory: "配饰" };
const commonScenes = [
  { icon: "commute", label: "日常通勤", detail: "每天都能穿的组合", path: "pages/recommendations/index?code=daily_commute" },
  { icon: "work", label: "工作面试", detail: "见客户、面试与会议", path: "pages/scenes/index?category=work" },
  { icon: "social", label: "约会聚会", detail: "和重要的人见面", path: "pages/scenes/index?category=social" },
] as const;
const headerStyle = ref<Record<string, string>>({});
// #ifdef MP-WEIXIN
const capsule = uni.getMenuButtonBoundingClientRect();
if (capsule.height > 0) {
  headerStyle.value = {
    paddingTop: `${Math.max(0, capsule.top + (capsule.height - 44) / 2)}px`,
    paddingRight: `${Math.max(0, uni.getWindowInfo().windowWidth - capsule.left - 8)}px`,
  };
}
// #endif
const savedDraft = ref<{ code: string; at: number } | null>(null);
let generation = 0;
let visible = false;
const forecastTitle = computed(() => {
  if (weather.value?.tempMin != null && weather.value.tempMax != null) {
    return `${weather.value.tempMin}–${weather.value.tempMax} °C`;
  }
  return loading.value ? "读取天气中" : "预报暂不可用";
});
watch(() => session.user?.id, () => {
  generation++; items.value = []; outfits.value = []; clothingTotal.value = null; outfitTotal.value = null; inventoryError.value = ""; inventoryLoading.value = false;
  if (visible && session.user) void loadInventory();
});
onShow(() => {
  visible = true;
  const draft = uni.getStorageSync("chic.sceneDraft");
  savedDraft.value = draft && typeof draft.code === "string" && Date.now() - draft.at < 86_400_000 ? draft : null;
  void refresh();
});
onHide(() => { visible = false; });
async function refresh() {
  await session.restore();
  await Promise.all([loadWeather(), loadInventory()]);
}
async function loadWeather() {
  if (loading.value) return;
  loading.value = true; weatherError.value = "";
  try { weather.value = await getForecast("tomorrow"); }
  catch { weather.value = null; weatherError.value = "天气读取失败，选搭配时可手填温度"; }
  finally { loading.value = false; }
}
async function loadInventory() {
  if (!session.user || inventoryLoading.value) return;
  const request = generation;
  inventoryLoading.value = true; inventoryError.value = "";
  try {
    const [wardrobe, saved] = await Promise.all([listItems(1, 4), listOutfits(1, 3)]);
    if (request !== generation) return;
    items.value = wardrobe.items; outfits.value = saved.items; clothingTotal.value = wardrobe.total; outfitTotal.value = saved.total;
  } catch { if (request === generation) inventoryError.value = "衣橱读取失败，请重试"; }
  finally { if (request === generation) inventoryLoading.value = false; }
}
function resume() {
  if (savedDraft.value) go(`pages/recommendations/index?code=${encodeURIComponent(savedDraft.value.code)}`);
}
function openAccount() { switchTab("pages/account/index"); }
function addItem() { if (session.user) go("pages/wardrobe/edit"); else openAccount(); }
</script>

<template>
  <view class="screen dashboard">
    <view class="masthead" :style="headerStyle">
      <view class="masthead-brand">
        <text class="app-name">穿对</text>
        <text class="masthead-date">{{ dateLabel }}</text>
      </view>
      <button class="profile" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="openAccount">
        <UiIcon name="account" />
        {{ session.user?.isAnonymous ? '游客账号' : session.user ? '我的账号' : '登录' }}
      </button>
    </view>

    <view class="cover">
      <view class="cover-copy">
        <text class="cover-kicker">今日穿搭</text>
        <view class="cover-title" role="heading" aria-level="1">
          <text>今天出门，</text>
          <text>穿什么？</text>
        </view>
        <text class="cover-description">根据天气、场合和衣橱里的单品，找到适合今天的搭配。</text>
        <text class="cover-mobile-description">按天气和场合找搭配</text>
      </view>
      <view class="cover-image" aria-hidden="true">
        <image class="cover-photo" src="/static/editorial/cover.jpg" mode="aspectFill" />
      </view>
      <view class="cover-actions">
        <button class="main-action" role="button" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="go('pages/scenes/index')">
          <UiIcon name="scenes" />按场合选搭配
        </button>
        <button class="add-action" role="button" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="addItem">
          <UiIcon name="plus-light" />添加衣物
        </button>
      </view>
    </view>

    <view class="dashboard-row">
      <view class="weather-panel">
        <view class="panel-heading">
          <view class="panel-label"><UiIcon name="weather" /><text>明日天气</text></view>
          <button class="subtle-button refresh-button" role="button" :aria-label="loading ? '正在刷新天气' : '刷新天气'" :disabled="loading" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="loadWeather">
            <UiIcon name="refresh" />
          </button>
        </view>
        <text v-if="weather?.city" class="forecast-city">{{ weather.city }}</text>
        <view class="forecast" aria-live="polite">
          <text class="forecast-title">{{ forecastTitle }}</text>
          <text v-if="weather?.text" class="forecast-condition">{{ weather.text }}</text>
          <text v-if="weather?.source === 'stale'" class="forecast-condition">旧预报，请核对</text>
        </view>
        <text class="panel-description">{{ weatherError || weather?.band?.layers || (loading ? '正在查询明日预报' : '可在搭配页手动选择温度') }}</text>
      </view>

      <view v-if="!session.user" class="entry-panel">
        <view class="panel-label"><UiIcon name="wardrobe" /><text>我的衣橱</text></view>
        <text class="entry-title">收录常穿的衣物</text>
        <text class="panel-description">保存衣物和搭配</text>
        <button class="subtle-button entry-button" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="openAccount">登录 / 游客 <UiIcon name="arrow" /></button>
      </view>
      <view v-else class="entry-panel">
        <view class="panel-label"><UiIcon name="wardrobe" /><text>我的衣橱</text></view>
        <view class="counts">
          <button class="count-button" @tap="switchTab('pages/wardrobe/index')"><text class="count-number">{{ clothingTotal ?? '—' }}</text><text>件衣物</text></button>
          <button class="count-button" @tap="switchTab('pages/outfits/index')"><text class="count-number">{{ outfitTotal ?? '—' }}</text><text>套搭配</text></button>
        </view>
        <view v-if="session.user.isAnonymous" class="guest-note">
          <text>衣橱仅绑定当前游客会话</text>
          <button class="subtle-button" @tap="openAccount">注册保留</button>
        </view>
      </view>
    </view>

    <button v-if="savedDraft" class="continue" @tap="resume"><text>继续上次的场合选择</text><UiIcon name="arrow" /></button>

    <view v-if="session.user" class="collection">
      <view v-if="inventoryError" class="error-note" role="alert"><text>{{ inventoryError }}</text><button class="subtle-button" @tap="loadInventory">重试</button></view>
      <view class="section-header"><text class="section-title" role="heading" aria-level="2">我的衣物</text><button class="subtle-button" @tap="switchTab('pages/wardrobe/index')">查看全部 <UiIcon name="arrow" /></button></view>
      <view v-if="inventoryLoading && !items.length" class="empty" role="status">正在读取衣物…</view>
      <view v-else-if="!items.length && !inventoryError" class="empty"><text>还没有衣物</text><button class="subtle-button" @tap="addItem">添加常穿的几件</button></view>
      <view v-else-if="items.length" class="clothes-grid">
        <button v-for="item in items" :key="item.id" class="clothing" @tap="go(`pages/wardrobe/edit?id=${item.id}`)">
          <view class="clothing-image">
            <PrivateImage v-if="item.imageUrl || item.thumbUrl" :src="item.thumbUrl || item.imageUrl" :alt="item.subCategory || categories[item.category]" />
            <view v-else class="no-photo">未添加照片</view>
          </view>
          <view class="clothing-copy">
            <text class="clothing-name">{{ item.subCategory || categories[item.category] }}</text>
            <text class="clothing-meta">{{ [categories[item.category], item.colorName].filter(Boolean).join(' · ') }}</text>
          </view>
        </button>
      </view>
      <view class="section-header"><text class="section-title" role="heading" aria-level="2">已保存搭配</text><button class="subtle-button" @tap="switchTab('pages/outfits/index')">查看全部 <UiIcon name="arrow" /></button></view>
      <view v-if="inventoryLoading && !outfits.length" class="empty" role="status">正在读取搭配…</view>
      <view v-else-if="!outfits.length && !inventoryError" class="empty"><text>还没有保存搭配</text><button class="subtle-button" @tap="switchTab('pages/outfits/index')">从衣橱里选几件</button></view>
      <view v-else-if="outfits.length" class="saved-list">
        <button v-for="outfit in outfits" :key="outfit.id" class="saved-row" @tap="switchTab('pages/outfits/index')">
          <view><text class="saved-name">{{ outfit.name || '未命名搭配' }}</text><text class="saved-meta">{{ outfit.itemIds?.length || 0 }} 件单品 · 私密</text></view>
          <UiIcon name="arrow" />
        </button>
      </view>
    </view>

    <view class="common-section">
      <view class="section-header"><text class="section-title" role="heading" aria-level="2">常用场合</text><button class="subtle-button" @tap="go('pages/scenes/index')">全部场合 <UiIcon name="arrow" /></button></view>
      <view class="common-links">
        <button v-for="scene in commonScenes" :key="scene.path" class="scene-link" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="go(scene.path)">
          <view class="scene-icon"><UiIcon :name="scene.icon" /></view>
          <view class="scene-copy"><text class="scene-title">{{ scene.label }}</text><text class="scene-detail">{{ scene.detail }}</text></view>
          <UiIcon name="arrow" />
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.dashboard { padding-top:16px; }
.masthead { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; column-gap:12px; margin-bottom:20px; }
.masthead-brand { display:flex; align-items:baseline; gap:16px; flex-wrap:wrap; }
.app-name { font-family:var(--display-font); font-size:32px; font-weight:600; line-height:1.25; }
.masthead-date { font-size:13px; color:var(--muted); }
.profile,.subtle-button { display:inline-flex; justify-content:center; align-items:center; gap:8px; width:auto; min-height:44px; padding:0 12px; border-radius:var(--radius-sm); background:transparent; color:var(--brand); font-size:14px; line-height:20px; }
.profile { flex-shrink:0; white-space:nowrap; --icon-size:18px; margin:0; padding:0 16px; border:1px solid var(--line); background:var(--surface); }
.cover { display:grid; grid-template-columns:minmax(0, 46fr) minmax(0, 54fr); grid-template-areas:". photo" "copy photo" "actions photo" ". photo"; grid-template-rows:1fr auto auto 1fr; min-height:444px; overflow:hidden; border-radius:20px; background:#202e27; color:#fbf5e9; }
.cover-copy { grid-area:copy; min-width:0; padding:24px var(--cover-inset, 48px) 0; }
.cover-kicker { display:flex; align-items:center; gap:12px; font-size:13px; color:#d9c9ad; }
.cover-kicker::before { content:""; width:24px; height:1px; background:currentColor; }
.cover-title { font-family:var(--display-font); font-size:clamp(44px, 6vw, 76px); font-weight:500; line-height:1.12; margin-top:20px; }
.cover-title text { display:block; animation:motion-enter var(--motion-enter-duration) var(--ease-out) both; }
.cover-title text + text { animation-delay:var(--motion-stagger); }
.cover-description { display:block; max-width:320px; margin-top:20px; font-size:15px; line-height:1.8; color:#dddcd0; animation:motion-enter var(--motion-enter-duration) var(--ease-out) calc(2 * var(--motion-stagger)) both; }
.cover-mobile-description { display:none; }
.cover-actions { grid-area:actions; display:flex; flex-wrap:wrap; gap:8px; padding:24px var(--cover-inset, 48px); animation:motion-enter var(--motion-enter-duration) var(--ease-out) calc(3 * var(--motion-stagger)) both; }
.main-action,.add-action { display:inline-flex; align-items:center; justify-content:center; gap:8px; width:auto; min-height:48px; padding:0 16px; border-radius:var(--radius-sm); border:1px solid transparent; font-size:14px; line-height:20px; white-space:nowrap; }
.main-action { background:#f4e8d3; color:#202e27; }
.add-action { border-color:#667268; background:transparent; color:#fbf5e9; }
.cover button:focus-visible { outline-color:#f4e8d3; }
.cover-image { grid-area:photo; position:relative; overflow:hidden; min-width:0; background:#a18a71; }
.cover-photo { display:block; position:absolute; inset:0; width:100%; height:100%; animation:cover-photo-in 440ms var(--ease-out) var(--motion-stagger) both; }
.dashboard-row { display:grid; grid-template-columns:minmax(0, 46fr) minmax(0, 54fr); gap:16px; margin-top:16px; }
.weather-panel,.entry-panel { min-width:0; padding:16px 20px; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); animation:motion-enter var(--motion-enter-duration) var(--ease-out) calc(3 * var(--motion-stagger)) both; }
.entry-panel { animation-delay:calc(4 * var(--motion-stagger)); }
.panel-heading { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:28px; }
.panel-label { display:flex; align-items:center; gap:4px; min-height:28px; font-size:13px; font-weight:500; line-height:20px; color:var(--brand); --icon-size:18px; }
.refresh-button { width:44px; margin:-8px -8px -8px 0; padding:0; }
.forecast-city { display:block; margin-top:4px; color:var(--muted); font-size:12px; line-height:16px; }
.forecast { display:flex; align-items:baseline; flex-wrap:wrap; gap:4px 12px; margin-top:8px; }
.forecast-title,.entry-title { font-family:var(--display-font); font-size:26px; line-height:1.3; font-weight:500; }
.forecast-condition { font-size:13px; color:var(--muted); }
.entry-title { display:block; margin-top:12px; }
.panel-description { display:block; margin-top:8px; color:var(--secondary); font-size:14px; }
.entry-button { margin:4px 0 -8px -12px; gap:4px; --icon-size:16px; }
.counts { display:flex; margin-top:8px; }
.count-button { display:flex; flex-direction:column; align-items:flex-start; width:auto; flex:1; color:var(--secondary); background:transparent; border-radius:var(--radius-sm); font-size:13px; line-height:20px; }
.count-button + .count-button { padding-left:24px; border-left:1px solid var(--line); border-radius:0; }
.count-number { font-family:var(--display-font); font-size:32px; color:var(--brand); line-height:1.25; }
.guest-note { display:flex; align-items:center; flex-wrap:wrap; gap:0 4px; margin-top:4px; color:var(--muted); font-size:12px; }
.continue { width:100%; min-height:48px; display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:16px; padding:12px 16px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--brand-soft); color:var(--brand); font-size:14px; text-align:left; }
.collection,.common-section { margin-top:32px; }
.section-header { display:flex; justify-content:space-between; align-items:center; gap:12px; margin:24px 0 12px; }
.section-title { font-family:var(--display-font); font-size:26px; line-height:1.3; font-weight:500; }
.error-note { display:flex; align-items:center; justify-content:space-between; gap:12px; color:var(--danger); font-size:14px; }
.empty { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0 12px; padding:8px 16px; min-height:64px; border:1px solid var(--line); border-radius:var(--radius); color:var(--muted); font-size:14px; background:var(--surface); }
.clothes-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:16px; }
.clothing { min-width:0; width:100%; text-align:left; background:var(--surface); border:1px solid var(--line); border-radius:var(--radius); overflow:hidden; }
.clothing-image { position:relative; overflow:hidden; aspect-ratio:4 / 5; width:100%; background:var(--raised); }
.clothing-image :deep(.private-image),.clothing-image :deep(.private-image-placeholder) { position:absolute; inset:0; width:100%; height:100%; }
.no-photo { width:100%; height:100%; display:flex; align-items:center; justify-content:center; padding:12px; color:var(--muted); font-size:12px; }
.clothing-copy { padding:12px; }
.clothing-name,.clothing-meta { display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.clothing-name { font-size:15px; font-weight:500; line-height:22px; }
.clothing-meta,.saved-meta,.scene-detail { display:block; margin-top:4px; font-size:13px; line-height:20px; color:var(--muted); }
.saved-list,.common-links { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; }
.saved-row,.scene-link { display:flex; align-items:center; justify-content:space-between; gap:12px; min-width:0; width:100%; padding:16px; background:var(--surface); border:1px solid var(--line); border-radius:var(--radius); text-align:left; color:var(--ink); }
.saved-row > view,.scene-copy { min-width:0; flex:1; }
.scene-icon { display:flex; align-items:center; justify-content:center; flex:none; width:36px; height:36px; border-radius:8px; background:var(--brand-soft); --icon-size:22px; }
.saved-name,.scene-title { display:block; font-size:16px; line-height:24px; font-weight:500; overflow-wrap:anywhere; }
@keyframes cover-photo-in { from { opacity:.45; transform:scale(1.025); } to { opacity:1; transform:scale(1); } }
@media (hover:hover) and (pointer:fine) {
  .profile:hover,.subtle-button:hover { background:var(--raised); }
  .main-action:hover { background:#fff7e9; }
  .add-action:hover { background:#35443b; }
  .clothing:hover,.saved-row:hover,.scene-link:hover { border-color:var(--line-strong); background:var(--raised); }
}
@media (max-width:960px) {
  .cover { min-height:392px; --cover-inset:28px; }
}
@media (max-width:640px) {
  .dashboard { padding-top:12px; }
  .masthead { margin-bottom:12px; }
  .app-name { font-size:26px; }
  .masthead-brand { gap:8px; }
  .masthead-date { font-size:12px; }
  .profile { padding:0 12px; }
  .cover {
    grid-template-columns:minmax(0, 55fr) minmax(0, 45fr);
    grid-template-areas:"copy photo" "actions actions";
    grid-template-rows:auto auto;
    min-height:0;
    border-radius:16px;
  }
  .cover-copy { display:flex; flex-direction:column; justify-content:center; min-height:204px; padding:20px 8px 20px 16px; }
  .cover-kicker { font-size:12px; gap:8px; }
  .cover-kicker::before { width:16px; }
  .cover-title { font-size:clamp(26px, 7.7vw, 43px); margin-top:12px; }
  .cover-title text { white-space:nowrap; }
  .cover-description { display:none; }
  .cover-mobile-description { display:block; margin-top:12px; color:#dddcd0; font-size:12px; line-height:1.5; animation:motion-enter var(--motion-enter-duration) var(--ease-out) calc(2 * var(--motion-stagger)) both; }
  .cover-actions { display:grid; grid-template-columns:minmax(0, 1.2fr) minmax(0, 1fr); padding:12px; }
  .cover-actions button { width:100%; min-width:0; min-height:44px; padding:0 8px; gap:4px; --icon-size:18px; }
  .dashboard-row { grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; margin-top:12px; }
  .weather-panel,.entry-panel { padding:12px; }
  .forecast-title,.entry-title { font-size:18px; }
  .panel-description { font-size:12px; line-height:1.55; }
  .count-button + .count-button { padding-left:8px; }
  .count-number { font-size:26px; }
  .collection,.common-section { margin-top:20px; }
  .section-header { margin:20px 0 8px; }
  .section-title { font-size:22px; }
  .saved-list,.common-links { grid-template-columns:1fr; gap:8px; }
  .scene-link { padding:8px 12px; min-height:56px; }
  .scene-detail { margin-top:0; }
  .clothes-grid { grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
}
/* #ifdef MP-WEIXIN */
.masthead { flex-wrap:nowrap; column-gap:4px; }
.masthead-brand { display:block; min-width:0; }
.masthead-date { display:block; margin-top:2px; font-size:11px; line-height:16px; }
.profile { padding:0 8px; gap:4px; font-size:12px; --icon-size:16px; }
/* #endif */
@media (max-width:359px) {
  .cover-copy { min-height:176px; padding-left:12px; }
  .weather-panel,.entry-panel { padding:8px; }
  .forecast-title,.entry-title { font-size:16px; }
  .entry-button { font-size:12px; }
}
@media (prefers-reduced-motion: reduce) {
  .cover-photo,.cover-title text,.cover-description,.cover-mobile-description,.cover-actions,.weather-panel,.entry-panel { animation:none; }
}
</style>
