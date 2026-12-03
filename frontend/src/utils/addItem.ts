import { go, switchTab } from "./navigation";
import { confirmImportSample } from "./sampleWardrobe";

// 「添加衣物」有四种方式：拍一张、一次选多张、不拍照直接勾选，或者先导入一套示例衣橱体验。
const methods: Array<{ label: string; path?: string; sample?: boolean }> = [
  { label: "拍照或选一张", path: "pages/wardrobe/edit" },
  { label: "一次选多张照片", path: "pages/wardrobe/batch" },
  { label: "勾选常见单品（不用拍照）", path: "pages/wardrobe/starter" },
  { label: "导入示例衣橱（先体验）", sample: true },
];
export function chooseAddMethod(onSampleDone: () => void = () => switchTab("pages/wardrobe/index")) {
  uni.showActionSheet({
    itemList: methods.map((method) => method.label),
    success: (result) => {
      const picked = methods[result.tapIndex];
      if (!picked) return;
      if (picked.sample) confirmImportSample(onSampleDone);
      else if (picked.path) go(picked.path);
    },
  });
}
