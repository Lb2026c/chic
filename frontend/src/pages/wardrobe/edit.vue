<script setup lang="ts">
import { onLoad, onShow } from "@dcloudio/uni-app";
import { computed, ref, watch } from "vue";
import PrivateImage from "../../components/PrivateImage.vue";
import type { ClothingInput } from "../../services/wardrobe";
import { createItem, findDuplicates, getItem, listItemOutfits, setItemState, updateItem, type ItemOutfit } from "../../services/wardrobe";
import { getItemWear, type ItemWearStats } from "../../services/calendar";
import { uploadImage } from "../../services/assets";
import { getItemCombos, type ItemCombos } from "../../services/insights";
import { careTip } from "../../utils/care";
import ItemThumb from "../../components/ItemThumb.vue";
import { ApiError } from "../../services/http";
import { useSessionStore } from "../../stores/session";
import { askImageSource, explainPickError, pickImages } from "../../utils/pickImage";
import { go, switchTab, toast } from "../../utils/navigation";
import UiIcon from "../../components/UiIcon.vue";
import TryOn from "../../components/TryOn.vue";
import CutoutCheck from "../../components/CutoutCheck.vue";
import { track } from "../../utils/track";
import { canTryOn, lookFromItems, type LookItem } from "../../utils/outfitLook";
import { addedLine, hasFigureSlot, nextHint, previewItem } from "../../utils/addedPreview";
import ChoiceSheet from "../../components/ChoiceSheet.vue";
import Mannequin from "../../components/Mannequin.vue";
import { useBody } from "../../composables/useBody";
import ChoiceField from "../../components/ChoiceField.vue";

