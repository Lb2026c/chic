<script setup lang="ts">
import { onMounted, ref, computed, watch } from "vue";
import type { Scene } from "../../types/api";
import { listScenes } from "../../services/scenes";
import { go } from "../../utils/navigation";
import SwatchStrip from "../SwatchStrip.vue";
import UiIcon from "../UiIcon.vue";
import ChoiceField from "../ChoiceField.vue";
import { FALLBACK_SCENES, searchScenes } from "../../utils/sceneSearch";

const props = withDefaults(defineProps<{ initialCategory?: string }>(), { initialCategory: "" });
const scenes = ref<Scene[]>([]);
const loading = ref(false);
const error = ref("");
const category = ref("");
const groups = [
  { key: "", label: "全部场合" }, { key: "work", label: "工作面试" },
  { key: "formal", label: "重要仪式" }, { key: "social", label: "约会聚会" },
  { key: "life", label: "日常出行" }, { key: "festival", label: "节日相聚" },
];
const sceneOptions = computed(() => groups.filter((group) => group.key).map((group) => ({ key: group.key, label: group.label, count: scenes.value.filter((scene) => scene.category === group.key).length })));
function setCategory(value: string | string[]) { category.value = typeof value === "string" ? value : ""; }
const query = ref("");
const searching = computed(() => query.value.trim().length > 0);
const matched = computed(() => searchScenes(scenes.value, query.value));
const filtered = computed(() => (category.value ? matched.value.filter((item) => item.category === category.value) : matched.value));
const fallback = computed(() => FALLBACK_SCENES.map((code) => scenes.value.find((item) => item.code === code)).filter((item): item is Scene => !!item));
const formalityLabels = ["", "轻松日常", "自在得体", "简洁专业", "正式稳妥", "庄重仪式"];
watch(() => props.initialCategory, (value) => { if (value !== undefined && groups.some((group) => group.key === value)) category.value = value; }, { immediate: true });
onMounted(() => { if (!scenes.value.length) void load(); });
async function load() {
  if (loading.value) return;
  loading.value = true; error.value = "";
  try { scenes.value = await listScenes(); }
  catch (e) { error.value = e instanceof Error ? e.message : "暂时无法读取场景"; }
  finally { loading.value = false; }
}
function select(scene: Scene) { go(`pages/guide/index?scene=${encodeURIComponent(scene.code)}`); }
</script>

<template>
  <view class="scenes-view">
    <view class="search-box">
      <UiIcon name="search" />
      <input v-model="query" class="search-input" confirm-type="search" placeholder="搜场合：相亲、海边、面试、下雨…" maxlength="30" />
      <button v-if="query" class="search-clear" @tap="query = ''">清除</button>
    </view>
    <ChoiceField label="场合类型" :options="sceneOptions" :model-value="category" empty="全部场合" clearable @update:model-value="setCategory" />
    <view v-if="loading" class="state" role="status">正在加载场合…</view>
    <view v-else-if="error" class="state" role="alert"><text class="state-title">加载失败</text><text class="state-description">{{ error }}</text><button class="retry" @tap="load">重新加载</button></view>
    <view v-else :key="category" class="scene-list">
      <button v-for="(scene, index) in filtered" :key="scene.id" class="scene-card editorial-interactive rise" :style="{ animationDelay: `${Math.min(index, 8) * 50}ms` }" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="select(scene)">
        <view class="card-top"><text class="scene-name">{{ scene.name }}</text><view class="card-arrow"><UiIcon name="arrow" /></view></view>
        <text v-if="scene.description" class="scene-description">{{ scene.description }}</text>
        <view class="scene-swatches"><SwatchStrip :colors="scene.palette" /></view>
        <view class="card-bottom"><text>{{ formalityLabels[scene.formality] || '场合着装' }}</text></view>
      </button>
      <view v-if="!filtered.length" class="state">
        <text class="state-title">{{ searching ? `没有「${query.trim()}」这个场合` : '这个分类暂无场合' }}</text>
        <text v-if="searching" class="state-description">换个说法试试，或者先看看这几个常用的。</text>
        <template v-if="searching">
          <button v-for="scene in fallback" :key="scene.code" class="retry" @tap="select(scene)">{{ scene.name }}</button>
        </template>
        <button class="retry" @tap="category = ''; query = ''">查看全部</button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.scenes-view {
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 15px;
}
button { box-sizing: border-box; margin: 0; font-family: inherit; letter-spacing: 0; }
button::after { border: 0; }
button:focus-visible { outline: 2px solid var(--brand); outline-offset: 4px; }
.search-box { display: flex; align-items: center; gap: 8px; min-height: 48px; margin-bottom: 4px; padding: 0 12px; border: 1px solid var(--line); border-radius: var(--radius-sm, 8px); background: var(--surface); }
.search-input { flex: 1; min-width: 0; height: 48px; color: var(--ink); font-size: 15px; }
.search-clear { width: auto; min-height: 44px; margin: 0; padding: 0 8px; border: 0; background: transparent; color: var(--muted); font-size: 13px; line-height: 44px; }
.scene-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 40px; }
.scenes-view .scene-card.editorial-interactive:hover { background-color: transparent; border-color: var(--line-strong); }
.scene-card { width: 100%; display: flex; flex-direction: column; min-height: 0; padding: 20px 0; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; background: transparent; color: var(--ink); font-weight: 400; text-align: left; line-height: 24px; }
.card-top { display: flex; align-items: center; gap: 8px; }
.card-arrow { flex-shrink: 0; margin-left: auto; }
.scene-name { min-width: 0; font-family: var(--display-font); font-size: 21px; font-weight: 500; overflow-wrap: anywhere; }
.scene-description { display: block; margin-top: 8px; font-size: 14px; line-height: 24px; color: var(--muted); }
.scene-swatches { margin-top: 12px; }
.card-bottom { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-top: auto; padding-top: 16px; color: var(--muted); font-size: 12px; line-height: 20px; }
.state { grid-column: 1 / -1; padding: 24px; border: 1px solid var(--line); border-radius: var(--radius, 12px); text-align: center; color: var(--muted); font-size: 15px; background: var(--surface); }
.state-title { display: block; font-size: 16px; font-weight: 500; color: var(--ink); }
.state-description { display: block; font-size: 14px; line-height: 24px; margin-top: 8px; }
.retry { display: flex; align-items: center; justify-content: center; margin: 16px auto 0; width: auto; padding: 8px 20px; min-height: 44px; border: 1px solid var(--line); border-radius: var(--radius-sm, 8px); background: var(--canvas); color: var(--brand); font-size: 15px; line-height: 24px; }
@media (min-width: 1000px) { .scene-list { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 620px) {
  .scene-list { grid-template-columns: 1fr; gap: 8px; }
  .scene-card { min-height: 0; padding: 16px 0; }
  .scene-name { font-size: 19px; }
  .card-bottom { padding-top: 8px; }
}
</style>
