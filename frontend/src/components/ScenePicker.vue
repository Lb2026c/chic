<script setup lang="ts">
// 选场合：页面上只留一行当前场合，点开弹窗搜索或按分类挑。场合多了也不会挤满屏幕。
import { computed, ref } from "vue";
import type { Scene } from "../types/api";
import { FALLBACK_SCENES, SCENE_GROUPS, searchScenes } from "../utils/sceneSearch";
import ChoiceSheet from "./ChoiceSheet.vue";
import UiIcon from "./UiIcon.vue";

const props = defineProps<{ scenes: Scene[]; modelValue: string; favorites?: string[] }>();
const emit = defineEmits<{ (event: "update:modelValue", value: string): void }>();
const open = ref(false);
const query = ref("");
const current = computed(() => props.scenes.find((scene) => scene.code === props.modelValue));
const results = computed(() => searchScenes(props.scenes, query.value));
const searching = computed(() => query.value.trim().length > 0);
const favoriteScenes = computed(() => (props.favorites ?? []).map((code) => props.scenes.find((scene) => scene.code === code)).filter((scene): scene is Scene => !!scene));
const groups = computed(() => SCENE_GROUPS.map((group) => ({ ...group, scenes: props.scenes.filter((scene) => scene.category === group.key) })).filter((group) => group.scenes.length));
const fallback = computed(() => FALLBACK_SCENES.map((code) => props.scenes.find((scene) => scene.code === code)).filter((scene): scene is Scene => !!scene));

function show() { query.value = ""; open.value = true; }
function choose(scene: Scene) {
  open.value = false;
  if (scene.code !== props.modelValue) emit("update:modelValue", scene.code);
}
</script>

<template>
  <view class="picker">
    <button class="picker-row" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" aria-haspopup="dialog" @tap="show">
      <text class="picker-label">场合</text>
      <text class="picker-value">{{ current?.name ?? '选择场合' }}</text>
      <text class="picker-hint">共 {{ scenes.length }} 个，可搜索</text>
      <UiIcon name="chevron" class="picker-chevron" />
    </button>
    <ChoiceSheet :open="open" title="选场合" @close="open = false">
      <view class="search">
        <UiIcon name="search" />
        <input v-model="query" class="search-input" confirm-type="search" placeholder="搜一搜：相亲、海边、面试、下雨…" maxlength="30" />
        <button v-if="query" class="search-clear" @tap="query = ''">清除</button>
      </view>

      <template v-if="searching">
        <text class="group-title">找到 {{ results.length }} 个</text>
        <button v-for="scene in results" :key="scene.code" class="row" :class="{ on: scene.code === modelValue }" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="choose(scene)">
          <text class="row-name">{{ scene.name }}</text>
          <text v-if="scene.description" class="row-desc">{{ scene.description }}</text>
        </button>
        <view v-if="!results.length" class="none">
          <text class="none-title">没有「{{ query.trim() }}」这个场合</text>
          <text class="none-note">换个说法试试，或者先按下面几个常用的看看。</text>
          <button v-for="scene in fallback" :key="scene.code" class="row" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="choose(scene)">
            <text class="row-name">{{ scene.name }}</text>
            <text v-if="scene.description" class="row-desc">{{ scene.description }}</text>
          </button>
        </view>
      </template>
      <template v-else>
        <template v-if="favoriteScenes.length">
          <text class="group-title">常去</text>
          <button v-for="scene in favoriteScenes" :key="`f-${scene.code}`" class="row" :class="{ on: scene.code === modelValue }" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="choose(scene)">
            <text class="row-name">{{ scene.name }}</text>
          </button>
        </template>
        <template v-for="group in groups" :key="group.key">
          <text class="group-title">{{ group.label }}</text>
          <button v-for="scene in group.scenes" :key="scene.code" class="row" :class="{ on: scene.code === modelValue }" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="choose(scene)">
            <text class="row-name">{{ scene.name }}</text>
            <text v-if="scene.description" class="row-desc">{{ scene.description }}</text>
          </button>
        </template>
      </template>
    </ChoiceSheet>
  </view>
</template>

<style scoped>
.picker-row { display:flex; align-items:center; gap:12px; width:100%; min-height:56px; margin:0; padding:0; border:0; border-bottom:1px solid var(--line); border-radius:0; background:transparent; color:var(--ink); text-align:left; line-height:24px; }
.picker-label { flex:none; color:var(--secondary); font-size:14px; }
.picker-value { flex:1; min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-family:var(--display-font); font-size:20px; font-weight:500; }
.picker-hint { flex:none; color:var(--muted); font-size:12px; }
.picker-chevron { --icon-size:16px; opacity:.6; }
.search { display:flex; align-items:center; gap:8px; min-height:48px; padding:0 12px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); }
.search-input { flex:1; min-width:0; height:48px; color:var(--ink); font-size:15px; }
.search-clear { width:auto; min-height:44px; margin:0; padding:0 8px; border:0; background:transparent; color:var(--muted); font-size:13px; line-height:44px; }
.group-title { display:block; margin:20px 0 4px; color:var(--muted); font-size:12px; line-height:20px; }
.row { display:block; width:100%; margin:0; padding:12px 0; border:0; border-bottom:1px solid var(--line); border-radius:0; background:transparent; text-align:left; color:var(--ink); }
.row-name { display:block; font-size:16px; line-height:24px; }
.row-desc { display:block; margin-top:2px; color:var(--muted); font-size:13px; line-height:20px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.row.on .row-name { font-weight:600; }
.row.on .row-name::after { content:"　当前"; color:var(--muted); font-size:12px; font-weight:400; }
.none { padding-top:12px; }
.none-title { display:block; font-size:16px; line-height:24px; }
.none-note { display:block; margin:4px 0 8px; color:var(--muted); font-size:13px; line-height:20px; }
</style>
