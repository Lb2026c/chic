import { apiRequest } from "./http";

export interface Brief { id: number; category: string; name: string; colorName: string | null; thumbUrl: string | null; imageUrl: string | null }

export interface HealthReport {
  total: number; score: number;
  byCategory: Array<{ category: string; label: string; count: number }>;
  colors: Array<{ name: string; count: number }>;
  dominantColor: { name: string; share: number } | null;
  sameKind: Array<{ name: string; count: number }>;
  seasons: Record<"spring" | "summer" | "autumn" | "winter", number>;
  idleCount: number; idle: Brief[]; gaps: string[]; suggestions: string[];
}
export interface Versatility {
  universal: Array<Brief & { combos: number }>; islands: Array<Brief & { combos: number }>;
  considered: number; total: number; truncated: boolean;
}
export interface ComboSample { itemIds: number[]; saved: boolean; items: Brief[] }
export interface ItemCombos { supported: boolean; tag: "universal" | "island" | null; total: number; unsaved?: number; samples: ComboSample[] }
export interface SeasonPlan { current: string; upcoming: string; currentLabel: string; upcomingLabel: string; store: Brief[]; bringOut: Brief[] }
export interface PrecheckInput { category: string; subCategory?: string; colorName?: string }
export interface PrecheckResult {
  similar: Array<Brief & { outfitCount: number; wearCount: number }>;
  similarCount: number; newCombos: number | null; verdict: "buy" | "think" | "skip"; reasons: string[];
}
export interface PackingInput { days: number; tempMin: number; tempMax: number; rain: boolean; purpose: "trip" | "business" | "outdoor" }
export interface PackingGroup { category: string; label: string; need: number; items: Brief[]; missing: number }
export interface PackingResult { groups: PackingGroup[]; outfits: number; notes: string[]; seasons: string[] }

export const getHealth = () => apiRequest<HealthReport>("/insights/health");
export const getVersatility = () => apiRequest<Versatility>("/insights/versatility");
export const getItemCombos = (id: number) => apiRequest<ItemCombos>(`/insights/items/${id}/combos`);
export const getSeasonPlan = () => apiRequest<SeasonPlan>("/insights/season");
export const checkPurchase = (data: PrecheckInput) => apiRequest<PrecheckResult>("/insights/check", { method: "POST", data });
export const buildPackingList = (data: PackingInput) => apiRequest<PackingResult>("/insights/packing", { method: "POST", data });
