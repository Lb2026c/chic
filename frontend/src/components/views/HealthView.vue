<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { getHealth, getVersatility, type HealthReport, type Versatility } from "../../services/insights";
import { getShopping, type ShoppingPick } from "../../services/guide";
import { getLaundry, type LaundryDue } from "../../services/laundry";
import { setItemState } from "../../services/wardrobe";
import { swatchFromName } from "../../utils/color";
import { go, toast } from "../../utils/navigation";
import { confirmImportSample } from "../../utils/sampleWardrobe";
import ColorDot from "../ColorDot.vue";
import ItemThumb from "../ItemThumb.vue";

const report = ref<HealthReport | null>(null);
const vers = ref<Versatility | null>(null);
const picks = ref<ShoppingPick[]>([]);
const due = ref<LaundryDue[]>([]);
const washing = ref(false);
const loading = ref(true);
const error = ref("");
const seasonLabels: Array<[keyof HealthReport["seasons"], string]> = [["spring", "春"], ["summer", "夏"], ["autumn", "秋"], ["winter", "冬"]];

const scoreText = computed(() => {
  const score = report.value?.score ?? 0;
  return score >= 85 ? "结构比较均衡" : score >= 65 ? "还不错，有几处可以补" : "有明显缺口，先看下面的建议";
});
const categoryLine = computed(() => (report.value?.byCategory ?? []).map((row) => `${row.label} ${row.count}`).join('  ·  '));
const seasonLine = computed(() => seasonLabels.map(([key, label]) => `${label} ${report.value?.seasons[key] ?? 0}`).join('  ·  '));
const maxColor = computed(() => Math.max(1, ...(report.value?.colors ?? []).map((row) => row.count)));

async function load() {
  loading.value = true; error.value = "";
  try {
    const [health, versatility, shopping, laundry] = await Promise.all([getHealth(), getVersatility().catch(() => null), getShopping().catch(() => null), getLaundry().catch(() => null)]);
    report.value = health; vers.value = versatility; picks.value = shopping?.picks ?? []; due.value = laundry?.items ?? [];
  } catch (e) { error.value = e instanceof Error ? e.message : "读取失败，请重试"; }
  finally { loading.value = false; }
}
onMounted(load);
const importSample = () => confirmImportSample(() => { void load(); });
const edit = (id: number) => go(`pages/wardrobe/edit?id=${id}`);
// 标为待洗：推荐里先不用它；洗好后在衣物页点“洗好了”，穿着次数重新数
async function markWash(ids: number[]) {
  if (washing.value || !ids.length) return;
  washing.value = true;
  try {
    await setItemState(ids, { laundry: true });
    due.value = due.value.filter((entry) => !ids.includes(entry.id));
    toast(`已标为待洗 ${ids.length} 件`);
  } catch (e) { toast(e instanceof Error ? e.message : "操作失败，请重试"); }
  finally { washing.value = false; }
}
</script>

