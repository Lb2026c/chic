<script setup lang="ts">
import { onHide, onPullDownRefresh, onReachBottom, onShow, onUnload } from "@dcloudio/uni-app";
import { computed, ref, watch } from "vue";
import type { ClothingItem } from "../../types/api";
import {
  batchItems, getFacets, listItems, setItemState,
  type BatchAction, type BatchResult, type WardrobeFacets, type WardrobeSort, type WardrobeView,
} from "../../services/wardrobe";
import { ApiError } from "../../services/http";
import ColorDot from "../../components/ColorDot.vue";
import PrivateImage from "../../components/PrivateImage.vue";
import { useSessionStore } from "../../stores/session";
import { swatchOf } from "../../utils/color";
import { go, switchTab, toast } from "../../utils/navigation";
import UiIcon from "../../components/UiIcon.vue";
import EmptyState from "../../components/EmptyState.vue";
import OfflineBanner from "../../components/OfflineBanner.vue";
import Skeleton from "../../components/Skeleton.vue";
import SegmentBar from "../../components/SegmentBar.vue";
import CheckView from "../../components/views/CheckView.vue";
import HealthView from "../../components/views/HealthView.vue";
import SeasonView from "../../components/views/SeasonView.vue";
import { takeSegment } from "../../utils/segment";
import { chooseAddMethod } from "../../utils/addItem";

const session = useSessionStore();
// 衣橱里的小类：衣物列表、体检、换季整理、买前参考
const seg = ref("items");
const segments = [{ key: "items", label: "衣物" }, { key: "health", label: "体检" }, { key: "season", label: "换季" }, { key: "check", label: "买前参考" }];
const items = ref<ClothingItem[]>([]);
const facets = ref<WardrobeFacets | null>(null);
const busy = ref(false); const acting = ref(false); const error = ref(""); const unauthorized = ref(false);
const total = ref(0); const page = ref(0);
const search = ref(""); const group = ref("all"); const season = ref("all");
const color = ref(""); const stateFilter = ref<"" | "laundry" | "stored">("");
const sort = ref<WardrobeSort>("newest");
const view = ref<WardrobeView>("active");
const panelOpen = ref(false);
const selecting = ref(false);
const selected = ref<number[]>([]);
let generation = 0;
let visible = false;
let searchTimer: ReturnType<typeof setTimeout> | undefined;

const groups = [
  { key: "all", label: "全部" }, { key: "upper", label: "上身" }, { key: "lower", label: "下身" },
  { key: "full", label: "连衣裙" }, { key: "shoes", label: "鞋" }, { key: "accessory", label: "包与配饰" },
];
const seasons = [{ key: "all", label: "全部" }, { key: "spring", label: "春" }, { key: "summer", label: "夏" }, { key: "autumn", label: "秋" }, { key: "winter", label: "冬" }];
const sorts: { key: WardrobeSort; label: string }[] = [{ key: "newest", label: "最新添加" }, { key: "oldest", label: "最早添加" }, { key: "name", label: "按名称" }];
const categoryLabels: Record<string, string> = { top: "上装", bottom: "下装", dress: "连衣裙", outerwear: "外套", shoes: "鞋", bag: "包", accessory: "配饰" };
const seasonLabels: Record<string, string> = { spring: "春", summer: "夏", autumn: "秋", winter: "冬" };
const skipText: Record<string, string> = { referenced: "仍被搭配使用", not_found: "已不存在", not_archived: "尚未归档" };

const archived = computed(() => view.value === "archived");
const inSelectMode = computed(() => archived.value || selecting.value);
const hasMore = computed(() => page.value > 0 && items.value.length < total.value);
const filterCount = computed(() => [season.value !== "all", color.value, stateFilter.value, sort.value !== "newest"].filter(Boolean).length);
const hasFilters = computed(() => group.value !== "all" || season.value !== "all" || Boolean(color.value || stateFilter.value || search.value.trim()));
const activeCount = computed(() => facets.value?.total ?? (archived.value ? undefined : total.value));
const archivedCount = computed(() => facets.value?.archived);
const allSelected = computed(() => items.value.length > 0 && items.value.every((item) => selected.value.includes(item.id)));

