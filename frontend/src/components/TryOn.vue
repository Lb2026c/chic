<script setup lang="ts">
// 试穿预览：把一组衣物展示出来，按“我的体型”显示；点“我的体型”可以改身高体重。
// 衣物有照片时，默认把照片去掉背景后贴在人台上（按“我的体型”），看的是自己的衣服；也可以切到“平铺”，像造型师的平铺图。
// 衣橱里的衣物、推荐出来的搭配、正在编辑的衣物都用它，所以到哪里看到的都是同一套。
import { computed, ref } from "vue";
import { useBody } from "../composables/useBody";
import { lookFromItems, type LookItem } from "../utils/outfitLook";
import { anyBoardPhoto, piecesFromItems } from "../utils/lookBoard";
import BodyBar from "./BodyBar.vue";
import LookBoard from "./LookBoard.vue";
import Mannequin from "./Mannequin.vue";

const props = withDefaults(defineProps<{ items: readonly LookItem[]; width?: number }>(), { width: 128 });
const { body } = useBody();
const look = computed(() => lookFromItems(props.items));
const empty = computed(() => Object.keys(look.value).length === 0);
const pieces = computed(() => piecesFromItems(props.items));
const hasPhoto = computed(() => anyBoardPhoto(pieces.value));
const choice = ref<"board" | "figure" | "">("");
const mode = computed(() => (hasPhoto.value && choice.value === "board" ? "board" : "figure"));
</script>

<template>
  <view class="tryon">
    <view v-if="hasPhoto" class="tryon-switch" role="group" aria-label="预览方式">
      <button class="fx-chip" :class="{ on: mode === 'figure' }" :aria-pressed="mode === 'figure'" @tap="choice = 'figure'">上身</button>
      <button class="fx-chip" :class="{ on: mode === 'board' }" :aria-pressed="mode === 'board'" @tap="choice = 'board'">平铺</button>
    </view>
    <view class="tryon-fig">
      <LookBoard v-if="mode === 'board'" :pieces="pieces" :width="Math.round(width * 1.25)" />
      <Mannequin v-else :look="look" :body="body" :width="width" />
    </view>
    <text v-if="mode === 'board'" class="tryon-empty">用你自己衣物的照片拼成，看颜色和比例搭不搭，不是上身效果。</text>
    <template v-else>
      <text v-if="empty" class="tryon-empty">这些衣物还没有款式、颜色或照片，补上之后就能穿到人台上。</text>
      <text v-else-if="hasPhoto" class="tryon-empty">你的衣物照片去掉背景后贴在人台上；照片背景太杂的会改用画出来的衣服。示意用，不是合身效果。</text>
      <BodyBar :look="look" only-look />
    </template>
  </view>
</template>

<style scoped>
.tryon { padding:8px 0 0; }
.tryon-switch { display:flex; gap:8px; padding:0 0 8px; }
.tryon-fig { padding:12px 0 4px; border-top:1px solid var(--line); border-bottom:1px solid var(--line); background:var(--surface); }
.tryon-empty { display:block; margin-top:8px; color:var(--muted); font-size:12px; line-height:18px; text-align:center; }
</style>
