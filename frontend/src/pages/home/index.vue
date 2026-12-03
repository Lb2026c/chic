<script setup lang="ts">
import { onHide, onPullDownRefresh, onShareAppMessage, onShow } from "@dcloudio/uni-app";
import { computed, ref, watch } from "vue";
import type { ClothingItem } from "../../types/api";
import { getForecast, type Forecast } from "../../services/weather";
import { getCalendar } from "../../services/calendar";
import { isWebPlatform } from "../../services/http";
import { resetLocation } from "../../utils/location";
import { loggedDates, previousMonth, streakLabel, streakOf } from "../../utils/streak";
import { listItems } from "../../services/wardrobe";
import { listOutfits } from "../../services/outfits";
import { useSessionStore } from "../../stores/session";
import ColorDot from "../../components/ColorDot.vue";
import PrivateImage from "../../components/PrivateImage.vue";
import Reveal from "../../components/Reveal.vue";
import UiIcon from "../../components/UiIcon.vue";
import { swatchOf } from "../../utils/color";
import { useCountUp } from "../../utils/countUp";
import { banners, type Banner } from "../../utils/banners";
import { go, switchTab, toast } from "../../utils/navigation";
import { confirmImportSample } from "../../utils/sampleWardrobe";
import { shareMessage } from "../../utils/share";
import { openSegment } from "../../utils/segment";
import { chooseAddMethod } from "../../utils/addItem";
import StarterCard from "../../components/StarterCard.vue";
import DailyLook from "../../components/DailyLook.vue";
import GuestKeepCard from "../../components/GuestKeepCard.vue";
import ReminderNudge from "../../components/ReminderNudge.vue";
import { useUnlock } from "../../composables/useUnlock";
import { listPlans, pendingFeel, setFeel, type Plan, type WearLog } from "../../services/activity";
import { blockSwipe, useTabSwipe } from "../../composables/useTabSwipe";
const { tabEnterClass, onSwipeStart, onSwipeEnd } = useTabSwipe(0);
const { unlocked, justUnlocked, markSeen, refresh: refreshUnlock } = useUnlock();

const session = useSessionStore();
const weather = ref<Forecast | null>(null);
const weatherError = ref("");
const loading = ref(false);
const inventoryLoading = ref(false);
const inventoryError = ref("");
const clothingTotal = ref<number | null>(null);
const outfitTotal = ref<number | null>(null);
const clothingShown = useCountUp(clothingTotal);
const outfitShown = useCountUp(outfitTotal);
const items = ref<ClothingItem[]>([]);
const today = new Date();
const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const dateText = `${today.getMonth() + 1}月${today.getDate()}日 · ${weekdays[today.getDay()]}`;
const categories: Record<string, string> = { top: "上装", bottom: "下装", dress: "连衣裙", outerwear: "外套", shoes: "鞋", bag: "包", accessory: "配饰" };
const headerStyle = ref<Record<string, string>>({});
// #ifdef MP-WEIXIN
const capsule = uni.getMenuButtonBoundingClientRect();
if (capsule.height > 0) {
  headerStyle.value = {
    paddingTop: `${Math.max(0, capsule.top + (capsule.height - 44) / 2)}px`,
    paddingRight: `${Math.max(0, (uni.getWindowInfo?.() ?? uni.getSystemInfoSync()).windowWidth - capsule.left - 8)}px`,
  };
}
// #endif
const bannerIndex = ref(0);
function onBannerChange(event: { detail: { current: number } }) { bannerIndex.value = event.detail.current; }
function openSlide(slide: Banner) { if (slide.path) go(slide.path); }
function localDate(offset = 0): string {
  const value = new Date(Date.now() + offset * 86_400_000);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}
