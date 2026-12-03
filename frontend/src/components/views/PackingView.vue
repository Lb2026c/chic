<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { buildPackingList, type PackingResult } from "../../services/insights";
import { getForecast } from "../../services/weather";
import { go, toast } from "../../utils/navigation";
import ItemThumb from "../ItemThumb.vue";

const days = ref(3);
const tempMin = ref(15);
const tempMax = ref(24);
const rain = ref(false);
const purpose = ref<"trip" | "business" | "outdoor">("trip");
const purposes = [{ key: "trip", label: "旅行" }, { key: "business", label: "出差" }, { key: "outdoor", label: "户外" }] as const;
const busy = ref(false);
const error = ref("");
const result = ref<PackingResult | null>(null);
const checked = ref<Record<string, boolean>>({});

const essentials = computed(() => ["证件和钱包", "手机和充电器", "洗漱用品", "常用药", ...(rain.value ? ["雨伞"] : [])]);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
// 用户自己调过气温之后，晚到的预报不能再把它改回去
let touched = false;
function stepMin(delta: number) { touched = true; tempMin.value = clamp(tempMin.value + delta, -30, 45); if (tempMax.value < tempMin.value) tempMax.value = tempMin.value; }
function stepMax(delta: number) { touched = true; tempMax.value = clamp(tempMax.value + delta, -30, 50); if (tempMin.value > tempMax.value) tempMin.value = tempMax.value; }

// 出行的目的地和日期可能和现在不一样，所以气温仍然能调；但进来时先按当前位置明天的预报填好，不用从零开始
async function useTomorrow(quiet = false) {
  try {
    const weather = await getForecast("tomorrow");
    if (quiet && touched) return;
    if (weather.tempMin == null || weather.tempMax == null) { if (!quiet) toast("暂时没有天气预报，请手动填写"); return; }
    tempMin.value = Math.round(weather.tempMin); tempMax.value = Math.round(weather.tempMax);
    rain.value = (weather.precipMm ?? 0) > 0.5 || /雨/.test(weather.text ?? "");
    touched = false;
    if (!quiet) toast(`已填入 ${weather.city} 明天的预报`);
  } catch { if (!quiet) toast("天气读取失败，请手动填写"); }
}
onMounted(() => { void useTomorrow(true); });
async function generate() {
  if (busy.value) return;
  busy.value = true; error.value = ""; checked.value = {};
  try { result.value = await buildPackingList({ days: days.value, tempMin: tempMin.value, tempMax: tempMax.value, rain: rain.value, purpose: purpose.value }); }
  catch (e) { error.value = e instanceof Error ? e.message : "生成失败，请重试"; }
  finally { busy.value = false; }
}
function toggle(key: string) { checked.value = { ...checked.value, [key]: !checked.value[key] }; }
</script>