<template>
  <view>
    <view v-if="loading" class="fx-note" role="status">正在检查衣橱…</view>
    <view v-else-if="error" class="fx-empty"><text class="fx-error" role="alert">{{ error }}</text><button class="fx-btn small" @tap="load">重试</button></view>
    <template v-else-if="report">
      <view v-if="due.length" class="laundry">
        <text class="fx-title">该洗了</text>
        <text class="fx-note">按洗完之后穿的次数估的，衣物自己的洗标优先。</text>
        <view class="fx-list">
          <view v-for="entry in due" :key="entry.id" class="fx-row">
            <ItemThumb :item="entry" :width="40" />
            <view class="pick-copy"><text class="pick-name">{{ [entry.colorName, entry.name].filter(Boolean).join(' ') }}</text><text class="fx-note">洗完后穿了 {{ entry.wears }} 次</text></view>
            <button class="fx-text-btn" :disabled="washing" @tap="markWash([entry.id])">标为待洗</button>
          </view>
        </view>
        <button v-if="due.length > 1" class="fx-btn ghost small all-wash" :disabled="washing" @tap="markWash(due.map((entry) => entry.id))">全部标为待洗</button>
      </view>
      <view v-if="picks.length" class="shopping">
        <text class="fx-title">再添这几件，最划算</text>
        <text class="fx-note">都是基础款，按你现在的衣服算：补哪几件，能多搭出最多套。</text>
        <view class="fx-list">
          <view v-for="pick in picks" :key="`${pick.name}-${pick.colorName}`" class="fx-row">
            <view class="pick-swatch" :style="{ backgroundColor: swatchFromName(pick.colorName) || '#ebeae5' }" />
            <view class="pick-copy"><text class="pick-name">{{ pick.colorName }}{{ pick.name }}</text><text class="fx-note">{{ pick.reason }}</text></view>
          </view>
        </view>
      </view>
      <view v-if="report.total < 1" class="fx-empty">
        <text>衣橱还是空的。先放一套示例，马上能看到体检长什么样；有了自己的衣服再换掉就行。</text>
        <button class="fx-btn" @tap="importSample">放入示例衣橱</button>
        <button class="fx-btn ghost" @tap="go('pages/wardrobe/starter')">勾选常见单品</button>
        <button class="fx-text-btn" @tap="go('pages/wardrobe/edit')">拍照添加</button>
      </view>
      <template v-else>
        <view class="score-row">
          <text class="score">{{ report.score }}</text>
          <view class="score-copy"><text class="fx-title">衣橱评分</text><text class="fx-note">共 {{ report.total }} 件 · {{ scoreText }}{{ report.total < 5 ? '（衣服还少，评分仅供参考）' : '' }}</text></view>
        </view>

        <view v-if="report.gaps.length" class="fx-section">
          <text class="fx-title">缺口</text>
          <view class="fx-list"><view v-for="text in report.gaps" :key="text" class="fx-row"><text>{{ text }}</text></view></view>
        </view>
        <view v-if="report.suggestions.length" class="fx-section">
          <text class="fx-title">建议</text>
          <view class="fx-list"><view v-for="text in report.suggestions" :key="text" class="fx-row"><text>{{ text }}</text></view></view>
        </view>

        <view class="fx-section">
          <text class="fx-title">构成</text>
          <text class="line">{{ categoryLine }}</text>
          <text class="line muted">{{ seasonLine }}（填了季节的衣物）</text>
        </view>

        <view v-if="report.colors.length" class="fx-section">
          <text class="fx-title">颜色分布</text>
          <view class="fx-list">
            <view v-for="row in report.colors" :key="row.name" class="fx-row color-row">
              <view class="color-name"><ColorDot :color="swatchFromName(row.name)" /><text>{{ row.name }}</text></view>
              <view class="bar"><view class="bar-fill" :style="{ width: `${Math.round((row.count / maxColor) * 100)}%` }" /></view>
              <text class="count">{{ row.count }}</text>
            </view>
          </view>
        </view>

        <view v-if="report.idle.length" class="fx-section">
          <text class="fx-title">还没用上的衣物</text>
          <text class="fx-note">共 {{ report.idleCount }} 件超过一个月，没进过任何搭配，也没记录穿过</text>
          <scroll-view scroll-x class="rail" :show-scrollbar="false">
            <view class="rail-track"><view v-for="item in report.idle" :key="item.id" class="cap" @tap="edit(item.id)"><ItemThumb :item="item" :width="72" /><text class="cap-name">{{ item.name }}</text></view></view>
          </scroll-view>
        </view>

        <view v-if="vers?.universal.length" class="fx-section">
          <text class="fx-title">万能单品</text>
          <text class="fx-note">在同类里最好搭，优先穿它们</text>
          <scroll-view scroll-x class="rail" :show-scrollbar="false">
            <view class="rail-track"><view v-for="item in vers.universal" :key="item.id" class="cap" @tap="edit(item.id)"><ItemThumb :item="item" :width="72" /><text class="cap-name">{{ item.name }}</text><text class="cap-sub">{{ item.combos }} 套</text></view></view>
          </scroll-view>
        </view>
        <view v-if="vers?.islands.length" class="fx-section">
          <text class="fx-title">孤岛单品</text>
          <text class="fx-note">和现有衣物都搭不出整套：补一件能搭的，或者考虑处理掉</text>
          <scroll-view scroll-x class="rail" :show-scrollbar="false">
            <view class="rail-track"><view v-for="item in vers.islands" :key="item.id" class="cap" @tap="edit(item.id)"><ItemThumb :item="item" :width="72" /><text class="cap-name">{{ item.name }}</text></view></view>
          </scroll-view>
        </view>
        <text v-if="vers?.truncated || (vers && vers.total > vers.considered)" class="fx-note tail">每类只统计最近添加的 40 件。</text>
      </template>
    </template>
  </view>
</template>

<style scoped>
.shopping { margin-bottom:8px; }
.laundry { margin-bottom:24px; }
.all-wash { margin-top:12px; }
.pick-swatch { flex:none; width:28px; height:28px; border-radius:50%; box-shadow:inset 0 0 0 1px rgba(21,23,26,.12); }
.pick-copy { min-width:0; flex:1; }
.pick-name { display:block; font-size:15px; line-height:22px; font-weight:500; }
.score-row { display:flex; align-items:center; gap:20px; padding:4px 0 8px; }
.score { font-family:var(--display-font); font-size:64px; line-height:72px; font-weight:500; letter-spacing:-.02em; }
.score-copy { min-width:0; }
.line { display:block; margin-top:8px; font-size:15px; line-height:24px; }
.line.muted { color:var(--muted); font-size:13px; }
.color-row { gap:16px; }
.color-name { flex:none; display:flex; align-items:center; width:84px; }
.bar { flex:1; height:4px; border-radius:2px; background:var(--raised); overflow:hidden; }
.bar-fill { height:100%; border-radius:2px; background:var(--ink); transition:width 600ms var(--ease-out); }
.count { flex:none; width:24px; text-align:right; color:var(--muted); font-size:13px; }
.rail { margin-top:12px; white-space:nowrap; }
.rail-track { display:flex; gap:12px; }
.cap { flex:none; width:72px; }
.cap-name { display:block; margin-top:6px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:13px; line-height:20px; }
.cap-sub { display:block; font-size:12px; line-height:16px; color:var(--muted); }
.tail { margin-top:24px; }
</style>
