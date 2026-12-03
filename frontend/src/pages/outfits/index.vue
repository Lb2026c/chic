<script setup lang="ts">
import { onHide, onPullDownRefresh, onReachBottom, onShow } from "@dcloudio/uni-app";
import { computed, ref, watch } from "vue";
import type { ClothingItem, Outfit } from "../../types/api";
import { listOutfits, removeOutfit, saveOutfit, updateOutfit } from "../../services/outfits";
import { listAllItems } from "../../services/wardrobe";
import { ApiError } from "../../services/http";
import { useSessionStore } from "../../stores/session";
import PrivateImage from "../../components/PrivateImage.vue";
import { go, switchTab, toast } from "../../utils/navigation";
import UiIcon from "../../components/UiIcon.vue";
import TryOn from "../../components/TryOn.vue";
import SegmentBar from "../../components/SegmentBar.vue";
import PackingView from "../../components/views/PackingView.vue";
import PlansView from "../../components/views/PlansView.vue";
import ShareView from "../../components/views/ShareView.vue";
import CalendarView from "../../components/views/CalendarView.vue";
import EmptyState from "../../components/EmptyState.vue";
import OfflineBanner from "../../components/OfflineBanner.vue";
import Skeleton from "../../components/Skeleton.vue";
import { logWear, todayTemperature } from "../../services/activity";
import { getShare } from "../../services/share";
import { takeSegment } from "../../utils/segment";
import { FEATURES } from "../../utils/features";
import { useUnlock } from "../../composables/useUnlock";
import { useTabSwipe } from "../../composables/useTabSwipe";
const { tabEnterClass, onSwipeStart, onSwipeEnd } = useTabSwipe(2);

