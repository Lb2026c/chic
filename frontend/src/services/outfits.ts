import type { Outfit, PageResult } from "../types/api";
import { apiRequest } from "./http";
export const listOutfits = (page = 1, pageSize = 50) => apiRequest<PageResult<Outfit>>(`/outfits?page=${page}&pageSize=${pageSize}`, { cache: true });
export const saveOutfit = (itemIds: number[], name: string, sceneId?: number) => apiRequest<Outfit>("/outfits", { method: "POST", data: { itemIds, name, ...(sceneId === undefined ? {} : { sceneId }), visibility: 1 } });
export type OutfitPatch = Partial<Pick<Outfit, "itemIds" | "sceneId">> & { name?: string };
export const getOutfit = (id: number) => apiRequest<Outfit>(`/outfits/${id}`);
export const updateOutfit = (id: number, data: OutfitPatch) => apiRequest<Outfit>(`/outfits/${id}`, { method: "PATCH", data });
export const removeOutfit = (id: number) => apiRequest<{ id: number; deleted: boolean }>(`/outfits/${id}`, { method: "DELETE" });
