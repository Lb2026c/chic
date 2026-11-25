import { apiRequest } from "./http";

export interface ReminderState { configured: boolean; templateId: string; bound: boolean; enabled: boolean; time: string; quota: number; lastSent: string | null }
export const getReminder = () => apiRequest<ReminderState>("/reminder");
export const saveReminder = (data: { enabled: boolean; time?: string }) => apiRequest<ReminderState>("/reminder", { method: "PUT", data });
export const reportGranted = () => apiRequest<ReminderState>("/reminder/granted", { method: "POST", data: {} });

/** 弹出微信的订阅授权窗口。用户点了「允许」返回 true。只能在点击事件里调用。 */
export function requestSubscribe(templateId: string): Promise<boolean> {
  return new Promise((resolve) => {
    // #ifdef MP-WEIXIN
    (uni as unknown as { requestSubscribeMessage: (options: Record<string, unknown>) => void }).requestSubscribeMessage({
      tmplIds: [templateId],
      success: (result: Record<string, string>) => resolve(result[templateId] === "accept"),
      fail: () => resolve(false),
    });
    return;
    // #endif
    // eslint-disable-next-line no-unreachable
    resolve(false);
  });
}
