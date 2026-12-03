<script setup lang="ts">
import { onLoad } from "@dcloudio/uni-app";
import { computed, ref } from "vue";
import { LEGAL_UPDATED, legalDocs } from "../../utils/legal";

const current = ref<"terms" | "rules">("terms");
const doc = computed(() => legalDocs.find((entry) => entry.key === current.value) ?? legalDocs[0]);
onLoad((query) => { if (query?.doc === "rules") current.value = "rules"; });
</script>

<template>
  <view class="screen agreement">
    <view class="editorial-heading flat">
      <text class="editorial-title" role="heading" aria-level="1">{{ doc?.label }}</text>
      <text class="editorial-deck">更新于 {{ LEGAL_UPDATED }}</text>
    </view>
    <view class="fx-chips tabs">
      <button v-for="entry in legalDocs" :key="entry.key" class="fx-chip" :class="{ on: current === entry.key }" :aria-pressed="current === entry.key" @tap="current = entry.key">{{ entry.label }}</button>
    </view>
    <view v-for="section in doc?.sections ?? []" :key="section.title" class="section">
      <text class="h">{{ section.title }}</text>
      <text v-for="(paragraph, index) in section.paragraphs" :key="index" class="p">{{ paragraph }}</text>
    </view>
  </view>
</template>

<style scoped>
.agreement { padding-top: 16px; padding-bottom: calc(40px + env(safe-area-inset-bottom)); }
.tabs { margin-top: 4px; }
.section { margin-top: 28px; }
.h { display: block; font-size: 16px; line-height: 24px; font-weight: 600; letter-spacing: -.01em; }
.p { display: block; margin-top: 8px; font-size: 14px; line-height: 24px; color: var(--secondary); overflow-wrap: anywhere; }
</style>
