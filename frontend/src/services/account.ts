import { apiRequest } from "./http";

export const DELETE_CONFIRM_TEXT = "删除账号";
/** 本人的全部数据（衣物、搭配、穿着记录、日程、偏好），图片只有地址 */
export const exportMyData = () => apiRequest<Record<string, unknown> & { counts: { items: number; outfits: number; wearLogs: number; plans: number } }>("/account/export");
export const deleteMyAccount = () => apiRequest<{ deleted: boolean; files: number; filesFailed: number }>("/account", { method: "DELETE", data: { confirm: DELETE_CONFIRM_TEXT } });
/** 退出其他设备：只留下当前这个登录，返回被退出的个数 */
export const logoutOtherDevices = () => apiRequest<{ revoked: number }>("/account/sessions/others", { method: "DELETE" });