// 昨天穿的那套还没告诉我冷热 / 今明两天的日程
const feelLog = ref<WearLog | null>(null);
const nextPlan = ref<Plan | null>(null);
let activityRequest = 0;
const feelWhen = computed(() => feelLog.value?.wearDate === localDate(0) ? "今天" : feelLog.value?.wearDate === localDate(-1) ? "昨天" : "前几天");
const planWhen = computed(() => nextPlan.value?.planDate === localDate(0) ? "今天" : "明天");
async function loadActivity() {
  const request = ++activityRequest;
  const userId = session.user?.id;
  if (!userId) { feelLog.value = null; nextPlan.value = null; return; }
  const [feel, plans] = await Promise.allSettled([pendingFeel(), listPlans(localDate(0), localDate(1))]);
  if (request !== activityRequest || session.user?.id !== userId) return;
  feelLog.value = feel.status === "fulfilled" ? feel.value : null;
  nextPlan.value = plans.status === "fulfilled" ? plans.value[0] ?? null : null;
}
const streak = ref(0);
const streakText = computed(() => streakLabel(streak.value));
let streakRequest = 0;
async function loadStreak() {
  const request = ++streakRequest;
  if (!session.user) { streak.value = 0; return; }
  try {
    const current = await getCalendar();
    const dates = new Set(loggedDates(current.days));
    // 连续记录一直追到了月初，就把上个月的也算进来，免得每月 1 号都“断档”
    if (current.stats.streak >= current.stats.elapsedDays - 1) {
      try { for (const date of loggedDates((await getCalendar(previousMonth(current.today))).days)) dates.add(date); } catch { /* 上个月读不到就只数这个月 */ }
    }
    if (request === streakRequest) streak.value = streakOf(dates, current.today);
  } catch { if (request === streakRequest) streak.value = 0; }
}
async function answerFeel(value: -1 | 0 | 1) {
  const log = feelLog.value;
  if (!log) return;
  feelLog.value = null;
  try { await setFeel(log.id, value); toast("记下了，慢慢就会懂你的冷热"); }
  catch { if (!feelLog.value) feelLog.value = log; toast("没记上，请再点一次"); }
}
function openPlan() {
  const plan = nextPlan.value;
  if (plan) go(plan.sceneCode ? `pages/recommendations/index?code=${encodeURIComponent(plan.sceneCode)}` : "pages/scenes/index");
}
const savedDraft = ref<{ code: string; at: number } | null>(null);
let generation = 0;
let visible = false;
const forecastFigure = computed(() => {
  const w = weather.value;
  if (w?.tempMin != null && w.tempMax != null) return `${w.tempMin}–${w.tempMax}°`;
  return loading.value ? "…" : "—";
});
const forecastNote = computed(() => {
  const w = weather.value;
  if (w?.source === "stale") return "旧预报，请核对";
  if (w?.tempMin != null) return [w.city, w.text].filter(Boolean).join(" · ");
  if (loading.value) return "读取中";
  return weatherError.value ? "读取失败" : "暂无预报";
});
// 没拿到位置时显示的是服务端的默认城市；小程序里让用户一步去打开定位，网页版没有定位就不提示
const canLocate = !isWebPlatform();
const usingDefaultCity = computed(() => canLocate && !!weather.value && weather.value.source !== "unavailable" && !weather.value.located);
function fixLocation() {
  // #ifdef MP-WEIXIN
  const refreshAll = () => { resetLocation(); dailyKey.value++; void loadWeather(); };
  uni.openSetting({ success: refreshAll, fail: refreshAll });
  // #endif
}
const forecastAdvice = computed(() => {
  const w = weather.value;
  if (w?.band?.layers) return w.band.layers;
  return w?.tempMin == null && !loading.value ? "选搭配时可手填温度" : "";
});
watch(() => session.user?.id, () => {
  generation++; activityRequest++; feelLog.value = null; nextPlan.value = null; items.value = []; clothingTotal.value = null; outfitTotal.value = null; inventoryError.value = ""; inventoryLoading.value = false;
  if (visible && session.user) { void loadInventory(); void loadActivity(); }
});
onShow(() => {
  visible = true;
  const draft = uni.getStorageSync("chic.sceneDraft");
  savedDraft.value = draft && typeof draft.code === "string" && Date.now() - draft.at < 86_400_000 ? draft : null;
  void refresh();
});
onHide(() => { visible = false; });
onShareAppMessage(() => shareMessage("每天出门前，看一眼今天穿什么", "pages/home/index"));
onPullDownRefresh(async () => { dailyKey.value++; try { await refresh(); } finally { uni.stopPullDownRefresh(); } });
const dailyKey = ref(0);
const moreOpen = ref(false);
async function refresh() {
  await session.restore();
  await Promise.all([loadWeather(), loadInventory(), loadActivity(), loadStreak()]);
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
    const [wardrobe, saved] = await Promise.all([listItems(1, 6), listOutfits(1, 1)]);
    if (request !== generation) return;
    items.value = wardrobe.items; clothingTotal.value = wardrobe.total; outfitTotal.value = saved.total; void refreshUnlock(wardrobe.total);
  } catch { if (request === generation) inventoryError.value = "衣橱读取失败，请重试"; }
  finally { if (request === generation) inventoryLoading.value = false; }
}
function resume() {
  if (savedDraft.value) go(`pages/recommendations/index?code=${encodeURIComponent(savedDraft.value.code)}`);
}
function importSampleNow() { if (!session.user) { openAccount(); return; } confirmImportSample(() => { void loadInventory(); }); }
function openAccount() { switchTab("pages/account/index"); }
function addItem() { if (session.user) chooseAddMethod(); else openAccount(); }
</script>

