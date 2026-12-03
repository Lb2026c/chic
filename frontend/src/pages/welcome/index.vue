<script setup lang="ts">
import { onShow } from "@dcloudio/uni-app";
import { computed, ref } from "vue";
import type { Scene } from "../../types/api";
import { listScenes } from "../../services/scenes";
import { savePrefs, type Gender } from "../../services/guide";
import { useSessionStore } from "../../stores/session";
import { swatchFromName } from "../../utils/color";
import { go, toast } from "../../utils/navigation";
import ColorDot from "../../components/ColorDot.vue";

const session = useSessionStore();
const step = ref(0);
const scenes = ref<Scene[]>([]);
const gender = ref<Gender>("any");
const picked = ref<string[]>([]);
const styles = ref<string[]>([]);
const avoid = ref<string[]>([]);
const saving = ref(false);

const steps = [
  { title: "你平时更常穿？", note: "只用来挑公式，选“都可以”就什么都会给你看。" },
  { title: "常去哪些场合？", note: "最多选 5 个，会排在最前面。" },
  { title: "偏爱什么风格？", note: "最多选 4 个，喜欢的风格会排得更靠前。" },
  { title: "有不想穿的颜色吗？", note: "最多选 6 个，建议里不会出现这些颜色。" },
];
const genderOptions: Array<{ key: Gender; label: string }> = [{ key: "female", label: "女装" }, { key: "male", label: "男装" }, { key: "any", label: "都可以" }];
const styleOptions = ["简约", "通勤", "休闲", "优雅", "运动", "复古"];
const colorOptions = ["黑", "白", "灰", "红", "粉", "黄", "绿", "蓝", "紫", "橙", "棕"];
const last = computed(() => step.value === steps.length - 1);
const current = computed(() => steps[step.value] ?? steps[0]);

onShow(async () => {
  await session.restore();
  if (!scenes.value.length) { try { scenes.value = await listScenes(); } catch { /* 没有场合列表也能继续，只是跳过这一步的选择 */ } }
});
function pick(list: string[], value: string, max: number): string[] {
  if (list.includes(value)) return list.filter((entry) => entry !== value);
  if (list.length >= max) { toast(`最多选 ${max} 个`); return list; }
  return [...list, value];
}
function finish(destination = "/pages/guide/index") {
  uni.redirectTo({ url: destination, fail: () => uni.switchTab({ url: "/pages/home/index" }) });
}
async function next() {
  if (!last.value) { step.value += 1; return; }
  if (saving.value) return;
  saving.value = true;
  try {
    if (session.user) await savePrefs({ scenes: picked.value, styles: styles.value, avoidColors: avoid.value, gender: gender.value });
    finish();
  } catch (e) { toast(e instanceof Error ? e.message : "保存失败，请重试"); }
  finally { saving.value = false; }
}
function back() { if (step.value > 0) step.value -= 1; }
</script>

<template>
  <view class="screen welcome">
    <view class="top">
      <view class="dots" aria-hidden="true"><view v-for="(_, index) in steps" :key="index" class="dot" :class="{ on: index <= step }" /></view>
      <button class="skip" @tap="finish()">先跳过</button>
    </view>

    <text class="count">{{ step + 1 }} / {{ steps.length }}</text>
    <text class="title" role="heading" aria-level="1">{{ current.title }}</text>
    <text class="note">{{ current.note }}</text>

    <view v-if="step === 0" class="fx-chips big">
      <button v-for="option in genderOptions" :key="option.key" class="fx-chip" :class="{ on: gender === option.key }" :aria-pressed="gender === option.key" @tap="gender = option.key">{{ option.label }}</button>
    </view>
    <view v-else-if="step === 1" class="fx-chips big">
      <text v-if="!scenes.length" class="fx-note">场合列表暂时读不到，可以直接点下一步，以后在“今天穿什么”里再选。</text>
      <button v-for="scene in scenes" :key="scene.code" class="fx-chip" :class="{ on: picked.includes(scene.code) }" :aria-pressed="picked.includes(scene.code)" @tap="picked = pick(picked, scene.code, 5)">{{ scene.name }}</button>
    </view>
    <view v-else-if="step === 2" class="fx-chips big">
      <button v-for="name in styleOptions" :key="name" class="fx-chip" :class="{ on: styles.includes(name) }" :aria-pressed="styles.includes(name)" @tap="styles = pick(styles, name, 4)">{{ name }}</button>
    </view>
    <view v-else class="fx-chips big">
      <button v-for="name in colorOptions" :key="name" class="fx-chip" :class="{ on: avoid.includes(name) }" :aria-pressed="avoid.includes(name)" @tap="avoid = pick(avoid, name, 6)"><ColorDot v-if="!avoid.includes(name)" :color="swatchFromName(name)" />{{ name }}</button>
    </view>

    <view class="actions">
      <button v-if="step > 0" class="fx-btn ghost" :disabled="saving" @tap="back">上一步</button>
      <button class="fx-btn grow" :disabled="saving" @tap="next">{{ last ? (saving ? '正在保存…' : '完成，看看今天穿什么') : '下一步' }}</button>
    </view>
    <text class="fx-note foot">随时可以在“今天穿什么”页面底部修改。</text>
    <text class="fx-note foot">继续使用即表示同意<text class="link" @tap="go('pages/agreement/index')">《用户协议与社区规范》</text></text>
  </view>
</template>

<style scoped>
.welcome { padding-top: 24px; padding-bottom: calc(40px + env(safe-area-inset-bottom)); }
.top { display: flex; align-items: center; justify-content: space-between; }
.dots { display: flex; gap: 6px; }
.dot { width: 24px; height: 3px; border-radius: 2px; background: var(--line); transition: background-color 280ms var(--ease-out); }
.dot.on { background: var(--ink); }
.skip { width: auto; min-height: 44px; margin: 0; padding: 0; border: 0; background: transparent; color: var(--muted); font-size: 14px; }
.count { display: block; margin-top: 40px; font-size: 13px; color: var(--muted); }
.title { display: block; margin-top: 8px; font-family: var(--display-font); font-size: 30px; line-height: 40px; font-weight: 500; letter-spacing: -.01em; }
.note { display: block; margin-top: 8px; font-size: 14px; line-height: 22px; color: var(--secondary); }
.big { margin-top: 28px; gap: 10px; }
.actions { display: flex; gap: 8px; margin-top: 40px; }
.grow { flex: 1; }
.foot { margin-top: 20px; text-align: center; }
.link { color: var(--ink); text-decoration: underline; }
</style>