const session = useSessionStore();
// 搭配里的小类：已保存的搭配、按场合选、日程、出行打包、共享衣橱
const seg = ref("outfits");
const shareBadge = ref(0);
let badgeRequest = 0;
// 衣橱不到 10 件时只有“我的搭配”和“场合”；日历、日程、出行、共享等够了再出现（见 useUnlock）。有人给你发了共享建议时，“共享”照常显示。
const { unlocked } = useUnlock();
const segments = computed(() => [
  { key: "outfits", label: "我的搭配" },
  ...(unlocked.value ? [{ key: "calendar", label: "日历" }] : []),
  ...(unlocked.value ? [{ key: "plans", label: "日程" }, { key: "packing", label: "出行" }] : []),
  ...(FEATURES.share && (unlocked.value || shareBadge.value > 0) ? [{ key: "share", label: "共享", badge: shareBadge.value }] : []),
]);
watch(segments, (list) => { if (!list.some((entry) => entry.key === seg.value)) seg.value = "outfits"; });
async function refreshBadge() {
  const request = ++badgeRequest;
  const userId = session.user?.id;
  if (!userId) { shareBadge.value = 0; return; }
  try {
    const result = await getShare();
    if (request === badgeRequest && session.user?.id === userId) shareBadge.value = result.unreadSuggestions;
  } catch { if (request === badgeRequest && session.user?.id === userId) shareBadge.value = 0; }
}
const wearing = ref(false);
async function wear(item: Outfit) {
  if (locked.value || wearing.value) return;
  wearing.value = true;
  try {
    const temperature = await todayTemperature();
    await logWear({ itemIds: item.itemIds, outfitId: item.id, ...(temperature === undefined ? {} : { temperature }) });
    toast("已记录今天穿了这套");
  } catch (e) { toast(e instanceof Error ? e.message : "记录失败，请重试"); }
  finally { wearing.value = false; }
}
const outfits = ref<Outfit[]>([]);
const clothes = ref<ClothingItem[]>([]);
const busy = ref(false); const saving = ref(false); const deleting = ref(false);
const error = ref(""); const formError = ref(""); const unauthorized = ref(false);
const total = ref(0); const page = ref(0); const expanded = ref<number | null>(null);
const editorOpen = ref(false); const editingId = ref<number | null>(null);
const name = ref(""); const selectedIds = ref<number[]>([]); const search = ref("");
let generation = 0;
let visible = false;
const locked = computed(() => busy.value || saving.value || deleting.value);
const hasMore = computed(() => outfits.value.length < total.value);
const clothesById = computed(() => new Map(clothes.value.map((item) => [item.id, item])));
const categoryNames: Record<string, string> = { top: "上装", bottom: "下装", dress: "连衣裙", outerwear: "外套", shoes: "鞋", bag: "包", accessory: "配饰" };
function clothingName(id: number) {
  const item = clothesById.value.get(id);
  return item ? item.subCategory || [item.colorName, categoryNames[item.category] || item.category].filter(Boolean).join(" ") : "暂不可用的衣物";
}
function clothingImage(id: number) { const item = clothesById.value.get(id); return item?.thumbUrl || item?.imageUrl || ""; }
const filteredClothes = computed(() => clothes.value.filter((item) => `${clothingName(item.id)} ${item.material || ""} ${item.styleTags?.join(" ") ?? ""}`.toLowerCase().includes(search.value.trim().toLowerCase())));
const selectedItems = computed(() => selectedIds.value.map((id) => clothesById.value.get(id)).filter((item): item is ClothingItem => !!item));
const unavailableIds = computed(() => selectedIds.value.filter((id) => !clothesById.value.has(id)));
function closeEditor() { editorOpen.value = false; editingId.value = null; name.value = ""; selectedIds.value = []; search.value = ""; formError.value = ""; }
function clear() {
  generation++; outfits.value = []; clothes.value = []; total.value = 0; page.value = 0; expanded.value = null;
  busy.value = false; saving.value = false; deleting.value = false; error.value = ""; unauthorized.value = false;
  closeEditor();
}
watch(() => session.user?.id, () => { clear(); seg.value = "outfits"; badgeRequest++; shareBadge.value = 0; if (visible) { void load(); void refreshBadge(); } }, { flush: "sync" });
onShow(() => {
  visible = true;
  const next = takeSegment("outfits");
  if (next && segments.value.some((entry) => entry.key === next)) seg.value = next;
  void refreshBadge();
  // 正在编辑时不要清掉填到一半的内容（比如去“添加衣物”再回来）
  if (!locked.value) { if (!editorOpen.value) closeEditor(); void load(); }
});
onHide(() => { visible = false; });
onReachBottom(() => { if (hasMore.value && !error.value) void load(false); });
onPullDownRefresh(async () => {
  if (seg.value === "outfits" && session.user && !locked.value) { await Promise.all([load(), refreshBadge()]); }
  uni.stopPullDownRefresh();
});
function fail(e: unknown, form = false) {
  if (e instanceof ApiError && e.status === 401) { clear(); unauthorized.value = true; error.value = "登录已过期，请前往账号页重新登录。"; }
  else if (form) formError.value = e instanceof Error ? e.message : "保存失败，请重试";
  else error.value = e instanceof Error ? e.message : "读取搭配失败，请重试";
}
async function load(reset = true) {
  if (locked.value) return;
  if (!session.user) { clear(); return; }
  const request = generation;
  busy.value = true; error.value = ""; unauthorized.value = false;
  try {
    const [result, wardrobe] = await Promise.all([listOutfits(reset ? 1 : page.value + 1), reset ? listAllItems() : Promise.resolve(clothes.value)]);
    if (request !== generation) return;
    outfits.value = reset ? result.items : [...new Map([...outfits.value, ...result.items].map((item) => [item.id, item])).values()];
    clothes.value = wardrobe; total.value = result.total; page.value = result.page;
  } catch (e) { if (request === generation) fail(e); }
  finally { if (request === generation) busy.value = false; }
}
function openEditor(item?: Outfit) {
  if (locked.value || error.value) return;
  closeEditor(); editorOpen.value = true;
  if (item) { editingId.value = item.id; name.value = item.name || ""; selectedIds.value = [...item.itemIds]; expanded.value = item.id; }
}
function toggleItem(id: number) {
  if (locked.value) return;
  if (selectedIds.value.includes(id)) selectedIds.value = selectedIds.value.filter((value) => value !== id);
  else if (selectedIds.value.length < 20) selectedIds.value = [...selectedIds.value, id];
  else toast("每套搭配最多选择 20 件单品");
}
async function submit() {
  if (locked.value || !session.user || !editorOpen.value) return;
  const title = name.value.trim();
  if (!title || title.length > 80) { formError.value = "请填写 1 至 80 字的搭配名称"; return; }
  if (!selectedIds.value.length || selectedIds.value.length > 20) { formError.value = "请选择 1 至 20 件衣物"; return; }
  if (unavailableIds.value.length) { formError.value = "请先移除暂不可用的单品，再选择替代衣物"; return; }
  const request = generation; saving.value = true; formError.value = "";
  try {
    if (editingId.value) await updateOutfit(editingId.value, { name: title, itemIds: [...selectedIds.value] });
    else await saveOutfit([...selectedIds.value], title);
    if (request !== generation) return;
    toast(editingId.value ? "搭配已更新" : "搭配已保存");
    closeEditor(); saving.value = false;
    await load();
  } catch (e) { if (request === generation) fail(e, true); }
  finally { if (request === generation) saving.value = false; }
}
function remove(item: Outfit) {
  if (locked.value) return;
  const request = generation; deleting.value = true;
  uni.showModal({
    title: "删除搭配", content: "只会删除这份搭配记录，不会删除衣橱中的单品。",
    success: async ({ confirm }) => {
      if (!confirm || request !== generation) { if (request === generation) deleting.value = false; return; }
      try {
        await removeOutfit(item.id);
        if (request !== generation) return;
        outfits.value = outfits.value.filter((row) => row.id !== item.id); total.value = Math.max(0, total.value - 1);
        if (editingId.value === item.id) closeEditor();
        toast("搭配已删除"); deleting.value = false;
        await load();
      } catch (e) { if (request === generation) fail(e); }
      finally { if (request === generation) deleting.value = false; }
    },
    fail: () => { if (request === generation) deleting.value = false; },
  });
}
</script>

