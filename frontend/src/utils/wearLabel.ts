// 衣橱卡片上的“穿过几次”：用户最关心衣服有没有被穿起来。纯函数，方便测试。
export function wearLabel(count: number | null | undefined): string {
  if (count == null || !Number.isFinite(count) || count < 0) return "";
  if (count === 0) return "还没穿过";
  return `穿过 ${Math.floor(count)} 次`;
}
