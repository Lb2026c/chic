<script setup lang="ts">
import { onLoad, onShow } from "@dcloudio/uni-app";
import { computed, ref, watch } from "vue";
import PrivateImage from "../../components/PrivateImage.vue";
import type { ClothingInput } from "../../services/wardrobe";
import { createItem, getItem, updateItem } from "../../services/wardrobe";
import { uploadImage } from "../../services/assets";
import { ApiError } from "../../services/http";
import { useSessionStore } from "../../stores/session";
import { switchTab, toast } from "../../utils/navigation";
import UiIcon from "../../components/UiIcon.vue";

const session = useSessionStore();
const categories = [{ key: "top", label: "上装" }, { key: "bottom", label: "下装" }, { key: "dress", label: "连衣裙" }, { key: "outerwear", label: "外套" }, { key: "shoes", label: "鞋" }, { key: "bag", label: "包" }, { key: "accessory", label: "配饰" }];
const seasons = [{ key: "spring", label: "春" }, { key: "summer", label: "夏" }, { key: "autumn", label: "秋" }, { key: "winter", label: "冬" }];
const id = ref<number | null>(null);
const category = ref("top"); const subCategory = ref(""); const colorName = ref(""); const material = ref(""); const brand = ref(""); const styleText = ref(""); const selectedSeasons = ref<string[]>([]); const imageUrl = ref(""); const originalImageUrl = ref(""); const busy = ref(false);
const imageChanged = ref(false); const pendingImagePath = ref(""); const pendingImageType = ref(""); const uploadError = ref("");
const error = ref(""); const unauthorized = ref(false); const loaded = ref(false); const saved = ref(false);
const quickStyles = ["简约", "通勤", "休闲", "运动", "复古", "优雅"];
const styleTags = computed(() => [...new Set(styleText.value.split(/[，,、]/).map((tag) => tag.trim()).filter(Boolean))]);
function toggleStyle(value: string) {
  if (busy.value || saved.value) return;
  if (styleTags.value.includes(value)) styleText.value = styleTags.value.filter((tag) => tag !== value).join("、");
  else if (styleTags.value.length < 12) styleText.value = [...styleTags.value, value].join("、");
  else toast("风格标签最多 12 个");
}
let generation = 0;
function clear() {
  generation++; category.value = "top"; subCategory.value = ""; colorName.value = ""; material.value = ""; brand.value = "";
  styleText.value = ""; selectedSeasons.value = []; imageUrl.value = ""; originalImageUrl.value = ""; imageChanged.value = false;
  pendingImagePath.value = ""; pendingImageType.value = ""; uploadError.value = ""; busy.value = false; loaded.value = false;
  error.value = ""; unauthorized.value = false; saved.value = false;
}
watch(() => session.user?.id, () => { clear(); if (session.user && id.value === null) loaded.value = true; }, { flush: "sync" });
onLoad((query) => {
  if (query?.id !== undefined) {
    const value = Number(query.id);
    if (!Number.isSafeInteger(value) || value < 1) { error.value = "无效的衣物编号"; return; }
    id.value = value;
  }
});
onShow(() => { if (!loaded.value && !busy.value && session.user) void load(); });
function fail(e: unknown) {
  if (e instanceof ApiError && e.status === 401) { clear(); unauthorized.value = true; error.value = "登录已过期，请前往账号页重新登录。"; }
  else error.value = e instanceof Error ? e.message : "操作失败，请重试";
}
async function load() {
  if (busy.value || !session.user) return;
  if (!id.value) { if (!error.value) loaded.value = true; return; }
  const request = generation; busy.value = true; error.value = "";
  try {
    const item = await getItem(id.value);
    if (request !== generation) return;
    category.value = item.category; subCategory.value = item.subCategory || ""; colorName.value = item.colorName || "";
    material.value = item.material || ""; brand.value = item.brand || ""; styleText.value = (item.styleTags || []).join("、"); selectedSeasons.value = [...(item.seasons || [])];
    imageUrl.value = item.imageUrl || item.thumbUrl || ""; originalImageUrl.value = imageUrl.value; loaded.value = true;
  } catch (e) { if (request === generation) fail(e); }
  finally { if (request === generation) busy.value = false; }
}
function toggleSeason(value: string) { if (!busy.value) selectedSeasons.value = selectedSeasons.value.includes(value) ? selectedSeasons.value.filter((v) => v !== value) : [...selectedSeasons.value, value]; }
function imageFailureMessage(e: unknown) {
  const message = e instanceof Error ? e.message : String((e as { errMsg?: string } | undefined)?.errMsg || "上传失败，请重试");
  if (/permission|authorize|auth deny|denied|权限|授权/i.test(message)) return "没有访问照片或相机的权限，请在系统设置中允许后重试，或改用相册选图。";
  return message;
}
async function uploadPending(request = generation) {
  if (!pendingImagePath.value || busy.value || request !== generation) return;
  busy.value = true; uploadError.value = "";
  try {
    const asset = await uploadImage(pendingImagePath.value, pendingImageType.value);
    if (request !== generation) return;
    imageUrl.value = asset.url; imageChanged.value = true;
    pendingImagePath.value = ""; pendingImageType.value = ""; uploadError.value = "";
    toast("照片已上传");
  } catch (e) {
    if (request === generation) { uploadError.value = imageFailureMessage(e); toast(uploadError.value); }
  } finally { if (request === generation) busy.value = false; }
}
function chooseImage() {
  if (busy.value || saved.value || !loaded.value || !session.user || unauthorized.value) return;
  busy.value = true;
  const request = generation;
  uni.chooseImage({
    count: 1, sizeType: ["compressed"], sourceType: ["album", "camera"],
    success: ({ tempFilePaths, tempFiles }) => {
      if (request !== generation) return;
      const path = tempFilePaths[0];
      const file = Array.isArray(tempFiles) ? tempFiles[0] : undefined;
      if (!path) { busy.value = false; uploadError.value = "没有取得所选照片，请重新选择。"; return; }
      pendingImagePath.value = path;
      pendingImageType.value = (file as { type?: string } | undefined)?.type || "image/jpeg";
      uploadError.value = ""; imageUrl.value = path; imageChanged.value = true;
      busy.value = false;
      void uploadPending(request);
    },
    fail: (e) => {
      if (request !== generation) return;
      busy.value = false;
      const message = e instanceof Error ? e.message : String((e as { errMsg?: string } | undefined)?.errMsg || "");
      if (/cancel|取消/i.test(message)) return;
      uploadError.value = imageFailureMessage(e);
      toast(uploadError.value);
    },
  });
}
function discardPendingImage() {
  if (busy.value || saved.value || !pendingImagePath.value) return;
  pendingImagePath.value = ""; pendingImageType.value = ""; uploadError.value = "";
  imageUrl.value = originalImageUrl.value; imageChanged.value = false;
}
async function submit() {
  if (busy.value || saved.value || !loaded.value || !session.user || unauthorized.value) return;
  if (pendingImagePath.value) { toast("请先重试上传照片，或明确放弃这张照片后再保存"); return; }
  const tags = [...new Set(styleText.value.split(/[，,、]/).map((s) => s.trim()).filter(Boolean))];
  if (tags.length > 12 || tags.some((tag) => tag.length > 32)) { toast("风格标签最多 12 个，每个不超过 32 字"); return; }
  const payload: ClothingInput = {
    category: category.value, subCategory: subCategory.value.trim(), colorName: colorName.value.trim(), material: material.value.trim(), brand: brand.value.trim(),
    seasons: [...selectedSeasons.value], styleTags: tags,
    ...(imageUrl.value && (!id.value || imageChanged.value) ? { imageUrl: imageUrl.value } : {}),
  };
  const request = generation; busy.value = true; error.value = "";
  try {
    if (id.value) await updateItem(id.value, payload); else await createItem(payload);
    if (request !== generation) return;
    saved.value = true; toast(id.value ? "衣物已更新" : "衣物已添加");
    uni.navigateBack({ fail: () => { if (request === generation) switchTab("pages/wardrobe/index"); } });
  } catch (e) { if (request === generation) { fail(e); toast(error.value); } }
  finally { if (request === generation) busy.value = false; }
}
</script>

