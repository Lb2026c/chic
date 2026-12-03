<script setup lang="ts">
import { onMounted, ref } from "vue";
import { getSeasonPlan, type SeasonPlan } from "../../services/insights";
import { setItemState } from "../../services/wardrobe";
import { go, toast } from "../../utils/navigation";
import ItemThumb from "../ItemThumb.vue";

const plan = ref<SeasonPlan | null>(null);
const loading = ref(true);
const acting = ref(false);
const error = ref("");

async function load() {
  try { plan.value = await getSeasonPlan(); error.value = ""; }
  catch (e) { error.value = e instanceof Error ? e.message : "读取失败，请重试"; }
  finally { loading.value = false; }
}
onMounted(load);
function retry() { loading.value = true; error.value = ""; void load(); }

async function apply(ids: number[], stored: boolean) {
  if (acting.value || !ids.length) return;
  acting.value = true;
  try {
    await setItemState(ids, { stored });
    toast(stored ? `已收起 ${ids.length} 件` : `已取出 ${ids.length} 件`);
    await load();
  } catch (e) { toast(e instanceof Error ? e.message : "操作失败"); }
  finally { acting.value = false; }
}
</script>

<template>
  <view>
    <view v-if="loading" class="fx-note" role="status">正在整理…</view>
    <view v-else-if="error" class="fx-empty"><text class="fx-error" role="alert">{{ error }}</text><button class="fx-btn small" @tap="retry">重试</button></view>
    <template v-else-if="plan">
      <text class="headline">现在是{{ plan.currentLabel }}季</text>
      <text class="fx-note">{{ plan.upcoming === plan.current ? `整个月都是${plan.currentLabel}季` : `下个月起入${plan.upcomingLabel}季` }}。收起的衣物不会出现在推荐里，随时能在衣橱的“收纳中”找到。</text>

      <view v-if="plan.bringOut.length" class="fx-section">
        <view class="head"><view><text class="fx-title">该拿出来了</text><text class="fx-note">{{ plan.bringOut.length }} 件正当季或快到季的衣物还收着</text></view><button class="fx-btn small" :disabled="acting" @tap="apply(plan.bringOut.map((item) => item.id), false)">全部取出</button></view>
        <view class="fx-grid"><view v-for="item in plan.bringOut" :key="item.id" class="cap" @tap="go(`pages/wardrobe/edit?id=${item.id}`)"><ItemThumb :item="item" :width="64" /><text class="cap-name">{{ item.name }}</text></view></view>
      </view>

      <view v-if="plan.store.length" class="fx-section">
        <view class="head"><view><text class="fx-title">可以收起来</text><text class="fx-note">{{ plan.store.length }} 件不是{{ plan.currentLabel }}季和{{ plan.upcomingLabel }}季穿的</text></view><button class="fx-btn ghost small" :disabled="acting" @tap="apply(plan.store.map((item) => item.id), true)">全部收起</button></view>
        <view class="fx-grid"><view v-for="item in plan.store" :key="item.id" class="cap" @tap="go(`pages/wardrobe/edit?id=${item.id}`)"><ItemThumb :item="item" :width="64" /><text class="cap-name">{{ item.name }}</text></view></view>
      </view>

      <view v-if="!plan.bringOut.length && !plan.store.length" class="fx-empty">
        <text>现在没有需要整理的衣物。给衣物填上适合的季节，这里才能判断哪些该收、哪些该拿出来。</text>
      </view>
    </template>
  </view>
</template>

<style scoped>
.headline { display:block; font-family:var(--display-font); font-size:28px; line-height:40px; font-weight:500; }
.head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
.head > view { min-width:0; }
.cap { width:64px; }
.cap-name { display:block; margin-top:6px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:12px; line-height:18px; }
</style>
