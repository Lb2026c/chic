import { go } from "./navigation";

// 「添加衣物」有三种方式：拍一张、一次选多张、不拍照直接勾选。
const methods = [
  { label: "拍照或选一张", path: "pages/wardrobe/edit" },
  { label: "一次选多张照片", path: "pages/wardrobe/batch" },
  { label: "勾选常见单品（不用拍照）", path: "pages/wardrobe/starter" },
];
export function chooseAddMethod() {
  uni.showActionSheet({
    itemList: methods.map((method) => method.label),
    success: (result) => { const picked = methods[result.tapIndex]; if (picked) go(picked.path); },
  });
}
