import { apiRequest } from "./http";

export interface ValueEntry { id: number; name: string; colorName: string | null; price: number; wears: number; costPerWear: number; thumbUrl: string | null; imageUrl: string | null }
export interface IdleEntry {
  id: number; name: string; category: string; colorName: string | null; brand: string | null; material: string | null;
  price: number | null; wears: number; idleDays: number; neverWorn: boolean; thumbUrl: string | null; imageUrl: string | null;
}
export interface ValueReport {
  priced: number; unpriced: number; totalSpent: number; totalWears: number; averageCostPerWear: number | null;
  best: ValueEntry[]; worst: ValueEntry[]; idle: IdleEntry[];
}
export const getValue = () => apiRequest<ValueReport>("/insights/value", { cache: true });
