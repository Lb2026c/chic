<script setup lang="ts">
import { onMounted, ref } from "vue";
import { checkPurchase, type PrecheckResult } from "../../services/insights";
import { swatchFromName } from "../../utils/color";
import { go } from "../../utils/navigation";
import { takePrecheckSeed } from "../../utils/precheck";
import ItemThumb from "../ItemThumb.vue";
import ChoiceField from "../ChoiceField.vue";

const categories = [{ key: "top", label: "上装" }, { key: "bottom", label: "下装" }, { key: "dress", label: "连衣裙" }, { key: "outerwear", label: "外套" }, { key: "shoes", label: "鞋" }, { key: "bag", label: "包" }, { key: "accessory", label: "配饰" }];
const colors = ["黑色", "白色", "灰色", "米色", "卡其", "棕色", "藏青", "蓝色", "红色", "粉色", "绿色", "黄色", "紫色"];
const category = ref("top");
const name = ref("");
const color = ref("");
const busy = ref(false);
const error = ref("");
const result = ref<PrecheckResult | null>(null);

const verdictText = { buy: "可以考虑", think: "再想想", skip: "建议先不买" } as const;

async function run() {
  if (busy.value) return;
  busy.value = true; error.value = "";
  try { result.value = await checkPurchase({ category: category.value, ...(name.value.trim() ? { subCategory: name.value.trim() } : {}), ...(color.value ? { colorName: color.value } : {}) }); }
  catch (e) { error.value = e instanceof Error ? e.message : "查询失败，请重试"; }
  finally { busy.value = false; }
}
// 从“今天穿什么”点“买前参考”过来的：带着想买的那一件，打开就查
onMounted(() => {
  const seed = takePrecheckSeed();
  if (!seed) return;
  category.value = seed.category;
  if (seed.color) color.value = seed.color;
  if (seed.name) name.value = seed.name;
  void run();
});
const colorChoices = colors.map((name) => ({ key: name, label: name, swatch: swatchFromName(name) || undefined }));
function setCategory(value: string | string[]) { if (typeof value === "string" && value) { category.value = value; result.value = null; } }
function setColor(value: string | string[]) { color.value = typeof value === "string" ? value : ""; result.value = null; }
function pickColor(value: string) { color.value = color.value === value ? "" : value; result.value = null; }
</script>

<template>
  <view>
    <text class="fx-note lead">逛街时先查一下：衣橱里有没有类似的，买了能多搭出几套。</text>
    <ChoiceField label="类别" :options="categories" :model-value="category" @update:model-value="setCategory" />
    <ChoiceField label="颜色" :options="colorChoices" :model-value="color" empty="不限" clearable @update:model-value="setColor" />
    <text class="fx-label">名称（选填）</text>
    <input v-model="name" class="fx-input" placeholder="例如：衬衫、牛仔裤" maxlength="48" confirm-type="search" @confirm="run" />
    <button class="fx-btn block run" :disabled="busy" @tap="run">{{ busy ? '正在查询…' : '看看值不值得买' }}</button>
    <text v-if="error" class="fx-error" role="alert">{{ error }}</text>

    <view v-if="result" class="result">
      <text class="verdict" :class="result.verdict">{{ verdictText[result.verdict] }}</text>
      <view class="fx-list"><view v-for="reason in result.reasons" :key="reason" class="fx-row"><text>{{ reason }}</text></view></view>
      <view v-if="result.similar.length" class="fx-section">
        <text class="fx-title">你已经有的类似衣物</text>
        <view class="fx-list">
          <view v-for="item in result.similar" :key="item.id" class="fx-row" @tap="go(`pages/wardrobe/edit?id=${item.id}`)">
            <ItemThumb :item="item" :width="44" />
            <view class="sim"><text class="sim-name">{{ item.name }}</text><text class="fx-note">{{ [item.colorName, item.outfitCount ? `在 ${item.outfitCount} 套搭配里` : '还没搭配过', item.wearCount ? `穿过 ${item.wearCount} 次` : ''].filter(Boolean).join(' · ') }}</text></view>
          </view>
        </view>
      </view>
      <text class="fx-note tail">判断只依据衣橱里已记录的衣物和颜色搭配规则，仅供参考。</text>
    </view>
  </view>
</template>

<style scoped>
.lead { margin-top:0; }
.run { margin-top:24px; }
.result { margin-top:32px; }
.verdict { display:block; margin-bottom:8px; font-family:var(--display-font); font-size:32px; line-height:44px; font-weight:500; }
.verdict.buy { color:var(--ink); }
.verdict.think { color:var(--secondary); }
.verdict.skip { color:var(--accent); }
.sim { min-width:0; flex:1; }
.sim-name { display:block; font-size:15px; line-height:22px; font-weight:500; }
.tail { margin-top:24px; }
</style>
