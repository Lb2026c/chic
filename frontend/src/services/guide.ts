import { apiRequest } from "./http";

export type GuideCategory = "top" | "bottom" | "dress" | "outerwear" | "shoes";
export interface GuidePiece { category: GuideCategory; subCategory?: string; colorName?: string }
export interface GuideSlot {
  category: GuideCategory; label: string; status: "owned" | "temp" | "suggest"; anchor: boolean;
  item: { id: number | null; name: string; colorName: string | null; thumbUrl: string | null; imageUrl: string | null } | null;
  colors: string[]; types: string[];
}
export interface GuideFormula { id: string; title: string; note: string | null; slots: GuideSlot[]; filled: number; total: number; complete: boolean; usesAnchor: boolean }
export interface GuideResult {
  scene: { code: string; name: string }; temperature: number | null;
  band: { label: string; layers: string; items: string[] } | null; fabric: string | null;
  mode: "guide" | "mixed" | "wardrobe"; pool: { wardrobe: number; temporary: number };
  silhouette: string; palettes: string[][]; avoid: string[]; formulas: GuideFormula[];
  comfortOffset: number; signedIn: boolean; prefsApplied: boolean;
}
export interface GuideRequest { sceneCode: string; temperature?: number; pieces?: GuidePiece[]; anchorItemIds?: number[]; useWardrobe?: boolean }
export type Gender = "female" | "male" | "any";
export interface Prefs { scenes: string[]; styles: string[]; avoidColors: string[]; gender: Gender; set: boolean }
export interface StarterItem { key: string; category: string; name: string; colors: string[]; seasons: string[] }
export interface ShoppingPick { category: string; name: string; colorName: string; newCombos: number; reason: string }

export const createGuide = (data: GuideRequest) => apiRequest<GuideResult>("/guide", { method: "POST", data });
export const getPrefs = () => apiRequest<Prefs>("/prefs");
export const savePrefs = (data: Pick<Prefs, "scenes" | "styles" | "avoidColors"> & { gender?: Gender }) => apiRequest<Prefs>("/prefs", { method: "PUT", data });
export const getStarter = () => apiRequest<{ items: StarterItem[] }>("/starter");
export const createStarter = (picks: Array<{ key: string; colorName?: string }>) =>
  apiRequest<{ created: number[]; skipped: number }>("/starter", { method: "POST", data: { picks } });
export const importSample = (gender: Gender) =>
  apiRequest<{ created: number[]; skipped: number }>("/starter/sample", { method: "POST", data: { gender } });
export const clearSample = () => apiRequest<{ removed: number; archived: number }>("/starter/sample", { method: "DELETE" });
export const getShopping = () => apiRequest<{ picks: ShoppingPick[] }>("/insights/shopping");
