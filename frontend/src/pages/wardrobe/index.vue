<script setup lang="ts">
import { onHide, onReachBottom, onShow, onUnload } from "@dcloudio/uni-app";
import { computed, ref, watch } from "vue";
import type { ClothingItem } from "../../types/api";
import { archiveItem, listItems } from "../../services/wardrobe";
import { ApiError } from "../../services/http";
import PrivateImage from "../../components/PrivateImage.vue";
import { useSessionStore } from "../../stores/session";
import { go, switchTab, toast } from "../../utils/navigation";
import UiIcon from "../../components/UiIcon.vue";

const session = useSessionStore();
const items = ref<ClothingItem[]>([]);
const busy = ref(false); const removing = ref(false); const error = ref(""); const unauthorized = ref(false);
const total = ref(0); const page = ref(0); const search = ref(""); const category = ref("all"); const season = ref("all");
let generation = 0;
let visible = false;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
const categories = [{ key: "all", label: "全部" }, { key: "top", label: "上装" }, { key: "bottom", label: "下装" }, { key: "dress", label: "连衣裙" }, { key: "outerwear", label: "外套" }, { key: "shoes", label: "鞋" }, { key: "bag", label: "包" }, { key: "accessory", label: "配饰" }];
const seasons = [{ key: "all", label: "全部季节" }, { key: "spring", label: "春" }, { key: "summer", label: "夏" }, { key: "autumn", label: "秋" }, { key: "winter", label: "冬" }];
function categoryName(value: string) { return categories.find((option) => option.key === value)?.label || value; }
const hasMore = computed(() => page.value > 0 && items.value.length < total.value);
const hasFilters = computed(() => category.value !== "all" || season.value !== "all" || Boolean(search.value.trim()));
function resetFilters() { search.value = ""; category.value = "all"; season.value = "all"; }
function cancelSearch() { if (searchTimer !== undefined) { clearTimeout(searchTimer); searchTimer = undefined; } }
function invalidate() {
  cancelSearch(); generation++;
  items.value = []; total.value = 0; page.value = 0; error.value = ""; busy.value = false;
}
function clear() { invalidate(); unauthorized.value = false; removing.value = false; }
watch([category, search, season], ([nextCategory, nextSearch, nextSeason], [oldCategory, oldSearch, oldSeason]) => {
  invalidate();
  if (!visible || !session.user || unauthorized.value) return;
  if (nextSearch !== oldSearch && nextCategory === oldCategory && nextSeason === oldSeason) {
    busy.value = true;
    searchTimer = setTimeout(() => { searchTimer = undefined; busy.value = false; void load(); }, 300);
  } else void load();
}, { flush: "sync" });
watch(() => session.user?.id, () => { clear(); if (visible) void load(); }, { flush: "sync" });
onShow(() => { visible = true; invalidate(); void load(); });
onHide(() => { visible = false; invalidate(); removing.value = false; });
onUnload(() => { visible = false; invalidate(); });
onReachBottom(() => { if (hasMore.value && !error.value) void load(false); });
function fail(e: unknown) {
  if (e instanceof ApiError && e.status === 401) {
    clear(); unauthorized.value = true; error.value = "登录已过期，请前往账号页重新登录。";
  } else error.value = e instanceof Error ? e.message : "读取衣橱失败";
}
async function load(reset = true) {
  if (busy.value || removing.value) return;
  if (!session.user) { clear(); return; }
  const request = generation;
  busy.value = true; error.value = ""; unauthorized.value = false;
  try {
    const result = await listItems(reset ? 1 : page.value + 1, 50, {
      category: category.value === "all" ? undefined : category.value,
      q: search.value.trim() || undefined,
      season: season.value === "all" ? undefined : season.value,
    });
    if (request !== generation) return;
    items.value = reset ? result.items : [...new Map([...items.value, ...result.items].map((item) => [item.id, item])).values()];
    total.value = result.total; page.value = result.page;
  } catch (e) { if (request === generation) fail(e); }
  finally { if (request === generation) busy.value = false; }
}
function add() { if (!session.user || unauthorized.value) { switchTab("pages/account/index"); return; } go("pages/wardrobe/edit"); }
function edit(item: ClothingItem) { if (!removing.value) go(`pages/wardrobe/edit?id=${item.id}`); }
function remove(item: ClothingItem) {
  if (busy.value || removing.value) return;
  removing.value = true;
  const request = generation;
  uni.showModal({
    title: "归档衣物", content: "归档后会从衣橱隐藏。仍被搭配使用的衣物需要先移出搭配。",
    success: async ({ confirm }) => {
      if (!confirm || request !== generation) { if (request === generation) removing.value = false; return; }
      try {
        await archiveItem(item.id);
        if (request !== generation) return;
        toast("已归档"); removing.value = false;
        invalidate(); await load();
      } catch (e) { if (request === generation) { fail(e); toast(error.value); } }
      finally { if (request === generation) removing.value = false; }
    },
    fail: () => { if (request === generation) removing.value = false; },
  });
}
</script>

