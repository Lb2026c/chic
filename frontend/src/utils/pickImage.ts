// 拍照 / 选相册：统一入口，处理微信小程序里最常见的几种失败，并把真实原因告诉用户。
export type ImageSource = "camera" | "album";
export interface PickedImage { path: string; type: string }

export class PickCancelled extends Error {
  constructor() { super("已取消"); }
}

const typeOf = (path: string) => (/\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : "image/jpeg");
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String((e as { errMsg?: string } | undefined)?.errMsg || e || ""));
const isCancel = (e: unknown) => /cancel|取消/i.test(messageOf(e));

function viaChooseImage(source: ImageSource, count: number): Promise<PickedImage[]> {
  return new Promise((resolve, reject) => {
    uni.chooseImage({
      count, sizeType: ["compressed"], sourceType: [source],
      success: ({ tempFilePaths, tempFiles }) => {
        const files = Array.isArray(tempFiles) ? tempFiles : [];
        const paths = Array.isArray(tempFilePaths) ? tempFilePaths : [tempFilePaths];
        resolve(paths.map((path, index) => ({ path, type: (files[index] as { type?: string } | undefined)?.type || typeOf(path) })));
      },
      fail: reject,
    });
  });
}

// 微信小程序优先用 chooseMedia（官方推荐的新接口），不行再退回 chooseImage
function viaChooseMedia(source: ImageSource, count: number): Promise<PickedImage[]> | null {
  // #ifdef MP-WEIXIN
  const choose = (uni as unknown as { chooseMedia?: (options: Record<string, unknown>) => void }).chooseMedia;
  if (typeof choose === "function") {
    return new Promise((resolve, reject) => {
      choose.call(uni, {
        count, mediaType: ["image"], sourceType: [source], sizeType: ["compressed"], camera: "back",
        success: (result: { tempFiles?: Array<{ tempFilePath: string }> }) => {
          const files = result.tempFiles ?? [];
          resolve(files.map((file) => ({ path: file.tempFilePath, type: typeOf(file.tempFilePath) })));
        },
        fail: reject,
      });
    });
  }
  // #endif
  void source; void count;
  return null;
}

export async function pickImages(source: ImageSource, count: number): Promise<PickedImage[]> {
  const first = viaChooseMedia(source, count);
  try {
    if (first) return await first;
    return await viaChooseImage(source, count);
  } catch (e) {
    if (isCancel(e)) throw new PickCancelled();
    if (!first) throw e;
    try { return await viaChooseImage(source, count); }
    catch (second) { if (isCancel(second)) throw new PickCancelled(); throw e; }
  }
}

/** 先问是拍照还是选相册；点空白处取消返回 null。 */
export function askImageSource(): Promise<ImageSource | null> {
  return new Promise((resolve) => {
    uni.showActionSheet({
      itemList: ["拍照", "从相册选择"],
      success: ({ tapIndex }) => resolve(tapIndex === 0 ? "camera" : "album"),
      fail: () => resolve(null),
    });
  });
}

/**
 * 把失败讲清楚：取消不提示；没权限就带用户去设置；其余把真实的错误原文也写出来，方便排查。
 * 返回要显示在页面上的文字，取消时返回空字符串。
 */
export async function explainPickError(e: unknown, source: ImageSource): Promise<string> {
  if (e instanceof PickCancelled || isCancel(e)) return "";
  const raw = messageOf(e);
  const what = source === "camera" ? "相机" : "相册";
  let text: string;
  if (/privacy|隐私|errno.{0,3}112|not declared|api scope|no permission/i.test(raw)) {
    text = `微信不允许这个小程序使用${what}。需要在微信公众平台“设置 → 服务内容声明 → 用户隐私保护指引”里声明“${source === "camera" ? "摄像头" : "选中的照片或视频"}”并提交。设置好之前，可以先用“勾选常见单品”添加衣物。`;
  } else if (/auth deny|authorize|permission|denied|权限|授权/i.test(raw)) {
    text = `没有${what}权限。请在小程序设置里允许后重试。`;
    const go = await new Promise<boolean>((resolve) => uni.showModal({ title: `需要${what}权限`, content: `到设置里打开“${what === "相机" ? "摄像头" : "相册"}”权限后，再回来重试。`, confirmText: "去设置", cancelText: "取消", success: (r) => resolve(r.confirm), fail: () => resolve(false) }));
    if (go) uni.openSetting({});
    return text;
  } else if (source === "camera" && /not support|不支持|no camera|NotFound|NotAllowed|device|设备/i.test(raw)) {
    text = "没有检测到可用的摄像头。微信开发者工具里通常没有，请改选“从相册选择”，或用手机扫码预览。";
  } else {
    text = `没能打开${what}，请重试，或改用${source === "camera" ? "相册" : "拍照"}。`;
  }
  return raw ? `${text}（${raw}）` : text;
}
