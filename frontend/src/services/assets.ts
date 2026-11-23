import type { Envelope, UploadedAsset } from "../types/api";
import { assetUrl, businessUrl, requestRaw, ApiError, isWebPlatform } from "./http";

export async function uploadImage(filePath: string, fileType = "image/jpeg"): Promise<UploadedAsset> {
  let body: ArrayBuffer | Blob;
  // #ifdef H5
  const response = await fetch(filePath);
  if (!response.ok) throw new Error("无法读取选中的图片");
  const blob = await response.blob();
  if (blob.size > 5 * 1024 * 1024) throw new Error("图片不能超过 5 MiB");
  fileType = blob.type || fileType;
  body = blob;
  // #endif
  // #ifndef H5
  if (!isWebPlatform()) {
    body = await new Promise<ArrayBuffer>((resolve, reject) => {
      uni.getFileSystemManager().readFile({ filePath, success: (result) => resolve(result.data as ArrayBuffer), fail: () => reject(new Error("无法读取图片文件")) });
    });
    if (body.byteLength > 5 * 1024 * 1024) throw new Error("图片不能超过 5 MiB");
  }
  // #endif
  if (!["image/jpeg", "image/png", "image/webp"].includes(fileType)) throw new Error("请选择 JPEG、PNG 或 WebP 图片");
  const result = await requestRaw<Envelope<UploadedAsset>>(businessUrl("/assets"), {
    method: "POST", headers: { "Content-Type": fileType }, data: body!, timeout: 30_000,
  });
  if (result.code !== 0) throw new ApiError(result.message, 200, result.code);
  return result.data;
}

export function imageUrl(path?: string | null): string {
  if (!path || !/^\/api\/v1\/assets\/[0-9a-f-]{36}$/.test(path)) return "";
  return assetUrl(path);
}