<template>
  <view class="screen wardrobe-screen">
    <view class="page-head editorial-heading">
      <view>
        <text class="editorial-title" role="heading" aria-level="1">我的衣橱</text>
        <text class="editorial-deck">按类别、季节和关键词找衣物</text>
      </view>
      <button class="add-button icon-action" :disabled="removing" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="add"><UiIcon name="plus-light" />添加衣物</button>
    </view>
    <view v-if="!session.user || unauthorized" class="state"><text>{{ unauthorized ? error : '登录或开启游客体验后查看衣橱。' }}</text><button class="text-button" @tap="switchTab('pages/account/index')">前往账号页</button></view>
    <template v-else>
      <view class="search-field">
        <UiIcon name="search" />
        <input v-model="search" :disabled="removing" placeholder="搜索衣物名称、颜色或风格" confirm-type="search" />
        <button v-if="search" class="text-button" :disabled="removing" @tap="search = ''">清除</button>
      </view>
      <scroll-view scroll-x class="filter-scroll">
        <view class="filter-list">
          <button v-for="option in categories" :key="option.key" class="filter-chip motion-selection" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" :disabled="removing" :class="{ active: category === option.key }" :aria-pressed="category === option.key" @tap="category = option.key">{{ option.label }}</button>
        </view>
      </scroll-view>
      <scroll-view scroll-x class="filter-scroll season-filter">
        <view class="filter-list">
          <button v-for="option in seasons" :key="option.key" class="filter-chip motion-selection" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" :disabled="removing" :class="{ active: season === option.key }" :aria-pressed="season === option.key" @tap="season = option.key">{{ option.label }}</button>
        </view>
      </scroll-view>
      <view class="filter-status">
        <text>{{ busy && !items.length ? '查询中…' : hasFilters ? `找到 ${total} 件衣物` : `共 ${total} 件衣物` }}</text>
        <button v-if="hasFilters" class="text-button" :disabled="removing" @tap="resetFilters">清除筛选</button>
      </view>
      <view v-if="busy && !items.length" class="state">读取衣橱中…</view>
      <view v-if="error" class="state"><text>{{ error }}</text><button class="text-button" :disabled="busy || removing" @tap="load(page === 0)">重试</button></view>
      <view v-if="!busy && !error && !items.length" class="state">
        <text class="empty-title">{{ hasFilters ? '没有符合条件的衣物' : '还没有衣物' }}</text>
        <button v-if="hasFilters" class="text-button" :disabled="removing" @tap="resetFilters">清除筛选</button>
        <button v-else class="add-button empty-action icon-action" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="add"><UiIcon name="plus-light" />添加衣物</button>
      </view>
      <view v-if="items.length" class="item-grid">
        <view v-for="item in items" :key="item.id" class="item-card editorial-interactive" @tap="edit(item)">
          <view class="item-media">
            <PrivateImage v-if="item.thumbUrl || item.imageUrl" :src="item.thumbUrl || item.imageUrl" :alt="item.subCategory || categoryName(item.category)" />
            <view v-else class="photo-empty"><text>未添加照片</text></view>
          </view>
          <view class="item-info">
            <text class="item-name">{{ item.subCategory || categoryName(item.category) }}</text>
            <text v-if="item.subCategory || item.colorName || item.material" class="item-meta">{{ [item.subCategory && item.subCategory !== categoryName(item.category) ? categoryName(item.category) : '', item.colorName, item.material].filter(Boolean).join(' · ') }}</text>
            <view class="item-footer">
              <text class="edit-hint">编辑</text>
              <button class="remove-button" :disabled="busy || removing" @tap.stop="remove(item)">归档</button>
            </view>
          </view>
        </view>
      </view>
      <button v-if="hasMore" class="load-more" :disabled="busy || removing" @tap="load(false)">{{ busy ? '加载中…' : `加载更多（${items.length} / ${total}）` }}</button>
    </template>
  </view>