<template>
  <view class="screen dashboard" :class="tabEnterClass" @touchstart="onSwipeStart" @touchend="onSwipeEnd">
    <view class="masthead rise" :style="headerStyle">
      <text class="app-name">{{ dateText }}</text>
      <text v-if="streakText" class="streak">{{ streakText }}</text>
    </view>

    <DailyLook :refresh-key="dailyKey" />

    <view class="hero-actions rise" style="animation-delay: 520ms">
      <button class="main-action" role="button" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="go('pages/guide/index')">
        <text>换个场合看看</text><UiIcon name="arrow-light" />
      </button>
      <button class="add-action" role="button" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="addItem">
        <UiIcon name="plus" /><text>添加衣物</text>
      </button>
    </view>

    <StarterCard v-if="session.user" :total="clothingTotal" @changed="loadInventory" />

    <GuestKeepCard :total="clothingTotal" />

    <view v-if="feelLog" class="feel rise">
      <text class="feel-q">{{ feelWhen }}穿的那套，感觉怎么样？</text>
      <view class="feel-btns">
        <button class="fx-chip" @tap="answerFeel(-1)">冷了</button>
        <button class="fx-chip" @tap="answerFeel(0)">刚好</button>
        <button class="fx-chip" @tap="answerFeel(1)">热了</button>
      </view>
    </view>

    <view v-if="nextPlan" class="plan-row rise">
      <view class="plan-copy"><text class="plan-when">{{ planWhen }}</text><text class="plan-title">{{ nextPlan.title }}</text></view>
      <button class="fx-btn small" @tap="openPlan">选搭配</button>
    </view>

    <ReminderNudge :total="clothingTotal" />

    <Reveal>
      <view class="today-strip" :class="{ 'is-guest': !session.user }">
        <view class="strip-cell">
          <view class="strip-label">
            <view class="strip-label-main"><UiIcon name="weather" /><text>明日天气</text></view>
            <button class="refresh-button" role="button" :aria-label="loading ? '正在刷新天气' : '刷新天气'" :disabled="loading" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="loadWeather">
              <UiIcon name="refresh" :class="{ spinning: loading }" />
            </button>
          </view>
          <text class="strip-figure figure-weather" aria-live="polite">{{ forecastFigure }}</text>
          <text class="strip-note">{{ forecastNote }}</text>
          <text v-if="forecastAdvice" class="strip-note">{{ forecastAdvice }}</text>
          <button v-if="usingDefaultCity" class="locate-link" @tap="fixLocation">显示的是默认城市，点这里改成你所在的</button>
        </view>
        <view v-if="!session.user" class="strip-cell">
          <view class="strip-label"><view class="strip-label-main"><UiIcon name="wardrobe" /><text>我的衣橱</text></view></view>
          <text class="strip-title">收录常穿的衣物</text>
          <text class="strip-note">保存衣物和搭配</text>
          <button class="subtle-button entry-button" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="openAccount">登录 <UiIcon name="arrow" /></button>
        </view>
        <template v-else>
          <button class="strip-cell count-cell" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="switchTab('pages/wardrobe/index')">
            <view class="strip-label"><view class="strip-label-main"><UiIcon name="wardrobe" /><text>衣橱</text></view></view>
            <text class="strip-figure">{{ clothingShown ?? '—' }}</text>
            <text class="strip-note">件衣物</text>
          </button>
          <button class="strip-cell count-cell" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="switchTab('pages/outfits/index')">
            <view class="strip-label"><view class="strip-label-main"><UiIcon name="outfits" /><text>搭配</text></view></view>
            <text class="strip-figure">{{ outfitShown ?? '—' }}</text>
            <text class="strip-note">套搭配</text>
          </button>
        </template>
      </view>
    </Reveal>

    <button v-if="savedDraft" class="continue" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="resume"><text>继续上次的场合选择</text><UiIcon name="arrow" /></button>

    <view v-if="justUnlocked" class="unlock rise" role="status">
      <view class="unlock-copy">
        <text class="unlock-title">衣橱够用了，更多功能已经打开</text>
        <text class="unlock-sub">体检和补衣建议、换季整理、出行清单、日历和日程、共享衣橱。</text>
      </view>
      <button class="fx-btn small" @tap="markSeen">知道了</button>
    </view>

    <view v-if="session.user" class="collection">
      <view v-if="inventoryError" class="error-note" role="alert"><text>{{ inventoryError }}</text><button class="subtle-button" @tap="loadInventory">重试</button></view>
      <Reveal>
        <view class="section-header"><text class="section-title" role="heading" aria-level="2">最近添加</text><button class="subtle-button" @tap="switchTab('pages/wardrobe/index')">查看全部 <UiIcon name="arrow" /></button></view>
        <view v-if="inventoryLoading && !items.length" class="empty" role="status">正在读取衣物…</view>
        <view v-else-if="!items.length && !inventoryError" class="empty"><text>还没有衣物</text><button class="subtle-button" @tap="importSampleNow">导入示例，先体验</button><button class="subtle-button" @tap="go('pages/wardrobe/starter')">勾选常见单品</button></view>
        <scroll-view v-else-if="items.length" class="rail" @touchstart="blockSwipe" scroll-x enable-flex :show-scrollbar="false">
          <view class="rail-track">
            <button v-for="item in items" :key="item.id" class="clothing" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="go(`pages/wardrobe/edit?id=${item.id}`)">
              <view class="clothing-image">
                <PrivateImage thumb v-if="item.imageUrl || item.thumbUrl" :src="item.thumbUrl || item.imageUrl" :alt="item.subCategory || categories[item.category]" />
                <view v-else class="no-photo">未添加照片</view>
              </view>
              <view class="clothing-copy">
                <text class="clothing-name">{{ item.subCategory || categories[item.category] }}</text>
                <view class="clothing-meta"><ColorDot :color="swatchOf(item)" /><text>{{ [categories[item.category], item.colorName].filter(Boolean).join(' · ') }}</text></view>
              </view>
            </button>
          </view>
        </scroll-view>
      </Reveal>
    </view>

    <button class="more-toggle" :aria-expanded="moreOpen" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="moreOpen = !moreOpen">
      <text>{{ moreOpen ? '收起' : '更多：试搭评分、体检和换季、批量添加' }}</text><UiIcon name="chevron" class="more-chevron" :class="{ open: moreOpen }" />
    </button>
    <view v-if="moreOpen" class="more-body">
      <button class="studio-entry rise" role="button" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" style="animation-delay: 560ms" @tap="go('pages/studio/index')">
        <view class="studio-copy"><text class="studio-title">给今天这身打个分</text><text class="studio-sub">不用衣橱：点几个颜色，马上告诉你亮点和怎么更好</text></view><UiIcon name="arrow" />
      </button>
      <view v-if="session.user?.isAnonymous" class="guest-note">
        <text>衣橱现在只保存在这台设备上</text>
        <button class="subtle-button" @tap="openAccount">登录保留</button>
      </view>
      <view v-if="session.user && unlocked" class="tools">
        <button class="tool" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="openSegment('outfits', 'packing')"><text class="tool-name">出行清单</text><text class="tool-desc">按天数和天气挑衣服</text></button>
        <button class="tool tool-right" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="openSegment('wardrobe', 'check')"><text class="tool-name">买前参考</text><text class="tool-desc">买之前先查一下</text></button>
        <button class="tool" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="openSegment('wardrobe', 'health')"><text class="tool-name">体检和补衣建议</text><text class="tool-desc">缺什么、再添哪三件</text></button>
        <button class="tool tool-right" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="openSegment('wardrobe', 'season')"><text class="tool-name">换季整理</text><text class="tool-desc">该收起或拿出的衣服</text></button>
        <button class="tool" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="go('pages/wardrobe/starter')"><text class="tool-name">勾选建衣橱</text><text class="tool-desc">不用拍照，点一下就算有</text></button>
        <button class="tool tool-right" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="go('pages/wardrobe/batch')"><text class="tool-name">批量添加</text><text class="tool-desc">一次选多张照片</text></button>
      </view>
      <view class="banner">
        <swiper class="banner-swiper" @touchstart="blockSwipe" circular :autoplay="banners.length > 1" :interval="5000" :duration="500" @change="onBannerChange">
          <swiper-item v-for="slide in banners" :key="slide.id">
            <view class="slide" :class="{ 'slide-hero': slide.kind === 'hero' }" @tap="openSlide(slide)">
              <image class="slide-image" :src="slide.image" mode="aspectFill" :aria-label="slide.alt" />
              <view v-if="slide.kind === 'hero'" class="hero-copy">
                              <view class="hero-title" role="heading" aria-level="1">
                  <text class="rise" style="animation-delay: 300ms">今天出门，</text>
                  <text class="rise" style="animation-delay: 400ms">穿什么？</text>
                </view>
                <text class="hero-description rise" style="animation-delay: 500ms">不用先录衣橱，选个场合就知道大体怎么穿；有衣服会优先用你的。</text>
              </view>
              <text v-else class="ad-mark">广告</text>
            </view>
          </swiper-item>
        </swiper>
        <view v-if="banners.length > 1" class="dots" aria-hidden="true">
          <view v-for="(slide, index) in banners" :key="slide.id" class="dot" :class="{ on: index === bannerIndex }" />
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.streak { color:var(--muted); font-size:13px; line-height:20px; font-variant-numeric:tabular-nums; }
.locate-link { display:block; width:auto; min-height:44px; margin:0; padding:0; border:0; background:transparent; color:var(--secondary); font-size:12px; line-height:18px; text-align:left; text-decoration:underline; }
.more-toggle { display:flex; align-items:center; justify-content:space-between; gap:12px; width:100%; min-height:48px; margin:24px 0 0; padding:0 4px; border:0; border-top:1px solid var(--line); border-radius:0; background:transparent; color:var(--secondary); font-size:14px; text-align:left; }
.more-chevron { --icon-size:16px; transform:rotate(90deg); transition:transform var(--motion-fast) var(--ease-out); opacity:.6; }
.more-chevron.open { transform:rotate(-90deg); }
.more-body { padding-bottom:8px; }
.dashboard { padding-top:16px; }
.masthead { display:flex; align-items:center; justify-content:space-between; column-gap:12px; margin-bottom:16px; }
.app-name { font-size:15px; font-weight:500; line-height:24px; color:var(--secondary); letter-spacing:.02em; font-variant-numeric:tabular-nums; }
.subtle-button { display:inline-flex; justify-content:center; align-items:center; gap:8px; width:auto; min-height:44px; padding:0 12px; border-radius:var(--radius-sm); background:transparent; color:var(--ink); font-size:14px; line-height:20px; }
.subtle-button { color:var(--secondary); --icon-size:14px; }