const session = useSessionStore();
const categories = [{ key: "top", label: "上装" }, { key: "bottom", label: "下装" }, { key: "dress", label: "连衣裙" }, { key: "outerwear", label: "外套" }, { key: "shoes", label: "鞋" }, { key: "bag", label: "包" }, { key: "accessory", label: "配饰" }];
const seasons = [{ key: "spring", label: "春" }, { key: "summer", label: "夏" }, { key: "autumn", label: "秋" }, { key: "winter", label: "冬" }];
const id = ref<number | null>(null);
const category = ref("top"); const subCategory = ref(""); const colorName = ref(""); const material = ref(""); const brand = ref("");
const price = ref("");
const shareHidden = ref(false); const styleText = ref(""); const selectedSeasons = ref<string[]>([]); const imageUrl = ref(""); const originalImageUrl = ref(""); const busy = ref(false);
const imageChanged = ref(false); const pendingImagePath = ref(""); const pendingImageType = ref(""); const uploadError = ref("");
const error = ref(""); const unauthorized = ref(false); const loaded = ref(false); const saved = ref(false);
const choosing = ref(false);
const wear = ref<ItemWearStats | null>(null);
const itemLaundry = ref(false);
const itemStored = ref(false);
const stateBusy = ref(false);
const usedIn = ref<ItemOutfit[]>([]);
const combos = ref<ItemCombos | null>(null);
const care = computed(() => careTip(material.value, subCategory.value));
const quickStyles = ["简约", "通勤", "休闲", "运动", "复古", "优雅"];
const styleOptions = quickStyles.map((name) => ({ key: name, label: name }));
const styleTags = computed(() => [...new Set(styleText.value.split(/[，,、]/).map((tag) => tag.trim()).filter(Boolean))]);
function toggleStyle(value: string) {
  if (busy.value || saved.value) return;
  if (styleTags.value.includes(value)) styleText.value = styleTags.value.filter((tag) => tag !== value).join("、");
  else if (styleTags.value.length < 12) styleText.value = [...styleTags.value, value].join("、");
  else toast("风格标签最多 12 个");
}
let generation = 0;
// ---------- 录完一件：马上看穿上是什么样，再问要不要继续 ----------
const { body: myBody } = useBody();
const addedOpen = ref(false);
const addedCount = ref(0);
const addedId = ref<number | null>(null);
const addedName = ref("");
const addedItem = ref<LookItem | null>(null);
const addedLook = computed(() => (addedItem.value ? lookFromItems([addedItem.value]) : {}));
const addedFigure = computed(() => !!addedItem.value && hasFigureSlot(addedItem.value.category) && Object.keys(addedLook.value).length > 0);
function showAdded(created: { id?: number }, input: { category: string; subCategory: string; colorName: string; imageUrl: string }) {
  addedCount.value++;
  track("item_added", { count: addedCount.value });
  addedId.value = typeof created.id === "number" ? created.id : null;
  addedName.value = [input.colorName, input.subCategory || categories.find((entry) => entry.key === input.category)?.label || ""].filter(Boolean).join("");
  addedItem.value = previewItem(input);
  addedOpen.value = true;
}
function finishAdding() { addedOpen.value = false; uni.navigateBack({ fail: () => switchTab("pages/wardrobe/index") }); }
function addAnother() {
  const keep = category.value; // 连着录的多半是同一类
  addedOpen.value = false;
  clear();
  category.value = keep; loaded.value = true;
  uni.pageScrollTo({ scrollTop: 0, duration: 200 });
}
function lookAtOutfits() { if (addedId.value !== null) { addedOpen.value = false; go(`pages/guide/index?item=${addedId.value}`); } }
function clear() {
  generation++; category.value = "top"; subCategory.value = ""; colorName.value = ""; material.value = ""; brand.value = ""; price.value = ""; shareHidden.value = false;
  styleText.value = ""; selectedSeasons.value = []; imageUrl.value = ""; originalImageUrl.value = ""; imageChanged.value = false;
  pendingImagePath.value = ""; pendingImageType.value = ""; uploadError.value = ""; busy.value = false; loaded.value = false;
  error.value = ""; unauthorized.value = false; saved.value = false; usedIn.value = []; combos.value = null; wear.value = null; itemLaundry.value = false; itemStored.value = false;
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
    material.value = item.material || ""; brand.value = item.brand || ""; price.value = item.purchasePrice != null ? String(item.purchasePrice) : ""; shareHidden.value = Boolean(item.shareHidden); styleText.value = (item.styleTags || []).join("、"); selectedSeasons.value = [...(item.seasons || [])];
    imageUrl.value = item.imageUrl || item.thumbUrl || ""; originalImageUrl.value = imageUrl.value; loaded.value = true;
    itemLaundry.value = Boolean(item.laundry); itemStored.value = Boolean(item.stored);
    void loadUsage(request);
    void loadCombos(request);
    void loadWear(request);
  } catch (e) { if (request === generation) fail(e); }
  finally { if (request === generation) busy.value = false; }
}
// 这件衣物出现在哪些搭配里；只是辅助信息，失败时不影响编辑
async function loadUsage(request: number) {
  if (!id.value) return;
  try {
    const result = await listItemOutfits(id.value);
    if (request === generation) usedIn.value = result.outfits;
  } catch { if (request === generation) usedIn.value = []; }
}
// 穿过几次、最近一次是哪天；同样只是辅助信息
async function loadWear(request: number) {
  if (!id.value) return;
  try {
    const result = await getItemWear(id.value);
    if (request === generation) wear.value = result;
  } catch { if (request === generation) wear.value = null; }
}
const wearText = computed(() => {
  const value = wear.value;
  if (!value) return "";
  if (!value.count) return "还没穿过";
  const when = value.daysAgo === 0 ? "今天" : value.daysAgo === 1 ? "昨天" : `${value.daysAgo} 天前`;
  return `穿过 ${value.count} 次，最近一次是${when}`;
});
// 待洗 / 收纳中：暂时不参与推荐，但仍在衣橱里。点一下立即生效，不需要点“保存”
async function toggleState(kind: "laundry" | "stored") {
  if (!id.value || stateBusy.value || busy.value) return;
  const next = kind === "laundry" ? !itemLaundry.value : !itemStored.value;
  stateBusy.value = true;
  try {
    await setItemState([id.value], { [kind]: next });
    if (kind === "laundry") itemLaundry.value = next; else itemStored.value = next;
    toast(next ? (kind === "laundry" ? "已标为待洗，推荐时会先不用" : "已收起，推荐时会先不用") : (kind === "laundry" ? "洗好了，可以重新推荐" : "已取出"));
  } catch (e) { toast(e instanceof Error ? e.message : "操作失败，请重试"); }
  finally { stateBusy.value = false; }
}
// 这件衣物能搭出几套；同样只是辅助信息
async function loadCombos(request: number) {
  if (!id.value) return;
  try {
    const result = await getItemCombos(id.value);
    if (request === generation) combos.value = result;
  } catch { if (request === generation) combos.value = null; }
}
const canCheckCutout = computed(() => !pendingImagePath.value && /^\/api\/v1\/assets\/[0-9a-f-]{36}$/.test(imageUrl.value));
const tryOnItems = computed(() => (canTryOn(category.value) ? [{ category: category.value, subCategory: subCategory.value, colorName: colorName.value, imageUrl: imageUrl.value }] : []));
function setCategory(value: string | string[]) { if (typeof value === "string" && value) category.value = value; }
function setSeasons(value: string | string[]) { if (Array.isArray(value)) selectedSeasons.value = value; }
function setStyles(value: string | string[]) { if (Array.isArray(value)) styleText.value = value.join("、"); }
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
    // 颜色还没填时，先按照片猜一个，用户可以改
    const guessed = !colorName.value.trim() && asset.colorName ? asset.colorName : "";
    if (guessed) colorName.value = guessed;
    toast(guessed ? `照片已上传，颜色先填了“${guessed}”，不对可以改` : "照片已上传");
  } catch (e) {
    if (request === generation) { uploadError.value = imageFailureMessage(e); toast(uploadError.value); }
  } finally { if (request === generation) busy.value = false; }
}
async function chooseImage() {
  if (busy.value || choosing.value || saved.value || !loaded.value || !session.user || unauthorized.value) return;
  const source = await askImageSource();
  if (!source) return;
  const request = generation;
  choosing.value = true;
  try {
    const [file] = await pickImages(source, 1);
    if (request !== generation) return;
    if (!file) { uploadError.value = "没有取得所选照片，请重新选择。"; return; }
    pendingImagePath.value = file.path; pendingImageType.value = file.type;
    uploadError.value = ""; imageUrl.value = file.path; imageChanged.value = true;
    choosing.value = false;
    void uploadPending(request);
  } catch (e) {
    if (request !== generation) return;
    const message = await explainPickError(e, source);
    if (message) { uploadError.value = message; toast("没能打开，原因在照片下方"); }
  } finally { choosing.value = false; }
}
function discardPendingImage() {
  if (busy.value || saved.value || !pendingImagePath.value) return;
  pendingImagePath.value = ""; pendingImageType.value = ""; uploadError.value = "";
  imageUrl.value = originalImageUrl.value; imageChanged.value = false;
}
function ask(title: string, content: string, confirmText: string, cancelText: string): Promise<boolean> {
  return new Promise((resolve) => uni.showModal({ title, content, confirmText, cancelText, success: (result) => resolve(result.confirm), fail: () => resolve(false) }));
}
// 新增衣物前先查重：只提示不拦截；查询失败时不影响保存。返回 false 表示用户不保存了。
async function confirmNotDuplicate(payload: ClothingInput): Promise<boolean> {
  let found: Awaited<ReturnType<typeof findDuplicates>>;
  try {
    found = await findDuplicates({
      category: payload.category, subCategory: payload.subCategory || undefined, colorName: payload.colorName || undefined,
      brand: payload.brand || undefined, imageUrl: payload.imageUrl?.startsWith("/api/") ? payload.imageUrl : undefined,
    });
  } catch { return true; }
  if (!found.length) return true;
  const label = (value: string) => categories.find((option) => option.key === value)?.label || value;
  const lines = found.slice(0, 3).map(({ item, reasons }) => `· ${[item.subCategory || label(item.category), item.colorName].filter(Boolean).join(" ")}（${reasons.join("、")}）`);
  const more = found.length > 3 ? `\n另有 ${found.length - 3} 件相似` : "";
  const keep = await ask("可能重复", `衣橱里已有相似的衣物：\n${lines.join("\n")}${more}\n仍要保存吗？`, "仍然保存", "去看看");
  if (!keep) go(`pages/wardrobe/edit?id=${found[0].item.id}`);
  return keep;
}
async function submit() {
  if (busy.value || saved.value || !loaded.value || !session.user || unauthorized.value) return;
  if (pendingImagePath.value) { toast("请先重试上传照片，或明确放弃这张照片后再保存"); return; }
  const tags = [...new Set(styleText.value.split(/[，,、]/).map((s) => s.trim()).filter(Boolean))];
  if (tags.length > 12 || tags.some((tag) => tag.length > 32)) { toast("风格标签最多 12 个，每个不超过 32 字"); return; }
  const priceText = price.value.trim();
  const priceValue = priceText === "" ? undefined : Number(priceText);
  if (priceValue !== undefined && (!Number.isFinite(priceValue) || priceValue < 0 || priceValue > 1_000_000)) { toast("价格请填写 0 到 1000000 之间的数字"); return; }
  const payload: ClothingInput = {
    ...(priceValue !== undefined ? { purchasePrice: priceValue } : {}),
    shareHidden: shareHidden.value,
    category: category.value, subCategory: subCategory.value.trim(), colorName: colorName.value.trim(), material: material.value.trim(), brand: brand.value.trim(),
    seasons: [...selectedSeasons.value], styleTags: tags,
    ...(imageUrl.value && (!id.value || imageChanged.value) ? { imageUrl: imageUrl.value } : {}),
  };
  const request = generation; busy.value = true; error.value = "";
  try {
    if (!id.value) {
      const proceed = await confirmNotDuplicate(payload);
      if (request !== generation || !proceed) return;
    }
    const editing = !!id.value;
    const created = id.value ? await updateItem(id.value, payload) : await createItem(payload);
    if (request !== generation) return;
    saved.value = true;
    if (!editing) { showAdded(created, { category: category.value, subCategory: subCategory.value.trim(), colorName: colorName.value.trim(), imageUrl: imageUrl.value }); return; }
    toast("衣物已更新");
    uni.navigateBack({ fail: () => { if (request === generation) switchTab("pages/wardrobe/index"); } });
  } catch (e) { if (request === generation) { fail(e); toast(error.value); } }
  finally { if (request === generation) busy.value = false; }
}
</script>

