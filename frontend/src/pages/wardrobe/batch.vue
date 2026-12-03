<script setup lang="ts">
import { onShow } from "@dcloudio/uni-app";
import { computed, ref } from "vue";
import { uploadImage } from "../../services/assets";
import { createItem } from "../../services/wardrobe";
import { useSessionStore } from "../../stores/session";
import { swatchFromName } from "../../utils/color";
import { askImageSource, explainPickError, pickImages } from "../../utils/pickImage";
import { switchTab, toast } from "../../utils/navigation";
import ColorDot from "../../components/ColorDot.vue";

interface Row {
  id: number; path: string; type: string; state: "queued" | "uploading" | "done" | "error";
  url: string; error: string; saveError: string; category: string; name: string; colorName: string; guessed: string;
}
const MAX = 9;
const session = useSessionStore();
const rows = ref<Row[]>([]);
const saving = ref(false);
const choosing = ref(false);
const pickError = ref("");
let seq = 0;
let running = 0;

const categories = [{ key: "top", label: "上装" }, { key: "bottom", label: "下装" }, { key: "dress", label: "连衣裙" }, { key: "outerwear", label: "外套" }, { key: "shoes", label: "鞋" }, { key: "bag", label: "包" }, { key: "accessory", label: "配饰" }];
const colors = ["黑色", "白色", "灰色", "米色", "卡其", "棕色", "藏青", "蓝色", "浅蓝", "红色", "酒红", "粉色", "橙色", "黄色", "绿色", "墨绿", "紫色"];
const ready = computed(() => rows.value.filter((row) => row.state === "done"));
const waiting = computed(() => rows.value.filter((row) => row.state === "queued" || row.state === "uploading").length);
const missing = computed(() => ready.value.filter((row) => !row.category).length);
const canSave = computed(() => ready.value.length > 0 && missing.value === 0 && waiting.value === 0 && !saving.value);
const stateText = (row: Row) => (row.state === "queued" ? "排队中" : row.state === "uploading" ? "上传中" : "失败");
// 猜到的颜色不在常用列表里时，放在最前面，方便确认
const choices = (row: Row) => (row.guessed && !colors.includes(row.guessed) ? [row.guessed, ...colors] : colors);

onShow(() => { void session.restore(); });

async function choose() {
  if (saving.value || choosing.value) return;
  const room = MAX - rows.value.length;
  if (room <= 0) { toast(`一次最多 ${MAX} 张`); return; }
  const source = await askImageSource();
  if (!source) return;
  choosing.value = true;
  try {
    const files = await pickImages(source, source === "camera" ? 1 : room);
    for (const file of files.slice(0, room)) {
      rows.value.push({ id: ++seq, path: file.path, type: file.type, state: "queued", url: "", error: "", saveError: "", category: "", name: "", colorName: "", guessed: "" });
    }
    void pump();
  } catch (e) {
    const message = await explainPickError(e, source);
    if (message) { pickError.value = message; toast("没能打开，原因见页面"); }
  } finally { choosing.value = false; }
}
// 同时最多上传 2 张，其余排队：后端一次也只处理 2 张
async function pump() {
  while (running < 2) {
    const next = rows.value.find((row) => row.state === "queued");
    if (!next) return;
    next.state = "uploading";
    running++;
    void upload(next).finally(() => { running--; void pump(); });
  }
}
async function upload(row: Row) {
  try {
    const asset = await uploadImage(row.path, row.type);
    row.url = asset.url;
    row.guessed = asset.colorName ?? "";
    if (!row.colorName && asset.colorName) row.colorName = asset.colorName;
    row.state = "done";
  } catch (e) {
    row.error = e instanceof Error ? e.message : "上传失败，请重试";
    row.state = "error";
  }
}
function retry(row: Row) { row.state = "queued"; row.error = ""; void pump(); }
// 正在保存时不让移除：保存是逐张提交的，中途移除的照片可能已经提交了
function remove(row: Row) { if (saving.value) return; rows.value = rows.value.filter((entry) => entry.id !== row.id); }
function pickColor(row: Row, name: string) { row.colorName = row.colorName === name ? "" : name; }

async function save() {
  if (!canSave.value) return;
  saving.value = true;
  let added = 0;
  try {
    for (const row of [...ready.value]) {
      row.saveError = "";
      try {
        await createItem({
          category: row.category, imageUrl: row.url,
          ...(row.name.trim() ? { subCategory: row.name.trim() } : {}), ...(row.colorName ? { colorName: row.colorName } : {}),
        });
        added++;
        rows.value = rows.value.filter((entry) => entry.id !== row.id);
      } catch (e) {
        // 照片已经上传好了，只是这一件没存成：留在列表里并写明原因，可以直接再点保存重试（不要改成“上传失败”，那样只能删掉重拍）
        row.saveError = e instanceof Error ? e.message : "保存失败，请重试";
      }
    }
  } finally { saving.value = false; }
  if (!rows.value.length) { toast(`已添加 ${added} 件`); switchTab("pages/wardrobe/index"); }
  else toast(added ? `已添加 ${added} 件，还有 ${rows.value.length} 张没存成，原因见各张下方` : "没能保存，原因见各张下方");
}
</script>

