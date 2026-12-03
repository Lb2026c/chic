<script setup lang="ts">
import { onShow } from "@dcloudio/uni-app";
import { computed, ref } from "vue";
import { createStarter, getStarter, type StarterItem } from "../../services/guide";
import { useSessionStore } from "../../stores/session";
import { swatchFromName } from "../../utils/color";
import { switchTab, toast } from "../../utils/navigation";
import { confirmImportSample } from "../../utils/sampleWardrobe";
import ColorDot from "../../components/ColorDot.vue";

const session = useSessionStore();
const items = ref<StarterItem[]>([]);
// 选中的单品：key -> 颜色
const picked = ref<Record<string, string>>({});
const loading = ref(false);
const saving = ref(false);
const error = ref("");
const groups = [{ key: "top", label: "上装" }, { key: "bottom", label: "下装" }, { key: "dress", label: "连衣裙" }, { key: "outerwear", label: "外套" }, { key: "shoes", label: "鞋" }, { key: "bag", label: "包" }];
const grouped = computed(() => groups.map((group) => ({ ...group, items: items.value.filter((item) => item.category === group.key) })).filter((group) => group.items.length));
const count = computed(() => Object.keys(picked.value).length);

onShow(async () => {
  await session.restore();
  if (session.user && !items.value.length) await load();
});
async function load() {
  if (loading.value) return;
  loading.value = true; error.value = "";
  try { items.value = (await getStarter()).items; }
  catch (e) { error.value = e instanceof Error ? e.message : "读取失败，请重试"; }
  finally { loading.value = false; }
}
function toggle(item: StarterItem) {
  const next = { ...picked.value };
  if (next[item.key]) delete next[item.key];
  else next[item.key] = item.colors[0] ?? "";
  picked.value = next;
}
function importSampleNow() { confirmImportSample(() => switchTab("pages/wardrobe/index")); }
function setColor(item: StarterItem, color: string) { picked.value = { ...picked.value, [item.key]: color }; }
async function submit() {
  if (!count.value || saving.value) return;
  saving.value = true;
  try {
    const result = await createStarter(Object.entries(picked.value).map(([key, colorName]) => ({ key, colorName })));
    toast(`已添加 ${result.created.length} 件${result.skipped ? `，${result.skipped} 件已经有了` : ""}`);
    switchTab("pages/wardrobe/index");
  } catch (e) { toast(e instanceof Error ? e.message : "添加失败，请重试"); }
  finally { saving.value = false; }
}
</script>

<template>
  <view class="screen starter-screen">
    <view class="editorial-heading flat">
      <text class="editorial-title" role="heading" aria-level="1">勾选常见单品</text>
      <text class="editorial-deck">点一下就算有，不用拍照。颜色可以改，之后随时补照片。</text>
    </view>

    <view v-if="session.user" class="sample-row">
      <text class="sample-text">想先看看效果？一键放入 19 件基础款示例，随时可以清除。</text>
      <button class="fx-btn ghost small" @tap="importSampleNow">导入示例衣橱</button>
    </view>

    <view v-if="!session.user" class="fx-empty">
      <text>登录后，才能添加到衣橱。</text>
      <button class="fx-btn" @tap="switchTab('pages/account/index')">前往账号页</button>
    </view>
    <template v-else>
      <view v-if="loading" class="fx-note" role="status">正在读取…</view>
      <view v-else-if="error" class="fx-empty"><text>{{ error }}</text><button class="fx-btn small" @tap="load">重试</button></view>
      <view v-for="group in grouped" :key="group.key" class="group">
        <text class="fx-title">{{ group.label }}</text>
        <view class="fx-list">
          <view v-for="item in group.items" :key="item.key" class="entry">
            <view class="entry-main" @tap="toggle(item)">
              <view class="box" :class="{ on: !!picked[item.key] }" />
              <text class="name">{{ item.name }}</text>
              <text v-if="picked[item.key]" class="chosen">{{ picked[item.key] }}</text>
            </view>
            <view v-if="picked[item.key] && item.colors.length > 1" class="fx-chips colors">
              <button v-for="color in item.colors" :key="color" class="fx-chip" :class="{ on: picked[item.key] === color }" @tap="setColor(item, color)"><ColorDot v-if="picked[item.key] !== color" :color="swatchFromName(color)" />{{ color }}</button>
            </view>
          </view>
        </view>
      </view>
      <view class="bar">
        <text class="bar-count">已选 {{ count }} 件</text>
        <button class="fx-btn" :disabled="!count || saving" @tap="submit">{{ saving ? '正在添加…' : '添加到衣橱' }}</button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.sample-row { display:flex; align-items:center; justify-content:space-between; gap:12px; margin:8px 0 4px; padding:12px 0; border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
.sample-text { flex:1; min-width:0; color:var(--secondary); font-size:14px; line-height:22px; }
.starter-screen { padding-top:16px; padding-bottom:calc(120px + env(safe-area-inset-bottom)); }
.group { margin-top:28px; }
.entry { padding:4px 0; border-bottom:1px solid var(--line); }
.entry-main { display:flex; align-items:center; gap:12px; min-height:48px; }
.box { flex:none; width:20px; height:20px; border:1.5px solid var(--line-strong); border-radius:5px; transition:background-color 200ms var(--ease-out), border-color 200ms var(--ease-out); }
.box.on { background:var(--ink); border-color:var(--ink); }
.name { flex:1; font-size:16px; line-height:24px; }
.chosen { flex:none; font-size:13px; color:var(--muted); }
.colors { margin:0 0 12px 32px; }
.bar { position:fixed; left:0; right:0; bottom:0; display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 16px calc(12px + env(safe-area-inset-bottom)); border-top:1px solid var(--line); background:var(--surface); }
.bar-count { font-size:15px; }
</style>
