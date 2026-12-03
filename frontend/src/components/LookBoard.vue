<script setup lang="ts">
import { computed, ref } from "vue";
import { swatchFromName } from "../utils/color";
import { BOARD_RATIO, boardLayout, hasBoardPhoto, type BoardPiece, type BoardSlot } from "../utils/lookBoard";
import PrivateImage from "./PrivateImage.vue";

// 试搭板：衣物照片去掉背景后，按上衣、下装、鞋摆在一块板上。
// 每个位置最多三档：抠图 → 抠不出来就用原照片 → 没有照片就用色块加文字。
const props = withDefaults(defineProps<{ pieces: readonly BoardPiece[]; width?: number }>(), { width: 160 });
// key = 位置 + 图片地址；值 = 已经退到第几档（1 原照片，2 色块）
const level = ref<Record<string, 1 | 2>>({});
const keyOf = (piece: BoardPiece) => `${piece.slot}:${piece.imageUrl ?? ""}`;
function degrade(piece: BoardPiece, to: 1 | 2) { level.value = { ...level.value, [keyOf(piece)]: to }; }

const boxStyle = computed(() => `width:${props.width}px;height:${Math.round(props.width * BOARD_RATIO)}px;`);
const placed = computed(() => {
  const layout = boardLayout(new Set<BoardSlot>(props.pieces.map((piece) => piece.slot)));
  return props.pieces.flatMap((piece) => {
    const rect = layout[piece.slot];
    if (!rect) return [];
    const photo = hasBoardPhoto(piece);
    const stage = photo ? (level.value[keyOf(piece)] ?? 0) : 2;
    return [{
      piece, stage, key: keyOf(piece),
      style: `left:${rect.left}%;top:${rect.top}%;width:${rect.width}%;height:${rect.height}%;z-index:${rect.z};`,
      swatch: (piece.color && swatchFromName(piece.color)) || "#ebe9e3",
    }];
  });
});
const label = computed(() => `试搭板：${props.pieces.map((piece) => piece.label).join("、") || "还没有选衣服"}`);
</script>

<template>
  <view class="board" :style="boxStyle" role="img" :aria-label="label">
    <view v-for="entry in placed" :key="entry.key" class="slot" :class="{ cut: entry.stage === 0 }" :style="entry.style">
      <PrivateImage v-if="entry.stage === 0" cutout :src="entry.piece.imageUrl" :alt="entry.piece.label" @fail="degrade(entry.piece, 1)" />
      <PrivateImage v-else-if="entry.stage === 1" thumb class="plain" :src="entry.piece.imageUrl" :alt="entry.piece.label" @fail="degrade(entry.piece, 2)" />
      <view v-else class="tile" :style="{ backgroundColor: entry.swatch }"><text class="tile-text">{{ entry.piece.label }}</text></view>
    </view>
    <text v-if="!placed.length" class="board-empty">还没有选衣服</text>
  </view>
</template>

<style scoped>
.board { position:relative; margin:0 auto; overflow:hidden; border-radius:6px; background:var(--surface, #fff); }
.slot { position:absolute; display:flex; align-items:center; justify-content:center; }
.slot.cut { filter:drop-shadow(0 4px 6px rgba(21,23,26,.16)); }
.slot :deep(.private-image),.slot :deep(.private-image-placeholder) { width:100%; height:100%; background:transparent; }
.slot :deep(.plain) { mix-blend-mode:multiply; }
.tile { display:flex; align-items:center; justify-content:center; width:78%; height:82%; padding:4px; border:1px solid var(--line, #dcdad3); border-radius:6px; }
.tile-text { padding:2px 6px; border-radius:4px; background:rgba(255,255,255,.82); color:var(--ink, #15171a); font-size:12px; line-height:16px; text-align:center; overflow-wrap:anywhere; }
.board-empty { position:absolute; left:0; right:0; top:46%; text-align:center; color:var(--muted, #686b6f); font-size:12px; }
</style>
