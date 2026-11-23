import type { ClothingItem, PageResult } from "../types/api";
import { apiRequest } from "./http";
export type ClothingInput = Pick<ClothingItem, "category"> & Partial<{
  [K in "subCategory" | "colorName" | "colorHex" | "material" | "seasons" | "styleTags" | "brand" | "imageUrl" | "thumbUrl"]: NonNullable<ClothingItem[K]>;
}>;
export const listItems = (page = 1, pageSize = 50, filters: { category?: string; q?: string; season?: string } = {}) => {
  const query = [`page=${page}`, `pageSize=${pageSize}`];
  for (const [key, value] of Object.entries(filters)) if (value) query.push(`${key}=${encodeURIComponent(value)}`);
  return apiRequest<PageResult<ClothingItem>>(`/wardrobe/items?${query.join("&")}`);
};
export const getItem = (id: number) => apiRequest<ClothingItem>(`/wardrobe/items/${id}`);

// 搭配选择器需要完整衣橱，避免第 50 件之后的单品显示为不存在。
export async function listAllItems(): Promise<ClothingItem[]> {
  const items = new Map<number, ClothingItem>();
  let page = 1;
  while (true) {
    const result = await listItems(page, 100);
    for (const item of result.items) items.set(item.id, item);
    if (result.page * result.pageSize >= result.total) return [...items.values()];
    if (!result.items.length) throw new Error("衣橱分页发生变化，请重试");
    page = result.page + 1;
  }
}
export const createItem = (data: ClothingInput) => apiRequest<ClothingItem>("/wardrobe/items", { method: "POST", data });
export const updateItem = (id: number, data: Partial<ClothingInput>) => apiRequest<ClothingItem>(`/wardrobe/items/${id}`, { method: "PATCH", data });
export const archiveItem = (id: number) => apiRequest<{ id: number; archived: boolean }>(`/wardrobe/items/${id}`, { method: "DELETE" });
