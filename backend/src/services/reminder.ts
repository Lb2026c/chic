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

/** 早晨提醒还缺哪几项配置（环境变量名）。空数组 = 都配好了。用来在启动时说清楚“为什么没启动”。 */
export function reminderGaps(config: { appid?: string; secret?: string; templateId?: string }): string[] {
  const gaps: string[] = [];
  if (!config.appid?.trim()) gaps.push("WECHAT_APPID");
  if (!config.secret?.trim()) gaps.push("WECHAT_APPSECRET");
  if (!config.templateId?.trim()) gaps.push("WECHAT_REMINDER_TEMPLATE_ID");
  return gaps;
}

export const clip = (text: string, max = 20) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export interface ReminderFields { weather?: string; advice?: string; date?: string; tip?: string }
export interface DayWeather { text: string | null; tempMin: number | null; tempMax: number | null; precipMm?: number | null }

const average = (day: DayWeather) => (day.tempMin != null && day.tempMax != null ? (day.tempMin + day.tempMax) / 2 : null);
/** 今天值得提醒的几件事，最重要的在前：下雨雪、明天明显降温或升温、早晚温差大 */
export function reminderTips(today: DayWeather, tomorrow?: DayWeather | null): string[] {
  const tips: string[] = [];
  const text = today.text ?? "";
  if (/雪/.test(text) && !/雨/.test(text)) tips.push("有雪，注意防滑");
  else if ((today.precipMm ?? 0) > 0.5 || /雨|雪/.test(text)) tips.push("带伞");
  const now = average(today);
  const next = tomorrow ? average(tomorrow) : null;
  if (now !== null && next !== null) {
    if (next - now <= -6) tips.push("明天降温");
    else if (next - now >= 6) tips.push("明天升温");
  }
  if (today.tempMin != null && today.tempMax != null && today.tempMax - today.tempMin >= 10) tips.push("早晚温差大，带件外套");
  return tips;
}

export function composeReminder(args: {
  weather: DayWeather;
  formula: GuideFormula | null; fields: ReminderFields; today: string; tips?: readonly string[];
}): Record<string, { value: string }> {
  const { weather, formula, fields, today } = args;
  const tips = args.tips ?? [];
  const range = weather.tempMin != null && weather.tempMax != null ? `${Math.round(weather.tempMin)}~${Math.round(weather.tempMax)}°` : "";
  // 模板里有“小提示”字段就单独放；没有的话，把最重要的一条并进天气那一行
  const weatherText = clip([weather.text ?? "", range, fields.tip ? "" : tips[0] ?? ""].filter(Boolean).join(" ") || "今天");
  const adviceText = formula
    ? clip(formula.slots.map((slot) => (slot.item ? slot.item.name : slot.label)).join(" + "))
    : "打开看看今天穿什么";
  const [year, month, day] = today.split("-").map(Number);
  const out: Record<string, { value: string }> = {};
  if (fields.weather) out[fields.weather] = { value: weatherText };
  if (fields.advice) out[fields.advice] = { value: adviceText };
  if (fields.date) out[fields.date] = { value: `${year}年${month}月${day}日` };
  if (fields.tip) out[fields.tip] = { value: clip(tips.join("，") || "祝你今天顺利") };
  return out;
}