<template>
  <view class="screen form-screen">
    <view class="editorial-heading"><text class="editorial-title" role="heading" aria-level="1">{{ id ? '编辑衣物' : '添加衣物' }}</text></view>
    <view v-if="!session.user || unauthorized" class="state"><text>{{ unauthorized ? error : '登录或开启游客体验后再保存单品。' }}</text><button class="text-button" @tap="switchTab('pages/account/index')">前往账号页</button></view>
    <template v-else>
    <view v-if="error" class="state"><text>{{ error }}</text><button v-if="!loaded" class="text-button" :disabled="busy" @tap="load">重试读取</button></view>
    <view v-if="!loaded && busy" class="state">正在读取单品…</view>
    <template v-if="loaded">
      <view class="form-section">
        <view class="section-heading">
          <text class="section-title">衣物照片</text>
          <text class="optional">选填</text>
        </view>
        <button class="photo-box editorial-interactive" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" :disabled="busy || saved" @tap="chooseImage">
          <image v-if="pendingImagePath" class="local-image" :src="pendingImagePath" mode="aspectFit" />
          <PrivateImage v-else-if="imageUrl" :src="imageUrl" :alt="subCategory || '衣物照片'" />
          <template v-else>
            <view class="photo-icon"><UiIcon name="camera" /></view>
            <text class="photo-label">添加照片</text>
            <text class="photo-note">拍照或从相册选择</text>
          </template>
        </button>
        <button v-if="imageUrl" class="text-button photo-replace" :disabled="busy || saved" @tap="chooseImage">更换照片</button>
        <view v-if="pendingImagePath" class="upload-actions">
          <text class="upload-status">{{ uploadError || '照片待上传' }}</text>
          <view class="upload-buttons">
            <button class="text-button" :disabled="busy || saved" @tap="uploadPending()">重试上传</button>
            <button class="text-button" :disabled="busy || saved" @tap="discardPendingImage">放弃这张照片</button>
          </view>
        </view>
        <text class="field-help">支持 JPEG、PNG、WebP，最大 5 MB。</text>
      </view>

      <view class="form-section">
        <view class="section-heading">
          <text class="section-title">基本信息</text>
        </view>
        <view class="form-group">
          <text class="label">衣物类别 <text class="required">必选</text></text>
          <view class="chips">
            <button v-for="option in categories" :key="option.key" class="chip"
              :class="{ chosen: category === option.key }" :disabled="busy || saved" @tap="category = option.key">
              {{ option.label }}
            </button>
          </view>
        </view>
        <view class="form-group">
          <text class="label">单品名称</text>
          <input v-model="subCategory" class="input" :disabled="busy || saved" placeholder="例如：牛津纺衬衫" maxlength="48" />
        </view>
        <view class="form-group inline-fields">
          <view>
            <text class="label">主要颜色</text>
            <input v-model="colorName" class="input" :disabled="busy || saved" placeholder="例如：米白" maxlength="32" />
          </view>
          <view>
            <text class="label">面料</text>
            <input v-model="material" class="input" :disabled="busy || saved" placeholder="例如：棉、羊毛" maxlength="64" />
          </view>
        </view>
        <view class="form-group">
          <text class="label">品牌</text>
          <input v-model="brand" class="input" :disabled="busy || saved" placeholder="例如：无印良品" maxlength="64" />
        </view>
      </view>

      <view class="form-section">
        <view class="section-heading">
          <text class="section-title">季节与风格</text>
          <text class="optional">选填</text>
        </view>
        <view class="form-group">
          <text class="label">适合季节 <text class="optional">可多选</text></text>
          <view class="chips">
            <button v-for="option in seasons" :key="option.key" class="chip season-chip"
              :class="{ chosen: selectedSeasons.includes(option.key) }" :disabled="busy || saved" @tap="toggleSeason(option.key)">
              {{ option.label }}
            </button>
          </view>
        </view>
        <view class="form-group">
          <text class="label">风格标签</text>
          <view class="chips style-chips">
            <button v-for="style in quickStyles" :key="style" class="chip"
              :class="{ chosen: styleTags.includes(style) }" :disabled="busy || saved" @tap="toggleStyle(style)">
              {{ style }}
            </button>
          </view>
          <input v-model="styleText" class="input" :disabled="busy || saved" placeholder="也可输入自己的标签，如通勤、简约" maxlength="160" />
          <text class="field-help">用逗号或顿号分隔，最多 12 个标签，每个不超过 32 字。</text>
        </view>
      </view>
      <view class="save-area">
        <button class="save-button" :disabled="busy || saved" @tap="submit">
          {{ busy ? '请稍候…' : saved ? '已保存' : id ? '保存修改' : '保存衣物' }}
        </button>
      </view>
    </template>
    </template>
  </view>
