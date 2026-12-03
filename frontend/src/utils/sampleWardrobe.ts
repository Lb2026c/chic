import { clearSample, getPrefs, importSample, type Gender } from "../services/guide";
import { toast } from "./navigation";

// 示例衣橱：给还没有衣物的人先体验用。导入的衣物没有照片，都带“示例”标签，随时可以一键清除。
export const SAMPLE_TAG = "示例";

export function confirmImportSample(onDone: () => void) {
  uni.showModal({
    title: "导入示例衣橱",
    content: "放入 19 件常见基础款（没有照片，都带“示例”标签），先体验体检、搭配和换季。随时可以一键清除，已有的衣物不受影响。",
    confirmText: "导入",
    success: (choice) => { if (choice.confirm) void runImport(onDone); },
  });
}

async function runImport(onDone: () => void) {
  try {
    let gender: Gender = "any";
    try { gender = (await getPrefs()).gender; } catch { /* 没设置过偏好就都放 */ }
    const result = await importSample(gender);
    toast(result.created.length ? `已导入 ${result.created.length} 件示例衣物` : "示例衣物已经在衣橱里了");
    onDone();
  } catch (e) { toast(e instanceof Error ? e.message : "导入失败，请重试"); }
}

export function confirmClearSample(onDone: () => void) {
  uni.showModal({
    title: "清除示例衣物",
    content: "只清除带“示例”标签、没有照片的衣物。已用在搭配里的会先归档，不影响你保存的搭配。",
    confirmText: "清除",
    confirmColor: "#8c3e29",
    success: (choice) => { if (choice.confirm) void runClear(onDone); },
  });
}

async function runClear(onDone: () => void) {
  try {
    const result = await clearSample();
    toast(result.removed + result.archived ? `已清除 ${result.removed} 件${result.archived ? `，${result.archived} 件已归档` : ""}` : "没有可清除的示例衣物");
    onDone();
  } catch (e) { toast(e instanceof Error ? e.message : "清除失败，请重试"); }
}
