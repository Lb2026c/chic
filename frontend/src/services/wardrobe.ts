import type { ClothingItem, PageResult } from "../types/api";
import { apiRequest } from "./http";
export type ClothingInput = Pick<ClothingItem, "category"> & Partial<{
  [K in "subCategory" | "colorName" | "colorHex" | "material" | "seasons" | "styleTags" | "brand" | "imageUrl" | "thumbUrl" | "purchasePrice" | "shareHidden"]: NonNullable<ClothingItem[K]>;
}>;

export type WardrobeGroup = "upper" | "lower" | "full" | "shoes" | "accessory";
export type WardrobeSort = "newest" | "oldest" | "name" | "least";
export type WardrobeView = "active" | "archived";
export interface ListFilters {
  category?: string; group?: string; season?: string; color?: string; style?: string; brand?: string;
  q?: string; status?: WardrobeView; sort?: WardrobeSort; unused?: boolean; state?: "laundry" | "stored";
}
const queryString = (values: Record<string, string | number | undefined>) =>
  Object.entries(values).filter(([, value]) => value !== undefined && value !== "").map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`).join("&");

export const listItems = (page = 1, pageSize = 50, filters: ListFilters = {}) => {
  const { unused, ...rest } = filters;
  return apiRequest<PageResult<ClothingItem>>(`/wardrobe/items?${queryString({ page, pageSize, ...rest, unused: unused ? "true" : undefined })}`, { cache: true });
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

// 归档：从衣橱隐藏，可恢复；仍被搭配使用时会失败。
export const archiveItem = (id: number) => apiRequest<{ id: number; archived: boolean }>(`/wardrobe/items/${id}`, { method: "DELETE" });
export const restoreItem = (id: number) => apiRequest<ClothingItem>(`/wardrobe/items/${id}/restore`, { method: "POST" });
// 永久删除：只能删已归档的衣物，并回收不再被使用的照片。
export const deleteItemPermanently = (id: number) => apiRequest<{ id: number; deleted: boolean }>(`/wardrobe/items/${id}?permanent=true`, { method: "DELETE" });

export type BatchAction = "archive" | "restore" | "delete";
export type BatchSkipReason = "not_found" | "referenced" | "not_archived";
export interface BatchResult { action: BatchAction; succeeded: number[]; skipped: { id: number; reason: BatchSkipReason }[] }
export const batchItems = (action: BatchAction, ids: number[]) =>
  apiRequest<BatchResult>("/wardrobe/items/batch", { method: "POST", data: { action, ids } });

export interface FacetCount { name: string; count: number }
export interface WardrobeFacets {
  total: number; archived: number; unused: number;
  categories: Record<string, number>; groups: Record<string, number>; seasons: Record<string, number>;
  colors: FacetCount[]; styles: FacetCount[]; brands: FacetCount[];
}
// 这件衣物出现在哪些搭配里（最新保存的在前）
export interface ItemOutfit { id: number; name: string | null; sceneId: number | null; coverUrl: string | null; createdAt: string | number }
export const listItemOutfits = (id: number) => apiRequest<{ outfits: ItemOutfit[]; total: number }>(`/wardrobe/items/${id}/outfits`);
export const getFacets = () => apiRequest<WardrobeFacets>("/wardrobe/items/facets", { cache: true });

export type DuplicateLevel = "same_photo" | "high" | "medium";
export interface DuplicateMatch {
  level: DuplicateLevel; reasons: string[];
  item: Pick<ClothingItem, "id" | "category" | "subCategory" | "colorName" | "colorHex" | "brand" | "imageUrl" | "thumbUrl">;
}
export interface DuplicateProbe { category: string; subCategory?: string; colorName?: string; brand?: string; imageUrl?: string; excludeId?: number }
// 只提示，不阻止保存；调用失败时调用方应当继续保存。
export async function findDuplicates(probe: DuplicateProbe): Promise<DuplicateMatch[]> {
  const result = await apiRequest<{ duplicates: DuplicateMatch[] }>(`/wardrobe/items/duplicates?${queryString({ ...probe })}`);
  return result.duplicates;
}

// 批量标记待洗 / 收纳中：暂时不参与推荐，但仍在衣橱里，也不影响搭配。
export const setItemState = (ids: number[], patch: { laundry?: boolean; stored?: boolean; seasons?: string[]; shareHidden?: boolean }) =>
  apiRequest<{ updated: number[] }>("/wardrobe/items/state", { method: "POST", data: { ids, ...patch } });
