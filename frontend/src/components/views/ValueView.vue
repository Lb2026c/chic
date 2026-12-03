<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { getValue, type ValueReport } from "../../services/value";
import { buildResaleText } from "../../utils/resale";
import { go, toast } from "../../utils/navigation";
import EmptyState from "../EmptyState.vue";
import ItemThumb from "../ItemThumb.vue";
import Skeleton from "../Skeleton.vue";

const report = ref<ValueReport | null>(null);
const loading = ref(true);
const error = ref("");

async function load() {
  loading.value = true; error.value = "";
  try { report.value = await getValue(); }
  catch (e) { error.value = e instanceof Error ? e.message : "读取失败，请重试"; }
  finally { loading.value = false; }
}
onMounted(load);

const money = (value: number) => `¥${Number.isInteger(value) ? value : value.toFixed(1)}`;
const empty = computed(() => !!report.value && report.value.priced === 0 && report.value.idle.length === 0);
function idleNote(entry: ValueReport["idle"][number]) {
  const how = entry.neverWorn ? `买了没穿过，已经 ${entry.idleDays} 天` : `${entry.idleDays} 天没穿了`;
  return entry.price ? `${how} · 原价 ${money(entry.price)}` : how;
}
function copyResale() {
  const list = report.value?.idle ?? [];
  if (!list.length) return;
  const text = buildResaleText(list.map((entry) => ({ name: entry.name, colorName: entry.colorName, brand: entry.brand, material: entry.material, price: entry.price, wears: entry.wears, neverWorn: entry.neverWorn })));
  uni.setClipboardData({ data: text, showToast: false, success: () => toast(`已复制 ${list.length} 件的转让文案，成色、尺码、价格请自己补上`), fail: () => toast("复制失败，请重试") });
}
</script>

<template>
  <view>
    <Skeleton v-if="loading" kind="lines" :count="6" />
    <view v-else-if="error && !report" class="fx-empty"><text>{{ error }}</text><button class="fx-btn small" @tap="load">重试</button></view>
    <template v-else-if="report">
      <EmptyState v-if="empty" art="box" title="还没有可以算的价格" hint="回到“衣物”里点开一件，填上购入价格，就能看到每次穿着的成本。" />
      <template v-else>
        <view v-if="report.priced" class="sum">
          <view class="sum-main"><text class="sum-n">{{ report.averageCostPerWear === null ? '—' : money(report.averageCostPerWear) }}</text><text class="sum-l">平均每次穿着</text></view>
          <text class="fx-note">已记录价格的 {{ report.priced }} 件，一共 {{ money(report.totalSpent) }}，穿了 {{ report.totalWears }} 次。<template v-if="report.unpriced">还有 {{ report.unpriced }} 件没填价格，没有算进去。</template></text>
        </view>

        <view v-if="report.best.length" class="fx-section">
          <text class="fx-title">最划算</text>
          <text class="fx-note">穿过 3 次以上，每次穿着成本最低的。</text>
          <view class="fx-list"><view v-for="entry in report.best" :key="entry.id" class="fx-row row" @tap="go(`pages/wardrobe/edit?id=${entry.id}`)">
            <ItemThumb :item="entry" :width="40" /><view class="copy"><text class="name">{{ [entry.colorName, entry.name].filter(Boolean).join(' ') }}</text><text class="fx-note">穿了 {{ entry.wears }} 次 · 买入 {{ money(entry.price) }}</text></view><text class="cpw">{{ money(entry.costPerWear) }}/次</text>
          </view></view>
        </view>

        <view v-if="report.worst.length" class="fx-section">
          <text class="fx-title">还没回本</text>
          <text class="fx-note">单价 50 元以上、每次穿着成本最高的。多穿几次，成本就降下来了。</text>
          <view class="fx-list"><view v-for="entry in report.worst" :key="entry.id" class="fx-row row" @tap="go(`pages/wardrobe/edit?id=${entry.id}`)">
            <ItemThumb :item="entry" :width="40" /><view class="copy"><text class="name">{{ [entry.colorName, entry.name].filter(Boolean).join(' ') }}</text><text class="fx-note">穿了 {{ entry.wears }} 次 · 买入 {{ money(entry.price) }}</text></view><text class="cpw hot">{{ money(entry.costPerWear) }}/次</text>
          </view></view>
        </view>
      </template>

      <view v-if="report.idle.length" class="fx-section">
        <text class="fx-title">可以整理出去的</text>
        <text class="fx-note">超过 180 天没穿，或者买了超过 90 天还没穿过的。已收起的不算。</text>
        <view class="fx-list"><view v-for="entry in report.idle" :key="entry.id" class="fx-row row" @tap="go(`pages/wardrobe/edit?id=${entry.id}`)">
          <ItemThumb :item="entry" :width="40" /><view class="copy"><text class="name">{{ [entry.colorName, entry.name].filter(Boolean).join(' ') }}</text><text class="fx-note">{{ idleNote(entry) }}</text></view>
        </view></view>
        <button class="fx-btn block copy-btn" @tap="copyResale">复制二手转让文案（{{ report.idle.length }} 件）</button>
        <text class="fx-note">文案里的成色、尺码、转让价留成待填，由你来写。</text>
      </view>
    </template>
  </view>
</template>

<style scoped>
.sum { padding: 4px 0 8px; }
.sum-main { display: flex; align-items: baseline; gap: 10px; }
.sum-n { font-family: var(--display-font); font-size: 40px; line-height: 48px; font-weight: 500; letter-spacing: -.02em; }
.sum-l { font-size: 14px; color: var(--secondary); }
.row { gap: 12px; }
.copy { min-width: 0; flex: 1; }
.name { display: block; font-size: 15px; line-height: 22px; font-weight: 500; overflow-wrap: anywhere; }
.cpw { flex: none; font-size: 14px; font-weight: 600; }
.cpw.hot { color: var(--accent); }
.copy-btn { margin-top: 16px; }
</style>
