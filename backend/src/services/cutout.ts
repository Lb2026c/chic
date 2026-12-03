import sharp from "sharp";

// 衣物抠图：不依赖任何外部模型或付费接口。
// 思路：平铺或挂拍的衣物照片，背景多半是一整块接近纯色的墙、床单或桌面。
// 先从图片四周估出背景色，再从边缘向里扩散，把颜色接近的连通区域去掉，剩下的就是衣物。
// 背景复杂、四周颜色不统一，或衣服和背景颜色太接近（白衣服放在白床单上）时，结果不可信，直接返回 null，
// 调用方回退到原图，不会给用户一张抠坏的图。

/** 抠图输出的最长边（像素）。试搭板上每件衣物最大也就一半屏宽，640 足够。 */
export const CUTOUT_SIZE = 640;

/** 与背景色的最大色差（RGB 欧氏距离），小于它视为背景。 */
const TOLERANCE = 42;
/** 四周像素里至少这么多接近同一种颜色，才认为背景是“纯色”。 */
const MIN_BORDER_AGREEMENT = 0.82;
/** 衣物占画面的合理范围，超出说明背景估错了或衣服被一起抠掉了。 */
const MIN_FOREGROUND = 0.06;
const MAX_FOREGROUND = 0.92;

const median = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)] ?? 0; };

/** 纯函数：给一张 RGB 原始像素，返回前景遮罩（1 = 衣物），无法可靠抠出时返回 null。导出是为了测试。 */
export function foregroundMask(rgb: Uint8Array, width: number, height: number): Uint8Array | null {
  if (width < 16 || height < 16) return null;
  const ring = 2;
  const border: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < ring || y < ring || x >= width - ring || y >= height - ring) border.push((y * width + x) * 3);
    }
  }
  const bg = [0, 1, 2].map((channel) => median(border.map((index) => rgb[index + channel] ?? 0)));
  const near = (index: number) => {
    const dr = (rgb[index] ?? 0) - (bg[0] ?? 0), dg = (rgb[index + 1] ?? 0) - (bg[1] ?? 0), db = (rgb[index + 2] ?? 0) - (bg[2] ?? 0);
    return dr * dr + dg * dg + db * db <= TOLERANCE * TOLERANCE;
  };
  let agree = 0;
  for (const index of border) if (near(index)) agree++;
  if (agree / border.length < MIN_BORDER_AGREEMENT) return null;

  // 从四条边上“像背景”的点出发，4 连通扩散
  const total = width * height;
  const isBackground = new Uint8Array(total);
  const stack = new Int32Array(total);
  let top = 0;
  const push = (x: number, y: number) => {
    const position = y * width + x;
    if (isBackground[position] || !near(position * 3)) return;
    isBackground[position] = 1;
    stack[top++] = position;
  };
  for (let x = 0; x < width; x++) { push(x, 0); push(x, height - 1); }
  for (let y = 0; y < height; y++) { push(0, y); push(width - 1, y); }
  while (top > 0) {
    const position = stack[--top] as number;
    const x = position % width, y = (position - x) / width;
    if (x > 0) push(x - 1, y);
    if (x < width - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < height - 1) push(x, y + 1);
  }

  // 前景 = 不是背景；再向内收 1 像素，去掉与背景混在一起的一圈杂边
  const foreground = new Uint8Array(total);
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const position = y * width + x;
      if (isBackground[position]) continue;
      if (isBackground[position - 1] || isBackground[position + 1] || isBackground[position - width] || isBackground[position + width]) continue;
      foreground[position] = 1;
      count++;
    }
  }
  const ratio = count / total;
  if (ratio < MIN_FOREGROUND || ratio > MAX_FOREGROUND) return null;
  return foreground;
}

/** 把衣物从背景里抠出来，返回裁到衣物边缘的透明 PNG；抠不出来返回 null。 */
export async function makeCutout(source: Buffer): Promise<Buffer | null> {
  const resized = await sharp(source).resize({ width: CUTOUT_SIZE, height: CUTOUT_SIZE, fit: "inside", withoutEnlargement: true })
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = resized.info;
  const mask = foregroundMask(resized.data, width, height);
  if (!mask) return null;

  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return null;

  // 边缘羽化一点点，贴到别的背景上不会有锯齿。先把颜色和透明度分别裁到衣物范围，再合并。
  const box = { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  const alpha = await sharp(Buffer.from(mask.map((value) => (value ? 255 : 0))), { raw: { width, height, channels: 1 } })
    .blur(0.8).extract(box).raw().toBuffer();
  const color = await sharp(resized.data, { raw: { width, height, channels: 3 } }).extract(box).raw().toBuffer();
  return sharp(color, { raw: { width: box.width, height: box.height, channels: 3 } })
    .joinChannel(alpha, { raw: { width: box.width, height: box.height, channels: 1 } })
    .png({ compressionLevel: 9 }).toBuffer();
}
