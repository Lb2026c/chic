import type { Weather } from "../types/api";
import { apiRequest } from "./http";
import { getForecast } from "./weather";

export interface WearLog { id: number; wearDate: string; itemIds: number[]; outfitId: number | null; sceneCode: string | null; temperature: number | null; feel: number | null }
export interface Comfort { offset: number; samples: number; needed: number }
export interface Plan { id: number; planDate: string; title: string; sceneCode: string | null; note: string | null }

export const logWear = (data: { itemIds: number[]; outfitId?: number; sceneCode?: string; temperature?: number }) =>
  apiRequest<WearLog>("/wear", { method: "POST", data });
export const pendingFeel = () => apiRequest<WearLog | null>("/wear/pending");
export const setFeel = (id: number, feel: -1 | 0 | 1 | null) => apiRequest<WearLog>(`/wear/${id}`, { method: "PATCH", data: { feel } });
export const getComfort = () => apiRequest<Comfort>("/wear/comfort");

/** 今天的平均气温，取不到就返回 undefined（体感校准需要温度，但记录穿着不应因此失败）。 */
export async function todayTemperature(): Promise<number | undefined> {
  try {
    const weather: Weather = await getForecast("today");
    if (weather.tempMin != null && weather.tempMax != null) return Math.round((weather.tempMin + weather.tempMax) / 2);
  } catch { /* 没有天气也可以记录 */ }
  return undefined;
}

export const listPlans = (from?: string, to?: string) => {
  const query = [from ? `from=${from}` : "", to ? `to=${to}` : ""].filter(Boolean).join("&");
  return apiRequest<Plan[]>(`/plans${query ? `?${query}` : ""}`);
};
export const createPlan = (data: { date: string; title: string; sceneCode?: string }) => apiRequest<Plan>("/plans", { method: "POST", data });
export const removePlan = (id: number) => apiRequest<{ id: number; deleted: boolean }>(`/plans/${id}`, { method: "DELETE" });
