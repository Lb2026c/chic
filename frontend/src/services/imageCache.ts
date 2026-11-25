// 小程序/App 端下载后的临时文件路径缓存：同一张图在不同页面反复出现时不再重复下载。
// H5 不需要这一层，浏览器会按服务端的 Cache-Control/ETag 缓存。
const MAX_ENTRIES = 120;
const files = new Map<string, string>();

export function getCachedFile(key: string): string | undefined {
  const value = files.get(key);
  if (value !== undefined) { files.delete(key); files.set(key, value); }
  return value;
}
export function rememberFile(key: string, path: string): void {
  files.delete(key);
  files.set(key, path);
  while (files.size > MAX_ENTRIES) files.delete(files.keys().next().value!);
}
export function forgetFile(key: string): void { files.delete(key); }
/** 退出登录或切换账号时必须清空，否则下一个用户可能看到上一个用户的图片。 */
export function clearImageCache(): void { files.clear(); }
