import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { account, clothingItem, reminder, scene } from "../db/schema.js";
import { readPrefs } from "../routes/guide.js";
import { buildGuide, type GuideFormula, type GuideItem } from "../services/guide.js";
import { addDays, dateInShanghai } from "../services/insights.js";
import { composeReminder, isDue, reminderTips, type ReminderFields } from "../services/reminder.js";
import type { WeatherForecast } from "../services/weather.js";
import { NO_QUOTA_CODES, WechatError, type SubscribeMessage } from "../services/wechat.js";
import { userComfort } from "./comfort.js";

export interface ReminderDeps {
  now?: number;
  templateId: string;
  fields: ReminderFields;
  // day 不传就是今天；明天的预报只用来提醒“明天降温”，拿不到就算了
  forecast: (day?: "today" | "tomorrow") => Promise<WeatherForecast>;
  send: (message: SubscribeMessage) => Promise<void>;
}
export interface ReminderResult { sent: number; failed: number; skipped: number }

function suggestFor(owner: string, temperature: number): GuideFormula | null {
  const prefs = readPrefs(owner);
  const code = prefs.scenes[0] ?? "daily_commute";
  const target = db.select().from(scene).where(and(eq(scene.code, code), eq(scene.status, 1))).get()
    ?? db.select().from(scene).where(and(eq(scene.code, "daily_commute"), eq(scene.status, 1))).get();
  if (!target) return null;
  const wardrobe: GuideItem[] = db.select().from(clothingItem)
    .where(and(eq(clothingItem.userId, owner), eq(clothingItem.status, 1), eq(clothingItem.laundry, false), eq(clothingItem.stored, false))).all()
    .map((row) => ({
      id: row.id, category: row.category, subCategory: row.subCategory, colorName: row.colorName, colorHex: row.colorHex,
      styleTags: row.styleTags, thumbUrl: row.thumbUrl, imageUrl: row.imageUrl,
    }));
  const guide = buildGuide({
    scene: target, temperature: temperature + userComfort(owner).offset, wardrobe, pieces: [], anchorIds: [],
    prefs: { styles: prefs.styles, avoidColors: prefs.avoidColors, gender: prefs.gender },
  });
  return guide.formulas[0] ?? null;
}

/**
 * 给到点的用户发一条「今天穿什么」。每次授权只能发一条，所以发成功才扣一次额度；
 * 拿不到今天的天气就整批跳过，宁可不发，也不发一条没有依据的建议。
 */
export async function runReminders(deps: ReminderDeps): Promise<ReminderResult> {
  const now = deps.now ?? Date.now();
  const today = dateInShanghai(now);
  const result: ReminderResult = { sent: 0, failed: 0, skipped: 0 };
  const due = db.select().from(reminder).where(and(eq(reminder.enabled, true), gt(reminder.quota, 0))).all().filter((row) => isDue(row, now, today));
  if (!due.length) return result;

  let weather: WeatherForecast | null = null;
  try { weather = await deps.forecast("today"); } catch { weather = null; }
  if (!weather || weather.source === "unavailable" || weather.date !== today || weather.tempMin == null || weather.tempMax == null) {
    result.skipped = due.length;
    return result;
  }
  const average = Math.round((weather.tempMin + weather.tempMax) / 2);
  let tomorrow: WeatherForecast | null = null;
  try {
    const next = await deps.forecast("tomorrow");
    if (next.source !== "unavailable" && next.date === addDays(today, 1) && next.tempMin != null && next.tempMax != null) tomorrow = next;
  } catch { tomorrow = null; }
  const tips = reminderTips(weather, tomorrow);

  for (const row of due) {
    const identity = db.select({ openid: account.accountId }).from(account).where(and(eq(account.userId, row.userId), eq(account.providerId, "wechat"))).get();
    if (!identity) { result.skipped++; continue; }
    try {
      await deps.send({
        openid: identity.openid, templateId: deps.templateId, page: "pages/guide/index",
        data: composeReminder({ weather, formula: suggestFor(row.userId, average), fields: deps.fields, today, tips }),
      });
      db.update(reminder).set({ quota: sql`max(${reminder.quota} - 1, 0)`, lastSent: today, updatedAt: new Date(now) }).where(eq(reminder.userId, row.userId)).run();
      result.sent++;
    } catch (error) {
      result.failed++;
      if (error instanceof WechatError && error.errcode !== undefined && NO_QUOTA_CODES.includes(error.errcode)) {
        db.update(reminder).set({ quota: 0, updatedAt: new Date(now) }).where(eq(reminder.userId, row.userId)).run();
      } else {
        console.error(`早晨提醒发送失败：${error instanceof WechatError ? error.message : "未知错误"}`);
      }
    }
  }
  return result;
}
