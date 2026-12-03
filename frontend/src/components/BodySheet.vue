<script setup lang="ts">
// 设置身高、体重：人台会按你的身材变化。数据只保存在这台设备上，不上传。
import { computed, reactive, watch } from "vue";
import { bodyTips, clampBody, DEFAULT_BODY, HEIGHT_MAX, HEIGHT_MIN, summaryOf, WEIGHT_MAX, WEIGHT_MIN, type BodyGender, type BodyProfile } from "../utils/bodyProfile";
import type { Look } from "../utils/mannequin";
import ChoiceSheet from "./ChoiceSheet.vue";
import Mannequin from "./Mannequin.vue";

const props = defineProps<{ open: boolean; modelValue: BodyProfile | null; look?: Look }>();
const emit = defineEmits<{ (event: "close"): void; (event: "save", value: BodyProfile): void; (event: "clear"): void }>();

const draft = reactive<BodyProfile>({ ...DEFAULT_BODY });
watch(() => props.open, (value) => { if (value) Object.assign(draft, props.modelValue ?? DEFAULT_BODY); }, { immediate: true });

const SAMPLE: Look = { top: { type: "T恤", color: "白色" }, bottom: { type: "牛仔裤", color: "蓝色" }, shoes: { type: "板鞋", color: "白色" } };
const preview = computed<Look>(() => (props.look && Object.keys(props.look).length ? props.look : SAMPLE));
const genders: Array<{ key: BodyGender; label: string }> = [{ key: "female", label: "女" }, { key: "male", label: "男" }, { key: "any", label: "不限" }];
const tips = computed(() => bodyTips(clampBody(draft)).slice(0, 2));

function setHeight(value: number) { draft.heightCm = clampBody({ ...draft, heightCm: value }).heightCm; }
function setWeight(value: number) { draft.weightKg = clampBody({ ...draft, weightKg: value }).weightKg; }
const onHeight = (event: { detail: { value: number } }) => setHeight(event.detail.value);
const onWeight = (event: { detail: { value: number } }) => setWeight(event.detail.value);
</script>

<template>
  <ChoiceSheet :open="open" title="我的体型" footer @close="emit('close')">
    <view class="figure"><Mannequin :look="preview" :width="120" :body="draft" /></view>
    <text class="summary">{{ summaryOf(draft) }}</text>

    <text class="label">穿搭类型</text>
    <view class="chips">
      <button v-for="option in genders" :key="option.key" class="chip" :class="{ on: draft.gender === option.key }" :aria-pressed="draft.gender === option.key" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="draft.gender = option.key">{{ option.label }}</button>
    </view>

    <view class="row">
      <text class="label">身高</text>
      <view class="stepper">
        <button class="step" aria-label="身高减 1 厘米" @tap="setHeight(draft.heightCm - 1)">−</button>
        <text class="value">{{ draft.heightCm }} cm</text>
        <button class="step" aria-label="身高加 1 厘米" @tap="setHeight(draft.heightCm + 1)">+</button>
      </view>
    </view>
    <slider :value="draft.heightCm" :min="HEIGHT_MIN" :max="HEIGHT_MAX" :step="1" activeColor="#15171a" backgroundColor="#deddd7" :block-size="22" @changing="onHeight" @change="onHeight" />

    <view class="row">
      <text class="label">体重</text>
      <view class="stepper">
        <button class="step" aria-label="体重减 1 公斤" @tap="setWeight(draft.weightKg - 1)">−</button>
        <text class="value">{{ draft.weightKg }} kg</text>
        <button class="step" aria-label="体重加 1 公斤" @tap="setWeight(draft.weightKg + 1)">+</button>
      </view>
    </view>
    <slider :value="draft.weightKg" :min="WEIGHT_MIN" :max="WEIGHT_MAX" :step="1" activeColor="#15171a" backgroundColor="#deddd7" :block-size="22" @changing="onWeight" @change="onWeight" />

    <view class="tips"><text v-for="text in tips" :key="text" class="tip">{{ text }}</text></view>
    <text class="privacy">只保存在这台设备上，不会上传，也不跟账号走。人台是示意图：按身高和体重估算胖瘦高矮，不是精确的体型，也不是真人试穿。</text>

    <template #footer>
      <button v-if="modelValue" class="btn ghost" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="emit('clear')">清除</button>
      <button class="btn solid" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="emit('save', clampBody(draft))">保存</button>
    </template>
  </ChoiceSheet>
</template>

<style scoped>
.figure { display:flex; justify-content:center; padding:4px 0 0; }
.summary { display:block; margin:2px 0 8px; text-align:center; color:var(--muted); font-size:13px; font-variant-numeric:tabular-nums; }
.label { display:block; margin:12px 0 4px; color:var(--secondary); font-size:14px; }
.row { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:8px; }
.row .label { margin:0; }
.chips { display:flex; gap:8px; }
.chip { flex:1; width:auto; min-height:44px; margin:0; padding:0 12px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--secondary); font-size:14px; line-height:44px; }
.chip.on { border-color:var(--line-strong); background:var(--brand-soft); color:var(--ink); font-weight:500; }
.stepper { display:flex; align-items:center; gap:4px; }
.step { width:44px; min-width:44px; min-height:44px; margin:0; padding:0; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--ink); font-size:20px; line-height:42px; }
.value { min-width:72px; text-align:center; font-size:16px; font-variant-numeric:tabular-nums; }
.tips { margin-top:12px; padding:12px 0 0; border-top:1px solid var(--line); }
.tip { display:block; margin-bottom:6px; color:var(--secondary); font-size:13px; line-height:20px; }
.privacy { display:block; margin-top:8px; color:var(--muted); font-size:12px; line-height:18px; }
.btn { flex:1; width:auto; min-height:48px; margin:0; border-radius:var(--radius-sm); font-size:15px; line-height:48px; }
.btn.ghost { border:1px solid var(--line); background:transparent; color:var(--ink); }
.btn.solid { flex:2; border:0; background:var(--brand); color:var(--surface); font-weight:500; }
</style>
