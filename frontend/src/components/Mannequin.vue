<script setup lang="ts">
import { computed, ref } from "vue";
import { figureDataUri, STAGE_HEIGHT, STAGE_WIDTH, type Look } from "../utils/mannequin";
import { figureBuild, headTopRatio, summaryOf, type BodyProfile } from "../utils/bodyProfile";
import { photoRects } from "../utils/figurePhoto";
import PrivateImage from "./PrivateImage.vue";

// 人台预览：没有五官的时装插画式人台，按款式画出不同的衣服；传了 body 就按身高体重调整高矮胖瘦，
// 并在头顶画一条虚线标出身高，这样不同身高、体重的变化一眼就能看出来。
// 衣物有照片时（Part.imageUrl），照片去掉背景后贴在对应位置，用的是自己的衣服；这张照片抠不出来就仍然用画出来的衣服。
// 只是示意颜色、款式和大致体型，不是真人试穿。width 是显示宽度，高度按比例算。
const props = withDefaults(defineProps<{ look: Look; width?: number; body?: BodyProfile | null; ruler?: boolean; photos?: boolean }>(), { width: STAGE_WIDTH, body: null, ruler: true, photos: true });
const height = computed(() => Math.round((props.width * STAGE_HEIGHT) / STAGE_WIDTH));
const build = computed(() => (props.body ? figureBuild(props.body) : undefined));

// 每张照片的状态：加载成功（ok）就把那个位置画出来的衣服藏起来；抠不出来或加载失败（fail）就保留画出来的衣服，不再显示照片
const state = ref<Record<string, "ok" | "fail">>({});
const keyOf = (slot: string, url: string) => `${slot}:${url}`;
function mark(slot: string, url: string, value: "ok" | "fail") { state.value = { ...state.value, [keyOf(slot, url)]: value }; }
const rects = computed(() => (props.photos ? photoRects(props.look, build.value) : []));
const shown = computed(() => rects.value.filter((rect) => state.value[keyOf(rect.slot, rect.url)] !== "fail"));
const hidden = computed(() => new Set(shown.value.filter((rect) => state.value[keyOf(rect.slot, rect.url)] === "ok").map((rect) => rect.slot)));
const pct = (value: number, total: number) => `${(value / total * 100).toFixed(2)}%`;
const photoStyle = (rect: { left: number; top: number; width: number; height: number; z: number }) =>
  `left:${pct(rect.left, STAGE_WIDTH)};top:${pct(rect.top, STAGE_HEIGHT)};width:${pct(rect.width, STAGE_WIDTH)};height:${pct(rect.height, STAGE_HEIGHT)};z-index:${rect.z};`;

const label = computed(() => {
  const names = (Object.values(props.look) as Array<{ type?: string; color?: string } | undefined>)
    .filter((part) => part && (part.type || part.color)).map((part) => [part?.color, part?.type].filter(Boolean).join(""));
  const who = props.body ? `（${summaryOf(props.body)}）` : "";
  return names.length ? `人台预览${who}：${names.join("、")}` : `人台预览${who}：还没有选衣服`;
});
const boxStyle = computed(() => `width:${props.width}px;height:${height.value}px;`);
const stageStyle = computed(() => `width:${props.width}px;height:${height.value}px;background-image:url("${figureDataUri(props.look, build.value, hidden.value)}");`);
const rulerStyle = computed(() => (build.value ? `top:${Math.max(0, Math.round(headTopRatio(build.value.heightScale) * height.value) - 1)}px;` : ""));
const small = computed(() => props.width < 130);
</script>

<template>
  <view class="box" :style="boxStyle" role="img" :aria-label="label">
    <view class="stage" :style="stageStyle" />
    <view v-for="rect in shown" :key="`${rect.slot}:${rect.url}`" class="photo" :style="photoStyle(rect)">
      <PrivateImage cutout :src="rect.url" alt="衣物照片" @ready="mark(rect.slot, rect.url, 'ok')" @fail="mark(rect.slot, rect.url, 'fail')" />
    </view>
    <view v-if="body && ruler" class="ruler" :class="{ small }" :style="rulerStyle"><text class="ruler-text">{{ body.heightCm }} cm</text></view>
  </view>
</template>

<style scoped>
.box { position:relative; margin:0 auto; }
.stage { width:100%; height:100%; background-repeat:no-repeat; background-position:center; background-size:100% 100%; }
.photo { position:absolute; display:flex; align-items:center; justify-content:center; pointer-events:none; filter:drop-shadow(0 2px 3px rgba(21,23,26,.22)); }
.photo :deep(.private-image) { width:100%; height:100%; background:transparent; }
.photo :deep(.private-image-placeholder) { display:none; }
.ruler { position:absolute; left:0; right:0; z-index:9; height:0; border-top:1px dashed rgba(21,23,26,.35); pointer-events:none; }
.ruler-text { position:absolute; left:2px; top:-16px; color:rgba(21,23,26,.6); font-size:12px; line-height:14px; font-variant-numeric:tabular-nums; }
.ruler.small .ruler-text { top:-13px; font-size:10px; line-height:12px; }
</style>
