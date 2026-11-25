// 首页顶部轮播的内容。现在只有一张自己的封面；以后要放广告，往下面的数组里加一项就行：
//   { id: "ad-1", kind: "ad", image: "/static/ads/xxx.jpg", alt: "图片说明", path: "pages/xxx/index" }
// 有两项及以上时会自动出现圆点并轮播；kind 为 "ad" 的会带上"广告"标识。
// 广告图建议和封面同比例（约 1.2:1，宽 960 左右），并控制在 100KB 内——小程序主包有 2MB 上限。
export interface Banner {
  id: string;
  kind: "hero" | "ad";
  image: string;
  alt: string;
  /** 点击后跳转的页面路径，不填则不可点击 */
  path?: string;
}

export const banners: Banner[] = [
  { id: "today", kind: "hero", image: "/static/editorial/cover-still.jpg", alt: "叠放整齐的亚麻衬衫、针织衫，和挂在衣架上的风衣" },
];
