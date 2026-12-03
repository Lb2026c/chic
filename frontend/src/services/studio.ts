import { apiRequest } from "./http";
import type { Slot } from "../utils/studioOptions";

export interface StudioPiece { category: Slot; subCategory?: string; colorName?: string }
export interface StudioRequest { sceneCode?: string; temperature?: number; gender?: "female" | "male" | "any"; pieces: StudioPiece[]; count?: number }
export interface StudioDimension { key: "color" | "scene" | "weather" | "complete" | "style"; label: string; score: number; max: number; applicable: boolean; comment: string; notes: string[] }
export interface StudioImprovement { category: Slot; kind: "color" | "type" | "remove"; from: string | null; to: string; gain: number; reason: string }
export interface StudioUpgrade extends StudioImprovement { text: string; why: string; predicted: number }
export interface StudioFriendly { grade: string; headline: string; highlights: string[]; upgrades: StudioUpgrade[]; missing: Slot[] }
export interface StudioRating {
  score: number; grade: string; summary: string; dimensions: StudioDimension[]; strengths: string[]; issues: string[];
  colors: Array<{ category: Slot; name: string; hex: string | null }>;
  scene: { code: string; name: string } | null; temperature: number | null; improvements: StudioImprovement[]; friendly: StudioFriendly;
}
export interface StudioCompleted { pieces: Array<StudioPiece & { added: boolean }>; rating: Omit<StudioRating, "improvements" | "scene" | "temperature" | "friendly">; scene: { code: string; name: string } | null }
export interface PartnerColor { name: string; hex: string | null; score: number; reason: string }
export interface PartnerGroup { key: "best" | "ok" | "careful"; title: string; note: string; colors: PartnerColor[] }
export interface ColorPartners { color: { name: string; hex: string | null; kind: string }; groups: PartnerGroup[] }

export interface StudioSuggestion { pieces: Array<StudioPiece & { added: boolean }>; rating: Omit<StudioRating, "improvements" | "scene" | "temperature" | "friendly">; anchor: string }
export interface StudioSuggestions { scene: { code: string; name: string } | null; suggestions: StudioSuggestion[] }
export const rateLook = (data: StudioRequest) => apiRequest<StudioRating>("/studio/rate", { method: "POST", data });
export const completeLook = (data: StudioRequest) => apiRequest<StudioCompleted>("/studio/complete", { method: "POST", data });
export const getColorPartners = (color: string) => apiRequest<ColorPartners>(`/studio/colors?color=${encodeURIComponent(color)}`);
export const suggestLooks = (data: StudioRequest) => apiRequest<StudioSuggestions>("/studio/suggest", { method: "POST", data });