<template>
  <view class="screen form-screen">
    <view class="editorial-heading"><text class="editorial-title" role="heading" aria-level="1">{{ id ? '编辑衣物' : '添加衣物' }}</text></view>
    <view v-if="!session.user || unauthorized" class="state"><text>{{ unauthorized ? error : '登录后再保存单品。' }}</text><button class="text-button" @tap="switchTab('pages/account/index')">前往账号页</button></view>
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
        <text v-if="!imageUrl && !pendingImagePath" class="field-help">小提示：平铺在白墙、床单或浅色桌面上，光线均匀，衣服能单独“抠”出来，人台上就会用你这张照片。</text>
        <button v-if="imageUrl" class="text-button photo-replace" :disabled="busy || saved" @tap="chooseImage">更换照片</button>
        <CutoutCheck v-if="canCheckCutout" :src="imageUrl" />
        <view v-if="uploadError && !pendingImagePath" class="pick-error" role="alert">
          <text class="upload-status">{{ uploadError }}</text>
          <view class="upload-buttons"><button class="text-button" :disabled="busy" @tap="uploadError = ''">知道了</button></view>
        </view>
        <view v-if="pendingImagePath" class="upload-actions">
          <text class="upload-status">{{ uploadError || '照片待上传' }}</text>
          <view class="upload-buttons">
            <button class="text-button" :disabled="busy || saved" @tap="uploadPending()">重试上传</button>
            <button class="text-button" :disabled="busy || saved" @tap="discardPendingImage">放弃这张照片</button>
          </view>
        </view>
        <text class="field-help">支持 JPEG、PNG、WebP，最大 5 MB。只拍衣物，避开人脸、证件和家里的隐私信息。</text>
      </view>

      <view v-if="tryOnItems.length && (subCategory.trim() || colorName.trim())" class="form-section">
        <view class="section-heading">
          <text class="section-title">在人台上试穿</text>
          <text class="optional">跟着下面填的款式和颜色变化</text>
        </view>
        <TryOn :items="tryOnItems" :width="120" />
      </view>

      <view class="form-section">
        <view class="section-heading">
          <text class="section-title">基本信息</text>
        </view>
        <view class="form-group">
          <ChoiceField label="衣物类别" :options="categories" :model-value="category" :disabled="busy || saved" @update:model-value="setCategory" />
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
        <view class="form-group">
          <text class="label">购入价格（元）<text class="optional">选填</text></text>
          <input v-model="price" class="input" type="digit" :disabled="busy || saved" placeholder="例如：199，填了才能算每次穿着成本" maxlength="9" />
        </view>
        <view class="form-group">
          <text class="label">共享</text>
          <button class="chip" :class="{ chosen: shareHidden }" :aria-pressed="shareHidden" :disabled="busy || saved" @tap="shareHidden = !shareHidden">{{ shareHidden ? '已设为不共享' : '对共享的人显示' }}</button>
          <text class="field-help">设为“不共享”后，你邀请的人看不到这件衣物，也看不到它的照片。</text>
        </view>
      </view>

      <view class="form-section">
        <view class="section-heading">
          <text class="section-title">季节与风格</text>
          <text class="optional">选填</text>
        </view>
        <view class="form-group">
          <ChoiceField label="适合季节" :options="seasons" :model-value="selectedSeasons" multi empty="未选择" :disabled="busy || saved" @update:model-value="setSeasons" />
        </view>
        <view class="form-group">
          <ChoiceField label="风格标签" :options="styleOptions" :model-value="styleTags" multi :max="12" empty="未选择" :disabled="busy || saved" @update:model-value="setStyles" />
          <input v-model="styleText" class="input" :disabled="busy || saved" placeholder="也可输入自己的标签，如通勤、简约" maxlength="160" />
          <text class="field-help">用逗号或顿号分隔，最多 12 个标签，每个不超过 32 字。</text>
        </view>
      </view>
      <view v-if="id" class="form-section">
        <view class="section-heading">
          <text class="section-title">穿着</text>
          <text class="optional">{{ wearText }}</text>
        </view>
        <view class="state-row">
          <button class="fx-chip" :class="{ on: itemLaundry }" :aria-pressed="itemLaundry" :disabled="stateBusy" @tap="toggleState('laundry')">{{ itemLaundry ? '洗好了' : '标为待洗' }}</button>
          <button class="fx-chip" :class="{ on: itemStored }" :aria-pressed="itemStored" :disabled="stateBusy" @tap="toggleState('stored')">{{ itemStored ? '取出来' : '收起来' }}</button>
        </view>
        <text v-if="itemLaundry || itemStored" class="field-help">{{ itemLaundry ? '待洗' : '收纳中' }}的衣物暂时不会出现在推荐里。</text>
      </view>
      <view v-if="id && usedIn.length" class="form-section">
        <view class="section-heading">
          <text class="section-title">出现在搭配里</text>
          <text class="optional">{{ usedIn.length }} 套</text>
        </view>
        <view v-for="entry in usedIn" :key="entry.id" class="used-row"><text class="used-name">{{ entry.name || `搭配 ${entry.id}` }}</text></view>
        <text class="field-help">归档这件衣物前，需要先把它从这些搭配里移出。</text>
      </view>
      <view v-if="id && combos?.supported" class="form-section">
        <view class="section-heading">
          <text class="section-title">能怎么搭</text>
          <text class="optional">{{ combos.total ? `${combos.total} 套` : '暂时搭不出' }}</text>
        </view>
        <text v-if="combos.tag === 'universal'" class="tip-line">万能单品：在同类里最好搭，可以多穿。</text>
        <text v-else-if="combos.tag === 'island'" class="tip-line">孤岛单品：和现有衣物都搭不出整套，考虑补一件能搭的。</text>
        <view v-for="(sample, index) in combos.samples" :key="index" class="combo-row">
          <ItemThumb v-for="piece in sample.items" :key="piece.id" :item="piece" :width="44" />
          <text v-if="sample.saved" class="combo-saved">已保存过</text>
        </view>
        <text v-if="!combos.total" class="field-help">给更多衣物填上颜色，这里才会有结果。</text>
        <text v-else-if="combos.unsaved" class="field-help">还有 {{ combos.unsaved }} 套没保存过的搭法，可以去“搭配”里试试。</text>
        <button class="text-button guide-link" @tap="go(`pages/guide/index?item=${id}`)">在人台上试穿，看怎么搭</button>
      </view>
      <view v-if="id && care" class="form-section">
        <view class="section-heading">
          <text class="section-title">保养提示</text>
          <text class="optional">{{ care.name }}</text>
        </view>
        <view class="care-row"><text class="care-key">清洗</text><text class="care-val">{{ care.wash }}</text></view>
        <view class="care-row"><text class="care-key">晾干</text><text class="care-val">{{ care.dry }}</text></view>
        <view class="care-row"><text class="care-key">收纳</text><text class="care-val">{{ care.store }}</text></view>
        <text class="field-help">以衣物自带的洗涤标签为准。</text>
      </view>
      <view class="save-area">
        <button class="save-button" :disabled="busy || saved" @tap="submit">
          {{ busy ? '请稍候…' : saved ? '已保存' : id ? '保存修改' : '保存衣物' }}
        </button>
      </view>
    </template>
    </template>

    <ChoiceSheet :open="addedOpen" title="已添加" footer @close="finishAdding">
      <text class="added-line">{{ addedLine(addedCount, addedName) }}</text>
      <view v-if="addedFigure" class="added-figure"><Mannequin :look="addedLook" :body="myBody" :width="132" /></view>
      <text v-if="addedFigure" class="added-note">穿在人台上的样子（有照片的会用你的照片），按“我的体型”显示。</text>
      <text v-else class="added-note">这类单品人台上没有位置，已经放进衣橱了。</text>
      <button v-if="addedId !== null && addedFigure" class="added-link" @tap="lookAtOutfits">看看怎么搭这件</button>
      <text class="added-hint">{{ nextHint(addedCount) }}</text>
      <template #footer>
        <button class="added-btn ghost" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="finishAdding">完成</button>
        <button class="added-btn solid" hover-class="motion-pressed" :hover-start-time="0" :hover-stay-time="90" @tap="addAnother">再录一件</button>
      </template>
    </ChoiceSheet>
  </view>
