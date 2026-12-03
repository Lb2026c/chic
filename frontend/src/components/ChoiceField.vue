<script setup lang="ts">
// 选项很多时的收纳：页面上只留一行“标题  当前值 ›”，点开底部弹窗再选。
// 单选：v-model 为 string；多选：加 multi，v-model 为 string[]；可选 max 限制个数。
import { computed, ref } from "vue";
import ChoiceSheet from "./ChoiceSheet.vue";
import UiIcon from "./UiIcon.vue";

interface FieldOption { key: string; label: string; count?: number; swatch?: string }
const props = defineProps<{
  label: string;
  options: FieldOption[];
  modelValue: string | string[];
  multi?: boolean;
  max?: number;
  empty?: string;      // 未选择时显示的文字
  clearable?: boolean; // 单选时是否允许再点一次取消
  disabled?: boolean;
}>();
const emit = defineEmits<{ (event: "update:modelValue", value: string | string[]): void }>();
const open = ref(false);
const picked = computed(() => Array.isArray(props.modelValue) ? props.modelValue : props.modelValue ? [props.modelValue] : []);
const text = computed(() => {
  const names = picked.value.map((key) => props.options.find((option) => option.key === key)?.label ?? key);
  if (!names.length) return props.empty ?? "不限";
  return names.length > 3 ? `${names.slice(0, 3).join("、")} 等 ${names.length} 项` : names.join("、");
});
function toggle(key: string) {
  if (props.multi) {
    const list = picked.value.includes(key) ? picked.value.filter((value) => value !== key) : [...picked.value, key];
    emit("update:modelValue", props.max && list.length > props.max ? list.slice(list.length - props.max) : list);
    return;
  }
  emit("update:modelValue", props.clearable && props.modelValue === key ? "" : key);
  open.value = false;
}
function clear() { emit("update:modelValue", props.multi ? [] : ""); }
</script>

<template>
  <view class="field">
    <button class="field-row" :disabled="disabled" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" aria-haspopup="dialog" @tap="open = true">
      <text class="field-label">{{ label }}</text>
      <text class="field-value" :class="{ none: !picked.length }">{{ text }}</text>
      <UiIcon name="chevron" class="field-chevron" />
    </button>
    <ChoiceSheet :open="open" :title="label" :footer="multi || clearable" @close="open = false">
      <view class="field-grid">
        <button v-for="option in options" :key="option.key" class="field-chip" :class="{ on: picked.includes(option.key) }" :aria-pressed="picked.includes(option.key)" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="toggle(option.key)">
          <view v-if="option.swatch" class="field-dot" :style="{ backgroundColor: option.swatch }" />
          <text>{{ option.label }}</text>
          <text v-if="option.count !== undefined" class="field-count">{{ option.count }}</text>
        </button>
      </view>
      <template #footer>
        <button class="field-btn ghost" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="clear">清除</button>
        <button class="field-btn solid" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="open = false">完成</button>
      </template>
    </ChoiceSheet>
  </view>
</template>

<style scoped>
.field-row { display:flex; align-items:center; gap:12px; width:100%; min-height:48px; margin:0; padding:0; border:0; border-bottom:1px solid var(--line); border-radius:0; background:transparent; color:var(--ink); text-align:left; font-size:15px; line-height:24px; }
.field-label { flex:none; color:var(--secondary); font-size:14px; }
.field-value { flex:1; min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; text-align:right; color:var(--ink); font-size:15px; }
.field-value.none { color:var(--muted); }
.field-chevron { --icon-size:16px; opacity:.6; }
.field-grid { display:flex; flex-wrap:wrap; gap:8px; padding-top:8px; }
.field-chip { display:inline-flex; align-items:center; gap:8px; width:auto; min-width:44px; min-height:44px; margin:0; padding:0 14px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--secondary); font-size:14px; line-height:44px; }
.field-chip.on { border-color:var(--line-strong); background:var(--brand-soft); color:var(--ink); font-weight:500; }
.field-dot { width:14px; height:14px; border-radius:7px; border:1px solid rgba(0,0,0,.12); }
.field-count { color:var(--muted); font-size:12px; font-variant-numeric:tabular-nums; }
.field-btn { flex:1; width:auto; min-height:48px; margin:0; border-radius:var(--radius-sm); font-size:15px; line-height:48px; }
.field-btn.ghost { border:1px solid var(--line); background:transparent; color:var(--ink); }
.field-btn.solid { flex:2; border:0; background:var(--brand); color:var(--surface); font-weight:500; }
</style>