<template>
  <view class="screen outfits-screen" :class="tabEnterClass" @touchstart="onSwipeStart" @touchend="onSwipeEnd">
    <view class="editorial-heading flat">
      <text class="editorial-title" role="heading" aria-level="1">搭配</text>
    </view>
    <SegmentBar v-if="session.user && !unauthorized" v-model="seg" :options="segments" />
    <OfflineBanner v-if="seg === 'outfits'" @retry="load()" />
    <view v-if="!session.user || unauthorized" class="state"><text>{{ unauthorized ? error : '登录，保存自己的搭配。' }}</text><button class="text-button" @tap="switchTab('pages/account/index')">前往账号页</button></view>
    <template v-else-if="seg === 'outfits'">
      <view class="toolbar"><text class="count">共 {{ total }} 套</text><button class="create-button icon-action" :disabled="locked || !!error" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="openEditor()"><UiIcon name="plus-light" />新建搭配</button></view>
      <Skeleton v-if="busy && !outfits.length && !error" kind="list" :count="4" />
      <view v-if="error" class="state"><text>{{ error }}</text><button class="text-button" :disabled="locked" @tap="load(page === 0)">重试</button></view>

      <view v-if="editorOpen" class="editor">
        <view class="toolbar editor-toolbar">
          <view>
            <text class="editor-title">{{ editingId ? '编辑搭配' : '新建搭配' }}</text>
          </view>
          <button class="text-button" :disabled="locked" @tap="closeEditor">取消</button>
        </view>
        <text class="label">搭配名称 <text class="required">必填</text></text>
        <input v-model="name" class="input" :disabled="locked" placeholder="例如：周五通勤" maxlength="80" />
        <view class="selection-header">
          <text class="label">选择衣物</text>
          <text class="selection-count">已选 {{ selectedIds.length }} / 20 件</text>
        </view>
        <view v-if="selectedIds.length" class="selected-list">
          <button v-for="id in selectedIds" :key="id" class="selected-chip" :disabled="locked" @tap="toggleItem(id)">
            <text>{{ clothingName(id) }}</text><text class="chip-remove">移除</text>
          </button>
        </view>
        <TryOn v-if="selectedItems.length" :items="selectedItems" />
        <text v-if="unavailableIds.length" class="error-message">有单品暂不可用，请移除后选择替代衣物</text>
        <view v-if="!clothes.length" class="state">
          <text>衣橱还没有衣物，先添加几件再来搭配。</text>
          <button class="text-button" @tap="go('pages/wardrobe/edit')">添加衣物</button>
        </view>
        <template v-else>
          <view class="picker-search">
            <view class="picker-search-field"><UiIcon name="search" /><input v-model="search" class="input" :disabled="locked" placeholder="搜索名称、颜色或风格" /></view>
            <button v-if="search" class="text-button" :disabled="locked" @tap="search = ''">清除</button>
          </view>
          <text class="hint picker-result">共 {{ clothes.length }} 件 · 匹配 {{ filteredClothes.length }} 件</text>
          <scroll-view scroll-y class="picker-scroll">
            <view class="picker-grid">
              <button v-for="item in filteredClothes" :key="item.id" class="pick-item editorial-interactive" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90"
                :class="{ chosen: selectedIds.includes(item.id) }" :disabled="locked" @tap="toggleItem(item.id)">
                <view class="pick-image">
                  <PrivateImage thumb v-if="item.thumbUrl || item.imageUrl" :src="item.thumbUrl || item.imageUrl" :alt="clothingName(item.id)" />
                  <view v-else class="photo-empty"><text>未添加照片</text></view>
                </view>
                <text class="pick-name">{{ clothingName(item.id) }}</text>
                <view class="pick-meta">
                  <text class="pick-category">{{ categoryNames[item.category] || item.category }}</text>
                  <text v-if="selectedIds.includes(item.id)" class="selection-state">已选</text>
                </view>
              </button>
            </view>
            <view v-if="!filteredClothes.length" class="picker-empty">没有匹配的衣物，试试其他关键词</view>
          </scroll-view>
        </template>
        <text v-if="formError" class="error-message">{{ formError }}</text>
        <view class="editor-save">
          <button class="save-button" :disabled="locked || !clothes.length" @tap="submit">
            {{ saving ? '保存中…' : editingId ? '保存修改' : '保存搭配' }}
          </button>
        </view>
      </view>

      <EmptyState v-if="!busy && !error && !outfits.length && !editorOpen" art="box" title="还没有保存的搭配" hint="从衣橱里挑几件，或者按场合让我给你搭，都能存在这里。" action="新建搭配" second="按场合选" @action="openEditor()" @second="seg = 'scenes'" />
      <view class="outfit-list">
        <view v-for="(item, index) in outfits" :key="item.id" class="outfit-card editorial-interactive rise" :style="{ animationDelay: `${Math.min(index, 8) * 50}ms` }">
          <view class="outfit-info" @tap="expanded = expanded === item.id ? null : item.id">
            <view class="outfit-heading">
              <text class="outfit-name">{{ item.name || '未命名搭配' }}</text>
              <text class="outfit-meta">{{ item.itemIds.length }} 件单品</text>
              <view class="outfit-preview">
                <view v-for="id in item.itemIds.slice(0, 3)" :key="id" class="preview-image">
                  <PrivateImage thumb v-if="clothingImage(id)" :src="clothingImage(id)" :alt="clothingName(id)" />
                  <view v-else class="photo-empty"><text>{{ clothesById.has(id) ? '未添加照片' : '衣物暂不可用' }}</text></view>
                </view>
              </view>
            </view>
            <text class="expand-mark">{{ expanded === item.id ? '−' : '＋' }}</text>
          </view>
          <view v-if="expanded === item.id" class="details">
            <view v-for="id in item.itemIds" :key="id" class="detail-item">
              <view class="detail-image">
                <PrivateImage thumb v-if="clothingImage(id)" :src="clothingImage(id)" :alt="clothingName(id)" />
                <view v-else class="photo-empty"><text>{{ clothesById.has(id) ? '未添加照片' : '衣物暂不可用' }}</text></view>
              </view>
              <view class="detail-copy">
                <text class="detail-name">{{ clothingName(id) }}</text>
                <text v-if="clothesById.get(id)?.colorName || clothesById.get(id)?.material" class="outfit-meta">{{ [clothesById.get(id)?.colorName, clothesById.get(id)?.material].filter(Boolean).join(' · ') }}</text>
              </view>
            </view>
            <text v-if="!item.itemIds.length" class="hint">这套搭配暂无单品，可编辑后补充。</text>
          </view>
          <view class="card-actions">
            <button class="text-button" :disabled="locked || !!error || wearing" @tap.stop="wear(item)">{{ wearing ? '正在记录…' : '今天穿这套' }}</button>
            <button class="text-button" :disabled="locked || !!error" @tap.stop="openEditor(item)">编辑搭配</button>
            <button class="delete-button" :disabled="locked" @tap.stop="remove(item)">删除搭配</button>
          </view>
        </view>
      </view>
      <button v-if="hasMore" class="load-more" :disabled="locked" @tap="load(false)">{{ busy ? '加载中…' : `加载更多（${outfits.length} / ${total}）` }}</button>
    </template>
    <CalendarView v-else-if="seg === 'calendar'" />
    <PlansView v-else-if="seg === 'plans'" />
    <PackingView v-else-if="seg === 'packing'" />
    <ShareView v-else-if="seg === 'share'" @accepted="seg = 'outfits'; refreshBadge(); load()" />
  </view>