function count(map: Record<string, number> | undefined, key: string) { return key === "all" || archived.value ? undefined : map?.[key]; }
function itemName(item: ClothingItem) { return item.subCategory || categoryLabels[item.category] || item.category; }
// 吊牌式一行信息：类别 · 颜色 · 季节
function itemTag(item: ClothingItem) {
  const seasonText = !item.seasons?.length ? "" : item.seasons.length === 4 ? "四季" : item.seasons.map((value) => seasonLabels[value] ?? value).join("");
  const label = categoryLabels[item.category] || "";
  return [item.subCategory && item.subCategory !== label ? label : "", item.colorName, item.material, seasonText].filter(Boolean).join(" · ");
}

function cancelSearch() { if (searchTimer !== undefined) { clearTimeout(searchTimer); searchTimer = undefined; } }
function invalidate() {
  cancelSearch(); generation++;
  items.value = []; total.value = 0; page.value = 0; error.value = ""; busy.value = false; selected.value = [];
}
function clear() { invalidate(); unauthorized.value = false; acting.value = false; facets.value = null; selecting.value = false; }
function resetFilters() { search.value = ""; group.value = "all"; season.value = "all"; color.value = ""; stateFilter.value = ""; sort.value = "newest"; }
// 再点一次已选项即取消
const colorOptions = computed(() => facets.value?.colors ?? []);
function toggleColor(name: string) { color.value = color.value === name ? "" : name; }

// 搜索输入防抖；其余筛选立即生效。
watch([group, season, color, sort, view, stateFilter], (next, prev) => {
  invalidate();
  if (next[4] !== prev[4]) { selecting.value = false; panelOpen.value = false; }
  if (visible && session.user && !unauthorized.value) void load();
}, { flush: "sync" });
watch(search, () => {
  invalidate();
  if (!visible || !session.user || unauthorized.value) return;
  busy.value = true;
  searchTimer = setTimeout(() => { searchTimer = undefined; busy.value = false; void load(); }, 300);
}, { flush: "sync" });
watch(() => session.user?.id, () => { clear(); if (visible) void load(); }, { flush: "sync" });
onShow(() => { visible = true; const next = takeSegment("wardrobe"); if (next && segments.some((entry) => entry.key === next)) seg.value = next; invalidate(); void load(); });
onHide(() => { visible = false; invalidate(); acting.value = false; });
onUnload(() => { visible = false; invalidate(); });
onReachBottom(() => { if (hasMore.value && !error.value) void load(false); });
// 下拉刷新：只刷新衣物列表；其他小类各自在进入时读取
onPullDownRefresh(async () => {
  if (seg.value === "items" && session.user && !acting.value) { invalidate(); await load(); }
  uni.stopPullDownRefresh();
});

function fail(e: unknown) {
  if (e instanceof ApiError && e.status === 401) {
    clear(); unauthorized.value = true; error.value = "登录已过期，请前往账号页重新登录。";
  } else error.value = e instanceof Error ? e.message : "读取衣橱失败";
}
async function loadFacets(request: number) {
  try {
    const result = await getFacets();
    if (request === generation) facets.value = result;
  } catch { /* 统计只用于筛选面板，失败不影响列表 */ }
}
async function load(reset = true) {
  if (busy.value || acting.value) return;
  if (!session.user) { clear(); return; }
  const request = generation;
  busy.value = true; error.value = ""; unauthorized.value = false;
  try {
    const result = await listItems(reset ? 1 : page.value + 1, 50, {
      status: view.value,
      group: group.value === "all" ? undefined : group.value,
      season: season.value === "all" ? undefined : season.value,
      color: color.value || undefined, state: stateFilter.value || undefined,
      q: search.value.trim() || undefined, sort: sort.value,
    });
    if (request !== generation) return;
    items.value = reset ? result.items : [...new Map([...items.value, ...result.items].map((item) => [item.id, item])).values()];
    total.value = result.total; page.value = result.page;
    if (reset) void loadFacets(request);
  } catch (e) { if (request === generation) fail(e); }
  finally { if (request === generation) busy.value = false; }
}