</template>

<style scoped>
.wardrobe-screen { --muted:#68716b; color:var(--ink); background:var(--canvas); padding:24px 16px calc(32px + env(safe-area-inset-bottom)); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif; font-size:14px; line-height:1.5; }
.page-head { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:24px; }
.add-button { width:auto; margin:0; min-width:44px; min-height:48px; line-height:48px; padding:0 16px; border-radius:var(--radius-sm); background:var(--brand); color:var(--surface); font-size:14px; font-weight:500; }
.search-field { min-height:48px; display:flex; align-items:center; gap:8px; padding:0 12px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); }
.search-field input { flex:1; min-width:0; height:48px; color:var(--ink); font-size:14px; }
.filter-scroll { width:100%; white-space:nowrap; margin-top:16px; }
.season-filter { margin-top:8px; }
.filter-list { display:flex; gap:8px; padding-bottom:4px; }
.filter-chip { flex-shrink:0; width:auto; margin:0; min-width:44px; min-height:44px; line-height:44px; padding:0 16px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--muted); font-size:14px; }
.filter-chip.active { border-color:var(--line-strong); background:var(--brand-soft); color:var(--brand); font-weight:500; }
.filter-status { min-height:56px; display:flex; align-items:center; justify-content:space-between; gap:8px; color:var(--muted); font-size:12px; font-variant-numeric:tabular-nums; }
.item-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
.item-card { min-width:0; overflow:hidden; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); cursor:pointer; }
.item-media { width:100%; aspect-ratio:4 / 5; position:relative; overflow:hidden; background:var(--raised); }
.item-media :deep(.private-image),.item-media :deep(.private-image-placeholder) { position:absolute; inset:0; width:100%; height:100%; }
.wardrobe-screen :deep(.private-image-placeholder) { background:var(--canvas); color:var(--muted); font-size:12px; }
.photo-empty { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; color:var(--muted); font-size:12px; }
.item-info { padding:16px; }
.item-name,.item-meta { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.item-name { color:var(--ink); font-size:16px; line-height:24px; font-weight:500; }
.item-meta { margin-top:4px; color:var(--muted); font-size:12px; line-height:20px; }
.item-footer { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:8px; }
.edit-hint { color:var(--muted); font-size:12px; }
.remove-button { width:auto; margin:0; min-width:44px; min-height:44px; line-height:44px; padding:0 8px; border-radius:var(--radius-sm); background:transparent; color:var(--muted); font-size:14px; }
.state { margin:16px 0 24px; padding:32px 16px; text-align:center; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); color:var(--muted); font-size:14px; line-height:1.6; }
.empty-title { display:block; color:var(--ink); font-size:18px; font-weight:500; }
.empty-action { margin:24px auto 0; }
.text-button { width:auto; margin:0; min-width:44px; min-height:44px; line-height:44px; padding:0 8px; border-radius:var(--radius-sm); background:transparent; color:var(--brand); font-size:14px; }
.state .text-button { margin:12px auto 0; }
.load-more { width:100%; margin-top:24px; min-height:48px; line-height:48px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--brand); font-size:14px; }
.wardrobe-screen :deep(button),.wardrobe-screen :deep(input) { font-family:inherit; }
.wardrobe-screen :deep(button:focus-visible),.wardrobe-screen :deep(input:focus-visible) { outline:2px solid var(--brand); outline-offset:2px; }
.wardrobe-screen :deep(button[disabled]) { opacity:0.55; }
@media (min-width:768px) { .wardrobe-screen { padding-left:24px; padding-right:24px; } .item-grid { grid-template-columns:repeat(3,minmax(0,1fr)); } }
@media (min-width:1024px) { .item-grid { grid-template-columns:repeat(4,minmax(0,1fr)); } }
@media (max-width:360px) { .item-grid { gap:12px; } }
</style>
