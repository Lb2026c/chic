<script setup lang="ts">
import { onLoad } from "@dcloudio/uni-app";
import { ref } from "vue";
import ScenesView from "../../components/views/ScenesView.vue";

const category = ref("");
onLoad((query) => { if (query?.category) category.value = String(query.category); });
</script>

<template>
  <view class="screen scenes-screen">
    <view class="editorial-heading">
      <text class="editorial-title" role="heading" aria-level="1">选择场合</text>
    </view>
    <ScenesView :initial-category="category" />
  </view>
</template>
