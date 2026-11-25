// 早晨提醒的纯逻辑：谁该收到、消息写什么。不依赖 env / db。
import type { GuideFormula } from "./guide.js";

const shanghaiParts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export function timeInShanghai(now: number): string {
  const parts = shanghaiParts.formatToParts(now);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${pick("hour")}:${pick("minute")}`;
}
const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));

export const REMIND_TIME = /^(0[5-9]|10|11):[0-5]\d$/;
/** 到点之后 3 小时内都算「该发」，这样服务偶尔重启或微信接口抖一下，后面还能补发；过了就不发了，早晨提醒中午才来没意义。 */
const WINDOW_MINUTES = 180;

export interface ReminderState { enabled: boolean; remindAt: string; quota: number; lastSent: string | null }
export function isDue(row: ReminderState, now: number, today: string): boolean {
  if (!row.enabled || row.quota <= 0 || row.lastSent === today) return false;
  const gap = minutes(timeInShanghai(now)) - minutes(row.remindAt);
  return gap >= 0 && gap <= WINDOW_MINUTES;
}

export const clip = (text: string, max = 20) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export interface ReminderFields { weather?: string; advice?: string; date?: string }
export function composeReminder(args: {
  weather: { text: string | null; tempMin: number | null; tempMax: number | null };
  formula: GuideFormula | null; fields: ReminderFields; today: string;
}): Record<string, { value: string }> {
  const { weather, formula, fields, today } = args;
  const range = weather.tempMin != null && weather.tempMax != null ? `${Math.round(weather.tempMin)}~${Math.round(weather.tempMax)}°` : "";
  const weatherText = clip([weather.text ?? "", range].filter(Boolean).join(" ") || "今天");
  const adviceText = formula
    ? clip(formula.slots.map((slot) => (slot.item ? slot.item.name : slot.label)).join(" + "))
    : "打开看看今天穿什么";
  const [year, month, day] = today.split("-").map(Number);
  const out: Record<string, { value: string }> = {};
  if (fields.weather) out[fields.weather] = { value: weatherText };
  if (fields.advice) out[fields.advice] = { value: adviceText };
  if (fields.date) out[fields.date] = { value: `${year}年${month}月${day}日` };
  return out;
}
