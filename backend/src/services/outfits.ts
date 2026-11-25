import type { ItemSnapshot } from "../db/schema.js";

// 搭配里的单品快照：保存搭配时记录单品当时的样子，之后衣物被修改也能看出变化。
// 纯函数，不依赖数据库，便于单元测试。

export interface SnapshotSource {
  category: string; subCategory: string | null; colorName: string | null; colorHex: string | null;
  material: string | null; brand: string | null; imageUrl: string | null; thumbUrl: string | null;
}

export function buildSnapshot(item: SnapshotSource): ItemSnapshot {
  return {
    category: item.category, subCategory: item.subCategory || null, colorName: item.colorName || null, colorHex: item.colorHex || null,
    material: item.material || null, brand: item.brand || null, imageUrl: item.imageUrl || null, thumbUrl: item.thumbUrl || null,
  };
}

// 比较用户看得见的字段。缩略图地址不比较；空字符串和 null 视为相同。
const compared = ["category", "subCategory", "colorName", "colorHex", "material", "brand", "imageUrl"] as const;
export function snapshotChanged(snapshot: ItemSnapshot, current: SnapshotSource): boolean {
  return compared.some((key) => (snapshot[key] || null) !== (current[key] || null));
}
