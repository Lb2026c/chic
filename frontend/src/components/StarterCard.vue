<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { getFacets } from "../services/wardrobe";
import { go } from "../utils/navigation";
import { confirmImportSample } from "../utils/sampleWardrobe";
import { chooseAddMethod } from "../utils/addItem";

// 起步卡：衣橱还空着或还没凑齐一套时，告诉用户“下一步做什么最快”，而不是只显示一个 0。
// 衣橱为空：三种起步方式（示例 / 勾选 / 拍照）。有衣服但没凑齐：显示上装、下装、鞋还差哪几类。凑齐了就不显示。
const props = defineProps<{ total: number | null }>();
const emit = defineEmits<{ (event: "changed"): void }>();

const REQUIRED = [
  { key: "upper", label: "上装" },
  { key: "lower", label: "下装" },
  { key: "shoes", label: "鞋" },
] as const;
const groups = ref<Record<string, number>>({});
let request = 0;
async function loadGroups() {
  const id = ++request;
  try { const facets = await getFacets(); if (id === request) groups.value = facets.groups; }
  catch { if (id === request) groups.value = {}; }
}
watch(() => props.total, (total) => { if (total && total > 0) void loadGroups(); else groups.value = {}; }, { immediate: true });

// 连衣裙算上装加下装
const has = (key: (typeof REQUIRED)[number]["key"]) => (groups.value[key] ?? 0) > 0 || ((key === "upper" || key === "lower") && (groups.value.full ?? 0) > 0);
const steps = computed(() => REQUIRED.map((entry) => ({ ...entry, done: has(entry.key) })));
const missing = computed(() => steps.value.filter((entry) => !entry.done).map((entry) => entry.label));
const known = computed(() => Object.keys(groups.value).length > 0);
const mode = computed<"empty" | "partial" | "hidden">(() => {
  if (props.total === null) return "hidden";
  if (props.total === 0) return "empty";
  return known.value && missing.value.length ? "partial" : "hidden";
});
const importSample = () => confirmImportSample(() => emit("changed"));
</script>

<template>
  <view v-if="mode === 'empty'" class="starter" role="region" aria-label="开始建衣橱">
    <text class="starter-title">想让搭配用上你自己的衣服？</text>
    <text class="starter-sub">上面现在是通用搭配；放几件进来，就会优先用你的。最快的办法：</text>
    <button class="starter-main" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="importSample">
      <text class="starter-main-name">先放一套示例看看</text><text class="starter-main-desc">19 件基础款，带“示例”标签，随时一键清除</text>
    </button>
    <view class="starter-row">
      <button class="starter-alt" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="go('pages/wardrobe/starter')"><text class="starter-alt-name">勾选常见单品</text><text class="starter-alt-desc">不拍照，点一下就算有</text></button>
      <button class="starter-alt" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="chooseAddMethod()"><text class="starter-alt-name">拍照添加</text><text class="starter-alt-desc">拍一件，或一次选多张</text></button>
    </view>
  </view>

  <view v-else-if="mode === 'partial'" class="starter" role="region" aria-label="衣橱进度">
    <text class="starter-title">再添{{ missing.join('、') }}，就能搭出完整的一套</text>
    <view class="steps" aria-hidden="true">
      <view v-for="step in steps" :key="step.key" class="step" :class="{ done: step.done }"><view class="bar" /><text class="step-label">{{ step.label }}</text></view>
    </view>
    <view class="starter-row">
      <button class="starter-alt" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="go('pages/wardrobe/starter')"><text class="starter-alt-name">勾选常见单品</text><text class="starter-alt-desc">点一下就算有</text></button>
      <button class="starter-alt" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="chooseAddMethod()"><text class="starter-alt-name">拍照添加</text><text class="starter-alt-desc">拍一件，或一次选多张</text></button>
    </view>
  </view>
</template>

<style scoped>
.starter { margin-top:16px; padding:16px; border:1px solid var(--line); border-radius:var(--radius, 8px); background:var(--surface, #fff); }
.starter-title { display:block; color:var(--ink); font-size:16px; line-height:24px; font-weight:500; }
.starter-sub { display:block; margin-top:4px; color:var(--muted); font-size:13px; line-height:20px; }
.starter-main { display:flex; flex-direction:column; align-items:flex-start; gap:2px; width:100%; margin:12px 0 0; padding:12px 14px; border:0; border-radius:var(--radius, 8px); background:var(--ink); color:#fff; text-align:left; }
.starter-main-name { font-size:15px; line-height:22px; font-weight:500; }
.starter-main-desc { color:rgba(255,255,255,.72); font-size:12px; line-height:18px; }
.starter-row { display:flex; gap:8px; margin-top:8px; }
.starter-alt { flex:1; display:flex; flex-direction:column; align-items:flex-start; gap:2px; min-width:0; margin:0; padding:10px 12px; border:1px solid var(--line); border-radius:var(--radius, 8px); background:transparent; text-align:left; }
.starter-alt-name { color:var(--ink); font-size:14px; line-height:20px; font-weight:500; }
.starter-alt-desc { color:var(--muted); font-size:12px; line-height:18px; }
.steps { display:flex; gap:8px; margin-top:12px; }
.step { flex:1; min-width:0; }
.bar { height:4px; border-radius:2px; background:var(--line); }
.step.done .bar { background:var(--ink); }
.step-label { display:block; margin-top:4px; color:var(--muted); font-size:12px; line-height:18px; }
.step.done .step-label { color:var(--ink); }
</style>