function add() { if (!acting.value) chooseAddMethod(); }
function open(item: ClothingItem) {
  if (acting.value) return;
  if (inSelectMode.value) { pick(item.id); return; }
  go(`pages/wardrobe/edit?id=${item.id}`);
}
function pick(id: number) { selected.value = selected.value.includes(id) ? selected.value.filter((value) => value !== id) : [...selected.value, id]; }
function toggleSelecting() { selecting.value = !selecting.value; selected.value = []; panelOpen.value = false; }
function toggleAll() { selected.value = allSelected.value ? [] : items.value.map((item) => item.id); }

function confirm(title: string, content: string): Promise<boolean> {
  return new Promise((resolve) => uni.showModal({ title, content, success: (result) => resolve(result.confirm), fail: () => resolve(false) }));
}
function summarize(action: BatchAction, result: BatchResult) {
  const verb = { archive: "已归档", restore: "已恢复", delete: "已永久删除" }[action];
  const head = result.succeeded.length ? `${verb} ${result.succeeded.length} 件` : "没有衣物被处理";
  if (!result.skipped.length) return head;
  const reasons = [...new Set(result.skipped.map((entry) => skipText[entry.reason] ?? entry.reason))].join("、");
  return `${head}；${result.skipped.length} 件未处理（${reasons}）`;
}
async function runState(patch: { laundry?: boolean; stored?: boolean; seasons?: string[] }) {
  if (!selected.value.length || acting.value || busy.value) return;
  const ids = [...selected.value];
  const request = generation;
  acting.value = true;
  try {
    const result = await setItemState(ids, patch);
    if (request !== generation) return;
    toast(`已更新 ${result.updated.length} 件`);
    acting.value = false;
    selecting.value = false;
    invalidate();
    await load();
  } catch (e) { if (request === generation) { fail(e); toast(error.value); } }
  finally { if (request === generation) acting.value = false; }
}
const seasonChoices: Array<{ label: string; value: string[] }> = [
  { label: "春秋", value: ["spring", "autumn"] }, { label: "春夏", value: ["spring", "summer"] }, { label: "秋冬", value: ["autumn", "winter"] },
  { label: "夏季", value: ["summer"] }, { label: "冬季", value: ["winter"] }, { label: "四季", value: ["spring", "summer", "autumn", "winter"] }, { label: "清空季节", value: [] },
];
function chooseSeasons() {
  if (!selected.value.length || acting.value || busy.value) return;
  uni.showActionSheet({
    itemList: seasonChoices.map((choice) => choice.label),
    success: ({ tapIndex }) => { const picked = seasonChoices[tapIndex]; if (picked) void runState({ seasons: picked.value }); },
  });
}
async function runBatch(action: BatchAction) {
  if (!selected.value.length || acting.value || busy.value) return;
  const ids = [...selected.value];
  if (action === "archive" && !(await confirm("归档衣物", `归档 ${ids.length} 件衣物？归档后可以在“已归档”里恢复，仍被搭配使用的会被跳过。`))) return;
  if (action === "delete" && !(await confirm("永久删除", `永久删除 ${ids.length} 件衣物？删除后无法恢复，不再被使用的照片也会一并删除。`))) return;
  const request = generation;
  acting.value = true;
  try {
    const result = await batchItems(action, ids);
    if (request !== generation) return;
    toast(summarize(action, result));
    acting.value = false;
    selecting.value = false;
    invalidate();
    await load();
  } catch (e) { if (request === generation) { fail(e); toast(error.value); } }
  finally { if (request === generation) acting.value = false; }
}
</script>

