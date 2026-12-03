// 转发给朋友时的封面图：本地静态图，不依赖网络。有了专门的分享图以后，只改这一处。
export const SHARE_IMAGE = "/static/editorial/cover-still.jpg";

export interface ShareMessage { title: string; path: string; imageUrl: string }
export function shareMessage(title: string, path: string): ShareMessage {
  const clean = title.trim().slice(0, 28) || "一橱晴好：今天穿什么";
  return { title: clean, path: path.replace(/^\//, ""), imageUrl: SHARE_IMAGE };
}