<template>
  <view>
    <text class="fx-note lead">按天数和天气，从衣橱里挑出件数最少、又能互相搭配的一组。待洗、已收起和不合季节的衣物不会选。</text>

    <view class="form">
      <view class="row"><text class="row-label">出行天数</text><view class="stepper"><button class="step" :disabled="days <= 1" @tap="days = days - 1">−</button><text class="val">{{ days }} 天</text><button class="step" :disabled="days >= 30" @tap="days = days + 1">+</button></view></view>
      <view class="row"><text class="row-label">最低气温</text><view class="stepper"><button class="step" @tap="stepMin(-1)">−</button><text class="val">{{ tempMin }}°</text><button class="step" @tap="stepMin(1)">+</button></view></view>
      <view class="row"><text class="row-label">最高气温</text><view class="stepper"><button class="step" @tap="stepMax(-1)">−</button><text class="val">{{ tempMax }}°</text><button class="step" @tap="stepMax(1)">+</button></view></view>
      <button class="fx-text-btn fill" @tap="useTomorrow()">按当前位置明天的预报重新填写</button>
    </view>

    <text class="fx-label">这趟是</text>
    <view class="fx-chips">
      <button v-for="option in purposes" :key="option.key" class="fx-chip" :class="{ on: purpose === option.key }" :aria-pressed="purpose === option.key" @tap="purpose = option.key">{{ option.label }}</button>
      <button class="fx-chip" :class="{ on: rain }" :aria-pressed="rain" @tap="rain = !rain">有雨</button>
    </view>
    <button class="fx-btn block generate" :disabled="busy" @tap="generate">{{ busy ? '正在挑选…' : '生成清单' }}</button>
    <text v-if="error" class="fx-error" role="alert">{{ error }}</text>

    <view v-if="result" class="result">
      <text class="headline">带 {{ result.groups.reduce((sum, group) => sum + group.items.length, 0) }} 件，能搭出 {{ result.outfits }} 套</text>
      <text class="fx-note">按 {{ result.seasons.join('、') }}季的衣物挑选。点一下可以勾掉已经收好的。</text>

      <view v-for="group in result.groups" :key="group.category" class="fx-section">
        <text class="fx-title">{{ group.label }} <text class="need">{{ group.items.length }} / {{ group.need }}</text></text>
        <view v-if="group.items.length" class="fx-list">
          <view v-for="item in group.items" :key="item.id" class="fx-row pick" :class="{ done: checked[`i${item.id}`] }" @tap="toggle(`i${item.id}`)">
            <view class="box" :class="{ on: checked[`i${item.id}`] }" />
            <ItemThumb :item="item" :width="40" />
            <view class="pick-copy"><text class="pick-name">{{ item.name }}</text><text v-if="item.colorName" class="fx-note">{{ item.colorName }}</text></view>
          </view>
        </view>
        <view v-if="group.missing" class="miss"><text>还差 {{ group.missing }} 件{{ group.label }}。可以补一件，或者把别的衣物带上。</text><button v-if="group.items.length === 0" class="fx-text-btn" @tap="go('pages/wardrobe/edit')">去添加</button></view>
      </view>

      <view v-if="result.notes.length" class="fx-section">
        <text class="fx-title">提示</text>
        <view class="fx-list"><view v-for="note in result.notes" :key="note" class="fx-row"><text>{{ note }}</text></view></view>
      </view>

      <view class="fx-section">
        <text class="fx-title">随身物品</text>
        <view class="fx-list">
          <view v-for="name in essentials" :key="name" class="fx-row pick" :class="{ done: checked[`e${name}`] }" @tap="toggle(`e${name}`)"><view class="box" :class="{ on: checked[`e${name}`] }" /><text>{{ name }}</text></view>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.lead { margin-top:0; }
.form { margin-top:12px; border-top:1px solid var(--line); }
.row { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:56px; border-bottom:1px solid var(--line); }
.row-label { font-size:15px; }
.stepper { display:flex; align-items:center; gap:4px; }
.step { width:44px; height:44px; min-height:44px; margin:0; padding:0; border:1px solid var(--line-strong); border-radius:50%; background:transparent; color:var(--ink); font-size:20px; font-weight:400; line-height:42px; }
.val { min-width:64px; text-align:center; font-family:var(--display-font); font-size:20px; font-weight:500; }
.fill { margin-top:4px; padding-left:0; }
.generate { margin-top:24px; }
.result { margin-top:32px; padding-top:8px; border-top:1px solid var(--ink); }
.headline { display:block; margin-top:16px; font-family:var(--display-font); font-size:26px; line-height:36px; font-weight:500; }
.need { margin-left:8px; font-size:13px; font-weight:400; color:var(--muted); }
.pick { cursor:pointer; transition:opacity 200ms var(--ease-out); }
.pick.done { opacity:.4; }
.box { flex:none; width:18px; height:18px; border:1.5px solid var(--line-strong); border-radius:4px; transition:background-color 200ms var(--ease-out), border-color 200ms var(--ease-out); }
.box.on { background:var(--ink); border-color:var(--ink); }
.pick-copy { min-width:0; flex:1; }
.pick-name { display:block; font-size:15px; line-height:22px; font-weight:500; }
.miss { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:12px 0; border-bottom:1px solid var(--line); color:var(--accent); font-size:14px; line-height:22px; }
</style>
