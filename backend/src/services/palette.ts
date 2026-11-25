// 从照片里猜衣物的主色。纯函数，不依赖 sharp，便于单元测试。
// 只是建议：界面上一律让用户确认，猜错了可以改。

export interface DominantColor { hex: string; name: string }

// 名称要和前端颜色选项一致
const NAMED: ReadonlyArray<readonly [string, number, number, number]> = [
  ["黑色", 28, 28, 30], ["白色", 244, 244, 240], ["灰色", 136, 138, 142], ["深灰", 72, 74, 78],
  ["米色", 226, 212, 184], ["卡其", 185, 157, 116], ["棕色", 111, 78, 55],
  ["藏青", 35, 47, 75], ["蓝色", 74, 111, 165], ["浅蓝", 169, 193, 217],
  ["红色", 181, 58, 52], ["酒红", 111, 34, 50], ["粉色", 227, 179, 181],
  ["橙色", 217, 130, 43], ["黄色", 214, 177, 60],
  ["绿色", 95, 143, 106], ["墨绿", 74, 90, 63], ["紫色", 122, 92, 143],
];

export function nearestColorName(r: number, g: number, b: number): string {
  let best = NAMED[0] as (typeof NAMED)[number];
  let bestDistance = Infinity;
  for (const entry of NAMED) {
    // redmean：比直接用 RGB 欧氏距离更接近人眼的感觉
    const meanRed = (r + entry[1]) / 2;
    const dr = r - entry[1], dg = g - entry[2], db = b - entry[3];
    const distance = (2 + meanRed / 256) * dr * dr + 4 * dg * dg + (2 + (255 - meanRed) / 256) * db * db;
    if (distance < bestDistance) { bestDistance = distance; best = entry; }
  }
  return best[0];
}

const hex2 = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");

/**
 * data 是 width × height 的原始像素（RGB 或 RGBA）。
 * 只看中间 60% 的区域，跳过接近白色的背景；背景以外几乎没有像素时（白衣服拍在白底上）退回看全部。
 * 取最集中的那一档颜色（每通道分 8 档），再取这一档的平均值，比直接求平均更不容易被阴影和杂色拉偏。
 */
export function dominantColor(data: Uint8Array, width: number, height: number, channels: number): DominantColor | null {
  if (channels < 3 || width < 1 || height < 1 || data.length < width * height * channels) return null;
  const x0 = Math.floor(width * 0.2), x1 = Math.max(x0 + 1, Math.ceil(width * 0.8));
  const y0 = Math.floor(height * 0.2), y1 = Math.max(y0 + 1, Math.ceil(height * 0.8));
  const area = (x1 - x0) * (y1 - y0);
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();

  const collect = (skipBackground: boolean): number => {
    bins.clear();
    let kept = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const index = (y * width + x) * channels;
        const r = data[index] as number, g = data[index + 1] as number, b = data[index + 2] as number;
        if (skipBackground) {
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          if (min > 205 && max - min < 16) continue;
        }
        const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
        const entry = bins.get(key);
        if (entry) { entry.n++; entry.r += r; entry.g += g; entry.b += b; }
        else bins.set(key, { n: 1, r, g, b });
        kept++;
      }
    }
    return kept;
  };

  let kept = collect(true);
  if (kept < area * 0.15) kept = collect(false);
  if (!kept) return null;
  let best: { n: number; r: number; g: number; b: number } | undefined;
  for (const entry of bins.values()) if (!best || entry.n > best.n) best = entry;
  if (!best) return null;
  const r = best.r / best.n, g = best.g / best.n, b = best.b / best.n;
  return { hex: `#${hex2(r)}${hex2(g)}${hex2(b)}`, name: nearestColorName(r, g, b) };
}
