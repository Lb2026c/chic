<script setup lang="ts">
import { onLoad, onShow } from "@dcloudio/uni-app";
import { computed, ref } from "vue";
import type { Scene } from "../../types/api";
import { listScenes } from "../../services/scenes";
import { go } from "../../utils/navigation";
import UiIcon from "../../components/UiIcon.vue";

const scenes = ref<Scene[]>([]);
const loading = ref(false);
const error = ref("");
const category = ref("");
const groups = [
  { key: "", label: "全部场合" }, { key: "work", label: "工作面试" },
  { key: "formal", label: "重要仪式" }, { key: "social", label: "约会聚会" },
  { key: "life", label: "日常出行" }, { key: "festival", label: "节日相聚" },
];
const filtered = computed(() => category.value ? scenes.value.filter((item) => item.category === category.value) : scenes.value);
const formalityLabels = ["", "轻松日常", "自在得体", "简洁专业", "正式稳妥", "庄重仪式"];
function categoryInfo(key: string) { return groups.find((item) => item.key === key) ?? groups[0]; }
onLoad((query) => { if (query?.category && groups.some((g) => g.key === query.category)) category.value = String(query.category); });
onShow(() => { if (!scenes.value.length) void load(); });
async function load() {
  if (loading.value) return;
  loading.value = true; error.value = "";
  try { scenes.value = await listScenes(); }
  catch (e) { error.value = e instanceof Error ? e.message : "暂时无法读取场景"; }
  finally { loading.value = false; }
}
function select(scene: Scene) { go(`pages/recommendations/index?code=${encodeURIComponent(scene.code)}`); }
</script>

<template>
  <view class="screen scenes-screen">
    <view class="editorial-heading">
      <text class="editorial-title" role="heading" aria-level="1">选择场合</text>
      <text class="editorial-deck">从日常通勤到重要仪式，按场合找搭配</text>
    </view>
    <scroll-view scroll-x class="filters"><view class="filter-row"><button v-for="group in groups" :key="group.key" class="filter-pill motion-selection" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" :class="{ active: category === group.key }" :aria-pressed="category === group.key" @tap="category = group.key">{{ group.label }}<text class="filter-count">{{ group.key ? scenes.filter(s => s.category === group.key).length : scenes.length }}</text></button></view></scroll-view>
    <view class="list-heading"><text>{{ categoryInfo(category).label }}</text><text>{{ filtered.length }} 个场合</text></view>
    <view v-if="loading" class="state" role="status">正在加载场合…</view>
    <view v-else-if="error" class="state" role="alert"><text class="state-title">加载失败</text><text class="state-description">{{ error }}</text><button class="retry" @tap="load">重新加载</button></view>
    <view v-else :key="category" class="scene-list">
      <button v-for="(scene, index) in filtered" :key="scene.id" class="scene-card editorial-interactive" :class="{ 'editorial-enter': index < 4 }" :style="index < 4 ? { animationDelay: `calc(${index} * var(--motion-stagger))` } : undefined" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="select(scene)">
        <view class="card-top"><text class="scene-name">{{ scene.name }}</text><view class="card-arrow"><UiIcon name="arrow" /></view></view>
        <text v-if="scene.description" class="scene-description">{{ scene.description }}</text>
        <view class="card-bottom"><text>{{ formalityLabels[scene.formality] || '场合着装' }}</text><text>{{ categoryInfo(scene.category).label }}</text></view>
      </button>
      <view v-if="!filtered.length" class="state"><text>这个分类暂无场合</text><button class="retry" @tap="category = ''">查看全部</button></view>
    </view>
    <text class="footnote">着装要求以实际场所为准</text>
  </view>
</template>

<style scoped>
.scenes-screen {
  --muted: #626c66;
  padding-top: 24px;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 15px;
}
button { box-sizing: border-box; margin: 0; font-family: inherit; letter-spacing: 0; }
button::after { border: 0; }
button:focus-visible { outline: 2px solid var(--brand); outline-offset: 4px; }
.filters { width: 100%; white-space: nowrap; }
.filter-row { display: flex; gap: 8px; padding: 4px 0 8px; }
.filter-pill { flex-shrink: 0; width: auto; display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: var(--radius-sm, 8px); background: var(--surface); color: var(--muted); font-size: 14px; font-weight: 400; line-height: 20px; }
.filter-pill.active { background: var(--brand-soft); color: var(--brand); border-color: var(--line-strong); }
.filter-count { color: var(--muted); font-size: 12px; font-weight: 400; font-variant-numeric: tabular-nums; }
.list-heading { display: flex; justify-content: space-between; gap: 12px; margin: 20px 0 12px; font-size: 12px; line-height: 20px; color: var(--muted); font-variant-numeric: tabular-nums; }
.list-heading text:first-child { font-size: 14px; color: var(--ink); font-weight: 500; }
.scene-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.scene-card { width: 100%; display: flex; flex-direction: column; min-height: 152px; padding: 20px; border: 1px solid var(--line); border-radius: var(--radius, 12px); background: var(--surface); color: var(--ink); font-weight: 400; text-align: left; line-height: 24px; }
.card-top { display: flex; align-items: center; gap: 8px; }
.card-arrow { flex-shrink: 0; margin-left: auto; }
.scene-name { min-width: 0; font-family: var(--display-font); font-size: 21px; font-weight: 500; overflow-wrap: anywhere; }
.scene-description { display: block; margin-top: 8px; font-size: 14px; line-height: 24px; color: var(--muted); }
.card-bottom { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-top: auto; padding-top: 16px; color: var(--muted); font-size: 12px; line-height: 20px; }
.state { grid-column: 1 / -1; padding: 24px; border: 1px solid var(--line); border-radius: var(--radius, 12px); text-align: center; color: var(--muted); font-size: 15px; background: var(--surface); }
.state-title { display: block; font-size: 16px; font-weight: 600; color: var(--ink); }
.state-description { display: block; font-size: 14px; line-height: 24px; margin-top: 8px; }
.retry { display: flex; align-items: center; justify-content: center; margin: 16px auto 0; width: auto; padding: 8px 20px; min-height: 44px; border: 1px solid var(--line); border-radius: var(--radius-sm, 8px); background: var(--canvas); color: var(--brand); font-size: 15px; line-height: 24px; }
.footnote { display: block; font-size: 12px; line-height: 20px; color: var(--muted); margin-top: 20px; }
@media (min-width: 1000px) { .scene-list { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 620px) {
  .scene-list { grid-template-columns: 1fr; gap: 8px; }
  .scene-card { min-height: 116px; padding: 14px; }
  .scene-name { font-size: 19px; }
  .card-bottom { padding-top: 8px; }
}
</style>
