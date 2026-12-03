// 把今天的穿搭画成一张图，用于分享。只画文字和色块，不用衣物照片，所以不会碰到图片跨域和权限问题。
export interface PosterSlot { label: string; text: string; color?: string; have: boolean }
export interface PosterData { date: string; scene: string; sub: string; slots: PosterSlot[]; footer: string }

export const POSTER_WIDTH = 600;
export const POSTER_HEIGHT = 800;
const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function drawPoster(canvasId: string, data: PosterData, instance?: unknown): Promise<string> {
  return new Promise((resolve, reject) => {
    // 画布没有响应（比如页面已经切走）时不要一直转圈
    const guard = setTimeout(() => reject(new Error("生成图片超时，请重试")), 10_000);
    const done = <T>(next: (value: T) => void) => (value: T) => { clearTimeout(guard); next(value); };
    const ctx = uni.createCanvasContext(canvasId, instance as never);
    ctx.setFillStyle("#f4f3ef");
    ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
    ctx.setFillStyle("#15171a");
    ctx.fillRect(40, 56, 520, 2);
    ctx.setFontSize(24); ctx.setFillStyle("#686b6f");
    ctx.fillText(data.date, 40, 100);
    ctx.setFontSize(48); ctx.setFillStyle("#15171a");
    ctx.fillText(clip(data.scene, 10), 40, 170);
    ctx.setFontSize(24); ctx.setFillStyle("#45484c");
    ctx.fillText(clip(data.sub, 20), 40, 216);
    let y = 296;
    for (const slot of data.slots.slice(0, 5)) {
      ctx.beginPath();
      ctx.arc(60, y - 10, 16, 0, Math.PI * 2);
      ctx.setFillStyle(slot.color ?? "#ebeae5");
      ctx.fill();
      ctx.setFontSize(22); ctx.setFillStyle("#686b6f");
      ctx.fillText(slot.label, 96, y - 14);
      ctx.setFontSize(30); ctx.setFillStyle(slot.have ? "#15171a" : "#b5472b");
      ctx.fillText(clip(slot.text, 15), 96, y + 24);
      ctx.setFillStyle("#deddd7");
      ctx.fillRect(40, y + 48, 520, 1);
      y += 100;
    }
    ctx.setFontSize(22); ctx.setFillStyle("#686b6f");
    ctx.fillText(clip(data.footer, 24), 40, POSTER_HEIGHT - 48);
    ctx.draw(false, () => {
      // 留一点时间让画布落笔，再导出成图片
      setTimeout(() => {
        uni.canvasToTempFilePath({
          canvasId, width: POSTER_WIDTH, height: POSTER_HEIGHT, destWidth: POSTER_WIDTH * 2, destHeight: POSTER_HEIGHT * 2, fileType: "png",
          success: done((result: { tempFilePath: string }) => resolve(result.tempFilePath)),
          fail: done(() => reject(new Error("生成图片失败，请重试"))),
        }, instance as never);
      }, 120);
    });
  });
}