</template>

<style scoped>
.outfits-screen { color:var(--ink); background:var(--canvas); padding:24px 16px calc(32px + env(safe-area-inset-bottom)); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif; font-size:14px; line-height:1.5; }
.toolbar { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:16px; }
.count,.hint { color:var(--muted); font-size:12px; line-height:20px; font-variant-numeric:tabular-nums; }
.create-button { width:auto; margin:0; min-width:44px; min-height:48px; line-height:48px; padding:0 16px; border-radius:var(--radius-sm); background:var(--brand); color:var(--surface); font-size:14px; font-weight:500; }
.scene-entry { display:flex; justify-content:flex-start; margin-bottom:16px; }
.outfit-list { display:grid; grid-template-columns:minmax(0,1fr); align-items:start; gap:16px; }
.outfit-card { min-width:0; overflow:hidden; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); }
.outfit-info { position:relative; padding:16px; cursor:pointer; }
.outfit-heading { min-width:0; }
.outfit-name,.outfit-meta,.summary { display:block; }
.outfit-name { margin-right:52px; color:var(--ink); font-size:18px; line-height:28px; font-weight:500; overflow-wrap:anywhere; }
.outfit-meta { margin-top:4px; color:var(--muted); font-size:12px; line-height:20px; }
.outfit-preview { display:flex; gap:8px; margin-top:16px; }
.preview-image { flex:1; min-width:0; max-width:160px; aspect-ratio:4 / 5; position:relative; overflow:hidden; border-radius:var(--radius-sm); background:var(--canvas); }
.summary { margin-top:12px; color:var(--muted); font-size:14px; line-height:24px; overflow-wrap:anywhere; }
.expand-mark { position:absolute; top:16px; right:16px; display:flex; align-items:center; justify-content:center; width:44px; height:44px; border-radius:var(--radius-sm); color:var(--muted); font-size:20px; }
.details { padding:0 16px; }
.detail-item { display:flex; align-items:center; gap:16px; padding:16px 0; border-top:1px solid var(--line); }
.detail-image { flex-shrink:0; width:80px; aspect-ratio:4 / 5; position:relative; overflow:hidden; border-radius:var(--radius-sm); background:var(--canvas); }
.detail-copy { min-width:0; }
.detail-name { color:var(--ink); font-size:14px; line-height:24px; overflow-wrap:anywhere; }
.photo-empty { box-sizing:border-box; position:absolute; inset:0; display:flex; align-items:center; justify-content:center; padding:8px; color:var(--muted); text-align:center; font-size:12px; line-height:20px; }
.outfits-screen :deep(.private-image),.outfits-screen :deep(.private-image-placeholder) { position:absolute; inset:0; width:100%; height:100%; }
.outfits-screen :deep(.private-image-placeholder) { background:var(--canvas); color:var(--muted); font-size:12px; }
.card-actions { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 16px; border-top:1px solid var(--line); }
.text-button,.delete-button { width:auto; margin:0; min-width:44px; min-height:44px; line-height:44px; padding:0 8px; border-radius:var(--radius-sm); background:transparent; color:var(--brand); font-size:14px; }
.delete-button { color:var(--muted); }
.empty-state,.state { margin:24px 0; padding:32px 16px; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); text-align:center; color:var(--muted); font-size:14px; line-height:1.6; }
.state .text-button { margin:12px auto 0; }
.empty-title { display:block; color:var(--ink); font-size:18px; font-weight:500; }
.empty-button { margin:24px auto 0; }
.privacy-note { display:block; margin-top:24px; text-align:center; color:var(--muted); font-size:12px; line-height:20px; }
.load-more { width:100%; margin-top:24px; min-height:48px; line-height:48px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--brand); font-size:14px; }
.editor { margin-bottom:24px; padding:16px; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); }
.editor-toolbar { flex-wrap:nowrap; align-items:center; margin-bottom:24px; }
.editor-title { display:block; color:var(--ink); font-size:18px; line-height:28px; font-weight:500; }
.editor-toolbar .text-button { flex-shrink:0; }
.label { display:block; margin-bottom:8px; color:var(--ink); font-size:14px; line-height:24px; font-weight:500; }
.required { margin-left:4px; color:var(--muted); font-size:12px; font-weight:400; }
.input { box-sizing:border-box; width:100%; height:48px; padding:0 12px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--canvas); color:var(--ink); font-size:16px; }
.selection-header { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:24px; }
.selection-header .label { margin:0; }
.selection-count { color:var(--muted); font-size:12px; font-variant-numeric:tabular-nums; }
.selection-help { display:block; margin:8px 0 16px; }
.selected-list { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:16px; }
.selected-chip { display:flex; align-items:center; gap:12px; max-width:100%; min-height:44px; width:auto; margin:0; padding:8px 12px; line-height:24px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--canvas); color:var(--ink); font-size:14px; text-align:left; overflow-wrap:anywhere; }
.chip-remove { color:var(--muted); font-size:12px; flex-shrink:0; }
.picker-search { display:flex; align-items:center; gap:8px; }
.picker-search-field { display:flex; flex:1; min-width:0; align-items:center; padding-left:12px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); }
.picker-search-field .input { flex:1; min-width:0; border:0; background:transparent; }
.picker-result { display:block; margin:12px 0; }
.picker-scroll { height:420px; }
.picker-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; padding:4px; }
.pick-item { box-sizing:border-box; width:100%; min-width:0; min-height:44px; margin:0; padding:16px; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); text-align:left; line-height:1.5; }
.pick-item.chosen { border-color:var(--line-strong); background:var(--brand-soft); }
.pick-image { width:100%; aspect-ratio:4 / 5; position:relative; overflow:hidden; border-radius:4px; background:var(--canvas); }
.pick-name { display:block; margin-top:12px; color:var(--ink); font-size:14px; line-height:24px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.pick-meta { display:flex; align-items:center; justify-content:space-between; gap:4px; margin-top:4px; }
.pick-category { color:var(--muted); font-size:12px; line-height:20px; }
.selection-state { flex-shrink:0; color:var(--brand); font-size:12px; line-height:20px; font-weight:500; }
.picker-empty { padding:40px 16px; color:var(--muted); text-align:center; font-size:14px; line-height:24px; }
.error-message { display:block; margin:16px 0; color:var(--accent); font-size:14px; line-height:24px; }
.editor-save { display:flex; justify-content:flex-end; margin-top:24px; padding-top:16px; border-top:1px solid var(--line); }
.save-button { width:100%; margin:0; min-height:48px; line-height:48px; border-radius:var(--radius-sm); background:var(--brand); color:var(--surface); font-size:16px; font-weight:500; }
.outfits-screen :deep(button),.outfits-screen :deep(input) { font-family:inherit; }
.outfits-screen :deep(button:focus-visible),.outfits-screen :deep(input:focus-visible) { outline:2px solid var(--brand); outline-offset:2px; }
.outfits-screen :deep(button[disabled]) { opacity:0.55; }
@media (min-width:768px) {
  .outfits-screen { padding-left:24px; padding-right:24px; }
  .outfit-list { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .picker-grid { grid-template-columns:repeat(3,minmax(0,1fr)); gap:16px; }
  .save-button { width:auto; min-width:224px; padding:0 24px; }
}
@media (min-width:1024px) { .picker-grid { grid-template-columns:repeat(4,minmax(0,1fr)); } }
</style>