</template>

<style scoped>
.added-line { display:block; color:var(--ink); font-size:15px; line-height:22px; font-weight:500; }
.added-figure { margin-top:8px; padding:8px 0; border-top:1px solid var(--line); border-bottom:1px solid var(--line); background:var(--surface); }
.added-note { display:block; margin-top:8px; color:var(--muted); font-size:12px; line-height:18px; text-align:center; }
.added-link { width:auto; min-height:44px; margin:4px auto 0; padding:0 12px; border:0; background:transparent; color:var(--ink); font-size:14px; line-height:44px; text-decoration:underline; }
.added-hint { display:block; margin-top:8px; color:var(--secondary); font-size:13px; line-height:20px; text-align:center; }
.added-btn { flex:1; width:auto; min-height:48px; margin:0; border-radius:var(--radius-sm); font-size:15px; line-height:48px; }
.added-btn.ghost { border:1px solid var(--line); background:transparent; color:var(--ink); }
.added-btn.solid { flex:2; border:0; background:var(--brand); color:var(--surface); font-weight:500; }
.form-screen { color:var(--ink); background:var(--canvas); padding:24px 16px calc(32px + env(safe-area-inset-bottom)); font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif; font-size:14px; line-height:1.5; }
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
.chip.chosen { border-color:var(--line-strong); background:var(--brand-soft); color:var(--brand); font-weight:500; }
.season-chip { min-width:56px; }
.style-chips { margin-bottom:16px; }
.input { box-sizing:border-box; width:100%; height:48px; padding:0 12px; border:1px solid var(--line); border-radius:var(--radius-sm); background:var(--canvas); color:var(--ink); font-size:16px; }
.inline-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; }
.inline-fields > view { min-width:0; }
.field-help { display:block; margin-top:8px; color:var(--muted); font-size:12px; line-height:20px; }
.used-row { min-height:44px; display:flex; align-items:center; }
.used-row + .used-row { border-top:1px solid var(--line); }
.used-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--ink); font-size:14px; }
.save-area { margin-top:24px; padding:16px; border:1px solid var(--line); border-radius:var(--radius); background:var(--surface); }
.save-button { width:100%; margin:0; min-height:48px; line-height:48px; border-radius:var(--radius-sm); background:var(--brand); color:var(--surface); font-size:16px; font-weight:500; }
.form-screen :deep(button),.form-screen :deep(input) { font-family:inherit; }
.form-screen :deep(button:focus-visible),.form-screen :deep(input:focus-visible) { outline:2px solid var(--brand); outline-offset:2px; }
.form-screen :deep(button[disabled]) { opacity:0.55; }
@media (min-width:768px) { .form-screen { padding-left:24px; padding-right:24px; } .photo-box { width:60%; max-width:480px; } }
@media (max-width:360px) { .inline-fields { grid-template-columns:1fr; gap:16px; } }
.tip-line { display:block; margin-bottom:12px; color:var(--secondary); font-size:14px; line-height:22px; }
.combo-row { display:flex; align-items:center; gap:8px; padding:8px 0; }
.combo-row + .combo-row { border-top:1px solid var(--line); }
.combo-saved { margin-left:auto; color:var(--muted); font-size:12px; }
.care-row { display:flex; gap:16px; padding:8px 0; }
.care-row + .care-row { border-top:1px solid var(--line); }
.care-key { flex:none; width:36px; color:var(--muted); font-size:14px; }
.care-val { min-width:0; flex:1; color:var(--ink); font-size:14px; line-height:22px; }
.guide-link { margin-top:8px; padding-left:0; }
.state-row { display:flex; gap:8px; margin-top:12px; }
.pick-error { margin-top:12px; padding:12px; border:1px solid #d9b9ae; border-radius:var(--radius-sm); background:#fbf3f0; }
</style>