<template>
  <view class="screen wardrobe-screen">
    <view class="page-head editorial-heading flat">
      <view>
        <text class="editorial-title" role="heading" aria-level="1">我的衣橱</text>
      </view>
      <button class="add-button icon-action" :disabled="acting" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="add"><UiIcon name="plus-light" />添加衣物</button>
    </view>
    <SegmentBar v-if="session.user && !unauthorized" v-model="seg" :options="segments" />
    <OfflineBanner v-if="seg === 'items'" @retry="invalidate(); load()" />
    <view v-if="!session.user || unauthorized" class="state"><text>{{ unauthorized ? error : '登录或开启游客体验后查看衣橱。' }}</text><button class="text-button" @tap="switchTab('pages/account/index')">前往账号页</button></view>
    <template v-else-if="seg === 'items'">
      <view class="view-tabs" role="tablist">
        <button class="view-tab" :class="{ active: !archived }" role="tab" :aria-selected="!archived" :disabled="acting" @tap="view = 'active'">在用{{ activeCount !== undefined ? ` ${activeCount}` : '' }}</button>
        <button class="view-tab" :class="{ active: archived }" role="tab" :aria-selected="archived" :disabled="acting" @tap="view = 'archived'">已归档{{ archivedCount !== undefined ? ` ${archivedCount}` : '' }}</button>
      </view>

      <view class="search-field">
        <UiIcon name="search" />
        <input v-model="search" :disabled="acting" placeholder="搜索衣物" confirm-type="search" />
        <button v-if="search" class="text-button" :disabled="acting" @tap="search = ''">清除</button>
      </view>

      <scroll-view scroll-x class="filter-scroll">
        <view class="filter-list">
          <button v-for="option in groups" :key="option.key" class="filter-chip motion-selection" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" :disabled="acting" :class="{ active: group === option.key }" :aria-pressed="group === option.key" @tap="group = option.key">
            {{ option.label }}<text v-if="count(facets?.groups, option.key) !== undefined" class="chip-count">{{ count(facets?.groups, option.key) }}</text>
          </button>
        </view>
      </scroll-view>

      <view class="toolbar">
        <button class="tool-button" :class="{ active: panelOpen || filterCount > 0 }" :disabled="acting" :aria-expanded="panelOpen" @tap="panelOpen = !panelOpen">
          筛选与排序{{ filterCount ? `（${filterCount}）` : '' }}<UiIcon name="chevron" class="tool-chevron" :class="{ open: panelOpen }" />
        </button>
        <button v-if="!archived" class="tool-button" :class="{ active: selecting }" :disabled="acting || !items.length" @tap="toggleSelecting">{{ selecting ? '完成' : '选择' }}</button>
      </view>

      <view v-if="panelOpen" class="filter-panel">
        <view class="panel-block">
          <text class="panel-title">季节</text>
          <view class="chip-row">
            <button v-for="option in seasons" :key="option.key" class="mini-chip" :class="{ active: season === option.key }" :aria-pressed="season === option.key" @tap="season = option.key">{{ option.label }}<text v-if="count(facets?.seasons, option.key) !== undefined" class="chip-count">{{ count(facets?.seasons, option.key) }}</text></button>
          </view>
        </view>
        <view v-if="colorOptions.length" class="panel-block">
          <text class="panel-title">颜色</text>
          <view class="chip-row">
            <button v-for="option in colorOptions" :key="option.name" class="mini-chip" :class="{ active: color === option.name }" :aria-pressed="color === option.name" @tap="toggleColor(option.name)">{{ option.name }}<text class="chip-count">{{ option.count }}</text></button>
          </view>
        </view>
        <view class="panel-block">
          <text class="panel-title">状态</text>
          <view class="chip-row">
            <button class="mini-chip" :class="{ active: !stateFilter }" :aria-pressed="!stateFilter" @tap="stateFilter = ''">全部</button>
            <button class="mini-chip" :class="{ active: stateFilter === 'laundry' }" :aria-pressed="stateFilter === 'laundry'" @tap="stateFilter = stateFilter === 'laundry' ? '' : 'laundry'">待洗</button>
            <button class="mini-chip" :class="{ active: stateFilter === 'stored' }" :aria-pressed="stateFilter === 'stored'" @tap="stateFilter = stateFilter === 'stored' ? '' : 'stored'">收纳中</button>
          </view>
        </view>
        <view class="panel-block">
          <text class="panel-title">排序</text>
          <view class="chip-row">
            <button v-for="option in sorts" :key="option.key" class="mini-chip" :class="{ active: sort === option.key }" :aria-pressed="sort === option.key" @tap="sort = option.key">{{ option.label }}</button>
          </view>
        </view>
      </view>

      <view v-if="hasFilters" class="filter-status">
        <text>{{ busy && !items.length ? '查询中…' : `找到 ${total} 件${archived ? '已归档' : ''}衣物` }}</text>
        <button v-if="hasFilters" class="text-button" :disabled="acting" @tap="resetFilters">清除筛选</button>
      </view>
      <Skeleton v-if="busy && !items.length && !error" kind="grid" :count="4" />
      <view v-if="error" class="state"><text>{{ error }}</text><button class="text-button" :disabled="busy || acting" @tap="load(page === 0)">重试</button></view>
      <EmptyState v-if="!busy && !error && !items.length && !hasFilters && !archived" title="衣橱还是空的" hint="拍几件常穿的，或者直接勾选常见单品，30 秒就能建好。" action="添加衣物" second="勾选常见单品" @action="add" @second="go('pages/wardrobe/starter')" />
      <view v-else-if="!busy && !error && !items.length" class="state">
        <text class="empty-title">{{ hasFilters ? '没有符合条件的衣物' : '没有已归档的衣物' }}</text>
        <button v-if="hasFilters" class="text-button" :disabled="acting" @tap="resetFilters">清除筛选</button>
      </view>

      <view v-if="items.length" class="item-grid">
        <view v-for="(item, index) in items" :key="item.id" class="item-card editorial-interactive rise" :style="{ animationDelay: `${Math.min(index, 8) * 50}ms` }" :class="{ picked: selected.includes(item.id) }" @tap="open(item)">
          <view class="item-media">
            <PrivateImage thumb v-if="item.thumbUrl || item.imageUrl" :src="item.thumbUrl || item.imageUrl" :alt="itemName(item)" />
            <view v-else class="photo-empty"><text>未添加照片</text></view>
            <text v-if="item.laundry || item.stored" class="state-tag">{{ item.laundry ? '待洗' : '收纳中' }}</text>
            <view v-if="inSelectMode" class="check" :class="{ on: selected.includes(item.id) }" role="checkbox" :aria-checked="selected.includes(item.id)" :aria-label="`选择${itemName(item)}`" />
          </view>
          <view class="item-info">
            <text class="item-name">{{ itemName(item) }}</text>
            <view v-if="itemTag(item)" class="item-meta"><ColorDot :color="swatchOf(item)" /><text>{{ itemTag(item) }}</text></view>
          </view>
        </view>
      </view>
      <button v-if="hasMore" class="load-more" :disabled="busy || acting" @tap="load(false)">{{ busy ? '加载中…' : `加载更多（${items.length} / ${total}）` }}</button>

      <view v-if="inSelectMode && items.length" class="action-bar">
        <view class="action-info">
          <button class="text-button" :disabled="acting" @tap="toggleAll">{{ allSelected ? '取消全选' : '全选已加载' }}</button>
          <text class="action-count">已选 {{ selected.length }} 件</text>
        </view>
        <view class="action-buttons">
          <template v-if="!archived">
            <button class="action-secondary" :disabled="!selected.length || acting" @tap="runState({ laundry: stateFilter !== 'laundry' })">{{ stateFilter === 'laundry' ? '洗好了' : '待洗' }}</button>
            <button class="action-secondary" :disabled="!selected.length || acting" @tap="runState({ stored: stateFilter !== 'stored' })">{{ stateFilter === 'stored' ? '取出' : '收起' }}</button>
            <button class="action-secondary" :disabled="!selected.length || acting" @tap="chooseSeasons">改季节</button>
            <button class="action-primary" :disabled="!selected.length || acting" @tap="runBatch('archive')">归档</button>
          </template>
          <template v-else>
            <button class="action-secondary" :disabled="!selected.length || acting" @tap="runBatch('restore')">恢复</button>
            <button class="action-danger" :disabled="!selected.length || acting" @tap="runBatch('delete')">永久删除</button>
          </template>
        </view>
      </view>
    </template>
    <HealthView v-else-if="seg === 'health'" />
    <SeasonView v-else-if="seg === 'season'" />
    <CheckView v-else-if="seg === 'check'" />
  </view>