/* 封面：照片缓慢漂移，字压在图里留空的那面墙上。以后加广告，在 utils/banners.ts 里加一项 */
.banner { position:relative; height:280px; overflow:hidden; border-radius:var(--radius); background:var(--raised); }
.banner-swiper { width:100%; height:100%; }
.slide { position:relative; width:100%; height:100%; overflow:hidden; }
.slide-image { display:block; position:absolute; inset:0; width:100%; height:100%; }
.slide-hero .slide-image { transform-origin:75% 70%; animation:drift 22s ease-in-out infinite alternate; }
.hero-copy { position:absolute; top:22px; left:20px; right:38%; color:var(--ink); }
.hero-kicker { display:flex; align-items:center; gap:8px; font-size:12px; line-height:16px; color:var(--secondary); letter-spacing:.04em; }
.hero-kicker::before { content:""; width:6px; height:6px; border-radius:50%; background:var(--accent); }
.hero-title { margin-top:10px; font-family:var(--display-font); font-size:30px; line-height:40px; font-weight:500; letter-spacing:.02em; }
.hero-title text { display:block; white-space:nowrap; }
.hero-description { display:none; }
.ad-mark { position:absolute; right:8px; bottom:8px; padding:0 6px; border-radius:4px; background:rgba(21,23,26,.55); color:var(--surface); font-size:12px; line-height:16px; }
.dots { position:absolute; left:20px; bottom:12px; display:flex; gap:6px; }
.dot { width:6px; height:6px; border-radius:3px; background:rgba(21,23,26,.28); transition:width 300ms var(--ease-out), background-color 300ms var(--ease-out); }
.dot.on { width:18px; background:var(--ink); }
.studio-entry { display:flex; align-items:center; justify-content:space-between; gap:12px; width:100%; min-height:64px; margin:8px 0 0; padding:10px 16px; border:1px solid var(--line-strong); border-radius:var(--radius-sm); background:var(--surface); color:var(--ink); text-align:left; --icon-size:18px; }
.studio-copy { min-width:0; flex:1; }
.studio-title { display:block; font-size:15px; line-height:22px; font-weight:600; }
.studio-sub { display:block; font-size:12px; line-height:18px; color:var(--muted); }
.hero-actions { display:grid; grid-template-columns:minmax(0,1.3fr) minmax(0,1fr); gap:8px; margin-top:12px; }
.main-action,.add-action { display:inline-flex; align-items:center; justify-content:center; gap:8px; width:100%; min-width:0; min-height:52px; margin:0; padding:0 16px; border:1px solid transparent; border-radius:var(--radius-sm); font-size:15px; line-height:20px; white-space:nowrap; --icon-size:18px; }
.main-action { background:var(--ink); color:var(--surface); }
.add-action { border-color:var(--line-strong); background:transparent; color:var(--ink); }