<template>
  <view class="screen batch-screen">
    <view class="editorial-heading flat">
      <text class="editorial-title" role="heading" aria-level="1">批量添加</text>
      <text class="editorial-deck">一次选多张照片，每张只要点一下类别。颜色先帮你猜好，猜错了改一下。只拍衣物，避开人脸和证件。</text>
    </view>

    <view v-if="!session.user" class="fx-empty">
      <text>登录后，才能添加到衣橱。</text>
      <button class="fx-btn" @tap="switchTab('pages/account/index')">前往账号页</button>
    </view>
    <template v-else>
      <text v-if="pickError" class="fx-error" role="alert">{{ pickError }}</text>
      <view v-if="!rows.length" class="fx-empty">
        <text>一次最多 {{ MAX }} 张。拍照一次一张，相册可以多选。</text>
        <button class="fx-btn" :disabled="choosing" @tap="choose">拍照或选照片</button>
      </view>
      <view v-for="row in rows" :key="row.id" class="row">
        <view class="photo">
          <image class="photo-img" :src="row.path" mode="aspectFill" />
          <view v-if="row.state !== 'done'" class="photo-state" :class="row.state"><text>{{ stateText(row) }}</text></view>
        </view>
        <view class="fields">
          <template v-if="row.state === 'error'">
            <text class="fx-error">{{ row.error }}</text>
            <view class="actions"><button v-if="!row.url" class="fx-text-btn" @tap="retry(row)">重试</button><button class="fx-text-btn" @tap="remove(row)">移除</button></view>
          </template>
          <template v-else>
            <view class="fx-chips tight"><button v-for="option in categories" :key="option.key" class="fx-chip small-chip" :class="{ on: row.category === option.key }" @tap="row.category = option.key">{{ option.label }}</button></view>
            <view class="fx-chips tight">
              <button v-for="name in choices(row)" :key="name" class="fx-chip small-chip" :class="{ on: row.colorName === name }" @tap="pickColor(row, name)"><ColorDot v-if="row.colorName !== name" :color="swatchFromName(name)" />{{ name }}</button>
            </view>
            <text v-if="row.saveError" class="fx-error" role="alert">{{ row.saveError }}</text>
            <text v-if="row.guessed" class="fx-note">按照片猜的颜色是“{{ row.guessed }}”，不对就改一下。</text>
            <input v-model="row.name" class="fx-input" placeholder="名称（选填），例如：牛仔外套" maxlength="48" />
            <view class="actions"><button class="fx-text-btn" :disabled="saving" @tap="remove(row)">移除这张</button></view>
          </template>
        </view>
      </view>
      <button v-if="rows.length && rows.length < MAX" class="fx-btn ghost block more" :disabled="choosing" @tap="choose">再来几张</button>
      <view v-if="rows.length" class="bar">
        <text class="bar-count">{{ waiting ? `上传中，还剩 ${waiting} 张` : missing ? `还有 ${missing} 张没选类别` : `${ready.length} 件可以保存` }}</text>
        <button class="fx-btn" :disabled="!canSave" @tap="save">{{ saving ? '正在保存…' : '保存到衣橱' }}</button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.batch-screen { padding-top:16px; padding-bottom:calc(120px + env(safe-area-inset-bottom)); }
.row { display:flex; gap:12px; padding:16px 0; border-bottom:1px solid var(--line); }
.photo { position:relative; flex:none; width:96px; height:120px; overflow:hidden; border-radius:8px; background:var(--raised); }
.photo-img { width:100%; height:100%; }
.photo-state { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; background:rgba(21,23,26,.55); color:#fff; font-size:13px; }
.photo-state.error { background:rgba(181,71,43,.8); }
.fields { min-width:0; flex:1; }
.tight { margin-top:0; margin-bottom:8px; gap:6px; }
.small-chip { min-height:32px; padding:0 10px; font-size:13px; }
.actions { display:flex; gap:8px; margin-top:4px; }
.more { margin-top:20px; }
.bar { position:fixed; left:0; right:0; bottom:0; display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 16px calc(12px + env(safe-area-inset-bottom)); border-top:1px solid var(--line); background:var(--surface); }
.bar-count { min-width:0; font-size:14px; line-height:20px; }
</style>