</template>

<style scoped>
.form-screen { --muted:#68716b; color:var(--ink); background:var(--canvas); padding:24px 16px calc(32px + env(safe-area-inset-bottom)); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif; font-size:14px; line-height:1.5; }
.form-section { margin-top:16px; padding:16px; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); }
.section-heading { display:flex; align-items:center; gap:8px; margin-bottom:16px; }
.section-title { color:var(--ink); font-size:18px; line-height:28px; font-weight:500; }
.optional { color:var(--muted); font-size:12px; font-weight:400; margin-left:4px; }
.photo-box { box-sizing:border-box; position:relative; width:100%; min-height:44px; aspect-ratio:4 / 3; margin:0; padding:0; overflow:hidden; display:flex; flex-direction:column; align-items:center; justify-content:center; border:1px dashed var(--line-strong); border-radius:var(--radius-sm); background:var(--raised); line-height:1.5; }
.photo-box :deep(.private-image),.photo-box :deep(.private-image-placeholder),.local-image { position:absolute; inset:0; width:100%; height:100%; }
.form-screen :deep(.private-image-placeholder) { background:var(--canvas); color:var(--muted); font-size:12px; }
.photo-icon { display:flex; justify-content:center; align-items:center; width:44px; height:44px; margin-bottom:8px; background:var(--surface); border:1px solid var(--line); border-radius:var(--radius-sm); --icon-size:24px; }
.photo-label { color:var(--brand); font-size:16px; font-weight:500; }
.photo-note { margin-top:8px; color:var(--muted); font-size:14px; }
.state { margin:24px 0; padding:32px 16px; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); color:var(--muted); text-align:center; font-size:14px; line-height:1.6; }
.text-button { width:auto; min-width:44px; min-height:44px; line-height:44px; margin:12px auto 0; padding:0 8px; border-radius:var(--radius-sm); background:transparent; color:var(--brand); font-size:14px; }
.photo-replace { margin:8px 0 0; }
.upload-actions { margin-top:8px; }
.upload-status { display:block; color:#8c3e29; font-size:13px; line-height:20px; overflow-wrap:anywhere; }
.upload-buttons { display:flex; flex-wrap:wrap; gap:12px; }
.upload-buttons .text-button { margin:4px 0 0; }
.form-group { margin-top:24px; }
.section-heading + .form-group { margin-top:0; }
.label { display:block; margin-bottom:8px; color:var(--ink); font-size:14px; line-height:24px; font-weight:500; }
.required { margin-left:4px; color:var(--muted); font-size:12px; font-weight:400; }
.chips { display:flex; flex-wrap:wrap; gap:8px; }
.chip { width:auto; margin:0; min-width:44px; min-height:44px; line-height:44px; padding:0 16px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--surface); color:var(--muted); font-size:14px; }
.chip.chosen { border-color:#bfcfc5; background:#e8efeb; color:var(--brand); font-weight:500; }
.season-chip { min-width:56px; }
.style-chips { margin-bottom:16px; }
.input { box-sizing:border-box; width:100%; height:48px; padding:0 12px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--canvas); color:var(--ink); font-size:16px; }
.inline-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
.inline-fields > view { min-width:0; }
.field-help { display:block; margin-top:8px; color:var(--muted); font-size:12px; line-height:20px; }
.save-area { margin-top:24px; padding:16px; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); }
.save-button { width:100%; margin:0; min-height:48px; line-height:48px; border-radius:var(--radius-sm); background:var(--brand); color:var(--surface); font-size:16px; font-weight:500; }
.form-screen :deep(button),.form-screen :deep(input) { font-family:inherit; }
.form-screen :deep(button:focus-visible),.form-screen :deep(input:focus-visible) { outline:2px solid var(--brand); outline-offset:2px; }
.form-screen :deep(button[disabled]) { opacity:0.55; }
@media (min-width:768px) { .form-screen { padding-left:24px; padding-right:24px; } .photo-box { width:60%; max-width:480px; } }
@media (max-width:360px) { .inline-fields { grid-template-columns:1fr; gap:16px; } }
</style>