</template>

<style scoped>
.wardrobe-screen { color:var(--ink); background:var(--canvas); padding:24px 16px calc(32px + env(safe-area-inset-bottom)); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif; font-size:14px; line-height:1.5; }
.page-head { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:24px; }
.add-button { width:auto; margin:0; min-width:44px; min-height:48px; line-height:48px; padding:0 16px; border-radius:var(--radius-sm); background:var(--brand); color:var(--surface); font-size:14px; font-weight:500; }
.view-tabs { display:flex; gap:8px; margin-bottom:16px; }
.view-tab { width:auto; margin:0; min-width:44px; min-height:44px; line-height:44px; padding:0 16px; border-radius:var(--radius-sm); background:transparent; color:var(--muted); font-size:14px; }
.view-tab.active { background:var(--brand-soft); color:var(--brand); }
.search-field { min-height:48px; display:flex; align-items:center; gap:8px; padding:0 12px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); }
.search-field input { flex:1; min-width:0; height:48px; color:var(--ink); font-size:14px; }
.search-help { display:block; margin-top:8px; color:var(--muted); font-size:12px; line-height:20px; }
.filter-scroll { width:100%; white-space:nowrap; margin-top:16px; }
.filter-list { display:flex; gap:8px; padding-bottom:4px; }
.filter-chip { flex-shrink:0; width:auto; margin:0; min-width:44px; min-height:44px; line-height:44px; padding:0 16px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--muted); font-size:14px; }
.filter-chip.active { border-color:var(--line-strong); background:var(--brand-soft); color:var(--brand); font-weight:500; }
.chip-count { margin-left:4px; font-size:12px; font-variant-numeric:tabular-nums; opacity:.8; }
.toolbar { display:flex; gap:8px; margin-top:8px; }
.tool-button { width:auto; margin:0; display:inline-flex; align-items:center; gap:4px; min-width:44px; min-height:44px; line-height:44px; padding:0 12px; border-radius:var(--radius-sm); background:transparent; color:var(--muted); font-size:14px; }
.tool-button.active { color:var(--brand); }
.tool-chevron { --icon-size:16px; transform:rotate(90deg); transition:transform var(--motion-fast) var(--ease-out); }
.tool-chevron.open { transform:rotate(-90deg); }
.filter-panel { margin-top:8px; padding:16px; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); }
.panel-block + .panel-block { margin-top:16px; }
.panel-title { display:block; margin-bottom:8px; color:var(--secondary); font-size:12px; line-height:20px; }
.chip-row { display:flex; flex-wrap:wrap; gap:8px; }
.mini-chip { width:auto; margin:0; min-width:44px; min-height:44px; line-height:44px; padding:0 12px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--muted); font-size:14px; }
.mini-chip.active { border-color:var(--line-strong); background:var(--brand-soft); color:var(--brand); font-weight:500; }
.filter-status { min-height:56px; display:flex; align-items:center; justify-content:space-between; gap:8px; color:var(--muted); font-size:12px; font-variant-numeric:tabular-nums; }
.item-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:24px 16px; }
.item-card { min-width:0; border:0; background:transparent; cursor:pointer; }
.item-card.picked .item-media::after { content:""; position:absolute; inset:0; border:2px solid var(--brand); border-radius:8px; }
.wardrobe-screen .item-card.editorial-interactive:hover { background-color:transparent; }
.item-media { width:100%; aspect-ratio:4 / 5; position:relative; overflow:hidden; border-radius:8px; background:var(--raised); }
.item-media :deep(.private-image),.item-media :deep(.private-image-placeholder) { position:absolute; inset:0; width:100%; height:100%; }
.wardrobe-screen :deep(.private-image-placeholder) { background:var(--canvas); color:var(--muted); font-size:12px; }
.photo-empty { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; color:var(--muted); font-size:12px; }
.check { position:absolute; top:8px; right:8px; width:24px; height:24px; border:1px solid var(--line-strong); border-radius:var(--radius-sm); background:var(--surface); }
.check.on { border-color:var(--brand); background:var(--brand); }
.check.on::after { content:""; position:absolute; left:8px; top:3px; width:6px; height:12px; border:solid var(--surface); border-width:0 2px 2px 0; transform:rotate(45deg); }
.item-info { padding:8px 0 0; }
.item-name,.item-meta { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.item-name { color:var(--ink); font-size:16px; line-height:24px; font-weight:500; }
.item-meta { margin-top:4px; color:var(--muted); font-size:12px; line-height:20px; }
.state { margin:16px 0 24px; padding:32px 16px; text-align:center; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); color:var(--muted); font-size:14px; line-height:1.6; }
.empty-title { display:block; color:var(--ink); font-size:18px; font-weight:500; }
.empty-action { margin:24px auto 0; }
.text-button { width:auto; margin:0; min-width:44px; min-height:44px; line-height:44px; padding:0 8px; border-radius:var(--radius-sm); background:transparent; color:var(--brand); font-size:14px; }
.state .text-button { margin:12px auto 0; }
.load-more { width:100%; margin-top:24px; min-height:48px; line-height:48px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--brand); font-size:14px; }
.action-bar { position:sticky; bottom:0; z-index:5; margin:24px -16px calc(-32px - env(safe-area-inset-bottom)); padding:12px 16px calc(12px + env(safe-area-inset-bottom)); display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; border-top:1px solid var(--line); background:var(--surface); }
.action-info { display:flex; align-items:center; gap:8px; }
.action-count { color:var(--muted); font-size:14px; font-variant-numeric:tabular-nums; }
.action-buttons { display:flex; flex-wrap:wrap; gap:8px; }
.action-primary,.action-secondary,.action-danger { width:auto; margin:0; min-width:88px; min-height:48px; line-height:48px; padding:0 16px; border-radius:var(--radius-sm); font-size:14px; font-weight:500; }
.action-primary { background:var(--brand); color:var(--surface); }
.action-secondary { border:1px solid var(--line-strong); background:var(--surface); color:var(--brand); }
.action-danger { background:var(--danger-soft); color:var(--danger); }
.wardrobe-screen :deep(button),.wardrobe-screen :deep(input) { font-family:inherit; }
.wardrobe-screen :deep(button:focus-visible),.wardrobe-screen :deep(input:focus-visible) { outline:2px solid var(--brand); outline-offset:2px; }
.wardrobe-screen :deep(button[disabled]) { opacity:0.55; }
@media (min-width:768px) { .wardrobe-screen { padding-left:24px; padding-right:24px; } .item-grid { grid-template-columns:repeat(3,minmax(0,1fr)); } .action-bar { margin-left:-24px; margin-right:-24px; padding-left:24px; padding-right:24px; } }
@media (min-width:1024px) { .item-grid { grid-template-columns:repeat(4,minmax(0,1fr)); } }
@media (max-width:360px) { .item-grid { gap:12px; } }
.state-tag { position:absolute; left:8px; top:8px; padding:0 6px; border-radius:4px; background:rgba(21,23,26,.72); color:#fff; font-size:11px; line-height:18px; }
</style>