/* 今日条件：只在上下各一条发丝线，格与格之间一条竖线 */
.today-strip { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); margin-top:28px; border-top:1px solid var(--ink); border-bottom:1px solid var(--line); }
.today-strip.is-guest { grid-template-columns:minmax(0,5fr) minmax(0,6fr); }
.strip-cell { display:flex; flex-direction:column; align-items:flex-start; min-width:0; margin:0; padding:16px 12px 16px 0; border:0; border-radius:0; background:transparent; text-align:left; line-height:normal; color:var(--ink); }
.strip-cell + .strip-cell { padding-left:16px; border-left:1px solid var(--line); }
.strip-label { display:flex; align-items:center; justify-content:space-between; gap:4px; width:100%; min-height:28px; }
.strip-label-main { display:flex; align-items:center; gap:4px; min-width:0; font-size:12px; font-weight:400; line-height:20px; color:var(--muted); --icon-size:16px; }
.refresh-button { display:flex; align-items:center; justify-content:center; width:44px; min-height:44px; margin:-8px -12px -8px 0; padding:0; border-radius:var(--radius-sm); background:transparent; --icon-size:16px; }
.spinning { animation:spin 900ms linear infinite; }
@keyframes spin { to { transform:rotate(360deg); } }
.strip-figure { display:block; margin-top:4px; font-family:var(--display-font); font-size:32px; line-height:40px; font-weight:500; color:var(--ink); font-variant-numeric:tabular-nums; }
.figure-weather { color:var(--accent); }
.strip-title { display:block; margin-top:4px; font-family:var(--display-font); font-size:20px; line-height:32px; font-weight:500; }
.strip-note { display:block; margin-top:4px; font-size:12px; line-height:16px; color:var(--muted); }
.entry-button { margin:8px 0 -8px -12px; gap:4px; --icon-size:16px; }
.guest-note { display:flex; align-items:center; flex-wrap:wrap; gap:0 4px; margin-top:4px; color:var(--muted); font-size:12px; }
.continue { width:100%; min-height:48px; display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:16px; padding:12px 16px; border:0; border-radius:var(--radius-sm); background:var(--brand-soft); color:var(--ink); font-size:14px; text-align:left; --icon-size:16px; }

