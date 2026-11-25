import { apiRequest } from "./http";

export interface CalendarLog { id: number; itemIds: number[]; outfitId: number | null; outfitName: string | null; sceneCode: string | null; temperature: number | null; feel: number | null }
export interface CalendarItem { id: number; name: string; colorName: string | null; thumbUrl: string | null; imageUrl: string | null }
export interface CalendarData {
  month: string; today: string; daysInMonth: number; firstWeekday: number;
  days: Array<{ date: string; logs: CalendarLog[] }>;
  items: Record<string, CalendarItem>;
  stats: {
    daysLogged: number; daysInMonth: number; elapsedDays: number; streak: number;
    topItem: { id: number; count: number; name: string } | null; topOutfit: { id: number; count: number; name: string } | null;
  };
}
export const getCalendar = (month?: string) => apiRequest<CalendarData>(`/wear/calendar${month ? `?month=${month}` : ""}`);
export const deleteWear = (id: number) => apiRequest<{ id: number; deleted: boolean }>(`/wear/${id}`, { method: "DELETE" });

export interface ItemWearStats { count: number; lastDate: string | null; daysAgo: number | null }
export const getItemWear = (id: number) => apiRequest<ItemWearStats>(`/wear/item/${id}`);
