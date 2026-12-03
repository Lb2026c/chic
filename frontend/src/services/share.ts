import { apiRequest } from "./http";

export interface ShareItem { id: number; category: string; name: string; subCategory: string | null; colorName: string | null; colorHex: string | null; seasons: string[]; thumbUrl: string | null; imageUrl: string | null }
export interface ShareOverview {
  pending: { code: string; expiresAt: number } | null;
  viewers: Array<{ id: number; name: string }>;
  following: Array<{ id: number; name: string }>;
  unreadSuggestions: number;
}
export interface Suggestion { id: number; message: string | null; status: number; createdAt: string | number; fromName: string; toName: string; items: ShareItem[] }

export const getShare = () => apiRequest<ShareOverview>("/share");
export const createInvite = () => apiRequest<{ code: string; expiresAt: number }>("/share/invite", { method: "POST", data: {} });
export const joinShare = (code: string) => apiRequest<{ id: number; name: string }>("/share/join", { method: "POST", data: { code } });
export const leaveShare = (id: number) => apiRequest<{ id: number; deleted: boolean }>(`/share/${id}`, { method: "DELETE" });
export const listSharedItems = (id: number) => apiRequest<{ owner: string; items: ShareItem[] }>(`/share/${id}/items`);
export const sendSuggestion = (id: number, itemIds: number[], message?: string) =>
  apiRequest<{ id: number }>(`/share/${id}/suggestions`, { method: "POST", data: { itemIds, ...(message ? { message } : {}) } });
export const listSuggestions = (box: "inbox" | "sent") => apiRequest<Suggestion[]>(`/share/suggestions?box=${box}`);
export const acceptSuggestion = (id: number) => apiRequest<{ outfitId: number }>(`/share/suggestions/${id}/accept`, { method: "POST", data: {} });
export const removeSuggestion = (id: number) => apiRequest<{ id: number; deleted: boolean }>(`/share/suggestions/${id}`, { method: "DELETE" });

export type ReportReason = "spam" | "abuse" | "sexual" | "illegal" | "other";
export const REPORT_REASONS: Array<{ key: ReportReason; label: string }> = [
  { key: "spam", label: "垃圾信息或广告" }, { key: "abuse", label: "辱骂或骚扰" }, { key: "sexual", label: "色情低俗" },
  { key: "illegal", label: "违法违规" }, { key: "other", label: "其他" },
];
export interface BlockedPerson { id: number; name: string; createdAt: string | number }
export const listBlocks = () => apiRequest<BlockedPerson[]>("/share/blocks");
export const unblock = (id: number) => apiRequest<{ id: number; deleted: boolean }>(`/share/blocks/${id}`, { method: "DELETE" });
export const blockShare = (shareId: number) => apiRequest<{ blocked: boolean }>(`/share/${shareId}/block`, { method: "POST", data: {} });
export const reportShare = (shareId: number, reason: ReportReason, block: boolean) =>
  apiRequest<{ reported: boolean; blocked: boolean }>(`/share/${shareId}/report`, { method: "POST", data: { reason, block } });
export const reportSuggestion = (id: number, reason: ReportReason, block: boolean) =>
  apiRequest<{ reported: boolean; blocked: boolean }>(`/share/suggestions/${id}/report`, { method: "POST", data: { reason, block } });