/* 昨天穿着的反馈、今明日程：一行就够，不抢首页的位置 */
.feel { margin-top:20px; padding:16px 0; border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
.feel-q { display:block; font-size:15px; line-height:22px; font-weight:500; }
.feel-btns { display:flex; gap:8px; margin-top:12px; }
.plan-row { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:20px; padding:12px 0; border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
.plan-copy { min-width:0; }
.plan-when { display:block; color:var(--accent); font-size:12px; line-height:18px; letter-spacing:.04em; }
.plan-title { display:block; font-size:16px; line-height:24px; font-weight:500; overflow-wrap:anywhere; }
/* 常用工具：两列发丝线格子，只有名字和一句话 */
.unlock { display:flex; align-items:center; gap:12px; margin-top:20px; padding:14px 16px; border:1px solid var(--line-strong); border-radius:var(--radius, 8px); background:var(--surface, #fff); }
.unlock-copy { flex:1; min-width:0; }
.unlock-title { display:block; color:var(--ink); font-size:15px; line-height:22px; font-weight:500; }
.unlock-sub { display:block; margin-top:2px; color:var(--muted); font-size:12px; line-height:18px; }
.tools { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); margin-top:28px; border-top:1px solid var(--line); }
.tool { display:flex; flex-direction:column; align-items:flex-start; min-width:0; margin:0; padding:14px 12px 14px 0; border:0; border-bottom:1px solid var(--line); border-radius:0; background:transparent; text-align:left; color:var(--ink); }
.tool.tool-right { padding-left:16px; border-left:1px solid var(--line); }
.tool-name { display:block; font-size:15px; line-height:22px; font-weight:600; }
.tool-desc { display:block; margin-top:2px; font-size:12px; line-height:18px; color:var(--muted); }

/* 分区：标题 + 右侧小链接，内容直接排在下面 */
.collection,.common-section { margin-top:0; }
.section-header { display:flex; justify-content:space-between; align-items:center; gap:12px; margin:28px 0 0; }
.section-title { font-size:19px; line-height:28px; font-weight:600; letter-spacing:-.01em; }
.error-note { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:24px; color:var(--danger); font-size:14px; }
.empty { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0 12px; min-height:64px; padding:8px 0; color:var(--muted); font-size:14px; }

/* 衣物：横向滑动的一排照片，名字和色点放在照片下面 */
.rail { margin:12px -32px 0; white-space:nowrap; }
.rail-track { display:flex; gap:12px; padding:0 32px; }
.clothing { flex:none; width:136px; min-width:0; margin:0; padding:0; border:0; border-radius:0; background:transparent; overflow:visible; text-align:left; }
.clothing-image { position:relative; overflow:hidden; aspect-ratio:4 / 5; width:100%; border-radius:var(--radius-sm); background:var(--raised); }
.clothing-image :deep(.private-image),.clothing-image :deep(.private-image-placeholder) { position:absolute; inset:0; width:100%; height:100%; }
.no-photo { width:100%; height:100%; display:flex; align-items:center; justify-content:center; padding:12px; color:var(--muted); font-size:12px; }
.clothing-copy { padding:8px 0 0; }
.clothing-name { display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:14px; font-weight:500; line-height:22px; }
.clothing-meta { display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; margin-top:2px; font-size:12px; line-height:20px; color:var(--muted); }

@media (hover:hover) and (pointer:fine) {
  .subtle-button:hover { background:var(--raised); }
  .main-action:hover { background:#2c3036; }
  .add-action:hover { background:var(--raised); }
  .count-cell:hover { background:var(--raised); }
  .clothing:hover .clothing-image { box-shadow:0 0 0 1px var(--line-strong); }
}
@media (min-width:768px) {
  .banner { height:400px; }
  .slide-hero { background:var(--raised); }
  .slide-hero .slide-image { left:40%; width:60%; }
  .hero-copy { top:0; bottom:0; left:56px; right:60%; display:flex; flex-direction:column; justify-content:center; }
  .hero-kicker { font-size:13px; }
  .hero-title { margin-top:16px; font-size:clamp(40px, 4.5vw, 64px); line-height:1.2; }
  .hero-description { display:block; max-width:320px; margin-top:16px; font-size:15px; line-height:1.8; color:var(--secondary); }
  .hero-actions { grid-template-columns:repeat(2,max-content); }
  .clothing { width:168px; }
}
@media (max-width:640px) {
  .dashboard { padding-top:12px; }
  .masthead { margin-bottom:12px; }
  .today-strip { margin-top:24px; }
  .strip-cell { padding:12px 8px 12px 0; }
  .strip-cell + .strip-cell { padding-left:12px; }
  .strip-figure { font-size:28px; line-height:36px; }
  .strip-title { font-size:18px; line-height:28px; }
  .refresh-button { margin:-8px -8px -8px 0; }
  .section-header { margin-top:24px; }
  .rail { margin-left:-16px; margin-right:-16px; }
  .rail-track { padding:0 16px; }
}
/* #ifdef MP-WEIXIN */
.masthead { flex-wrap:nowrap; column-gap:4px; }
/* #endif */
@media (max-width:359px) {
  .strip-figure { font-size:24px; }
  .strip-title { font-size:16px; }
  .entry-button { font-size:12px; }
}
@media (prefers-reduced-motion: reduce) {
  .slide-hero .slide-image,.spinning { animation:none; }
}
</style>
