import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { clothingItem, outfit, outfitItem, plan, reminder, uploadAsset, user, userPref, wearLog } from "../db/schema.js";
import { removeAssetFiles } from "./assets.js";

/**
 * 导出本人的全部数据。只包含本人名下的内容，不含别人的衣橱和别人发来的建议；图片只给地址，不含图片文件本身。
 * 不含密码哈希、令牌和任何微信凭证。
 */
function omit<T extends object>(row: T, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
}

export function exportUserData(userId: string, now: Date = new Date()) {
  const self = db.select({ id: user.id, name: user.name, isAnonymous: user.isAnonymous, createdAt: user.createdAt }).from(user).where(eq(user.id, userId)).get();
  const items = db.select().from(clothingItem).where(eq(clothingItem.userId, userId)).all().map((row) => omit(row, ["userId", "aiTags"]));
  const outfits = db.select().from(outfit).where(eq(outfit.userId, userId)).all().map((row) => {
    const pieces = db.select({ itemId: outfitItem.itemId, position: outfitItem.position, snapshot: outfitItem.snapshot }).from(outfitItem).where(eq(outfitItem.outfitId, row.id)).all();
    return { ...omit(row, ["userId"]), items: pieces };
  });
  const wear = db.select().from(wearLog).where(eq(wearLog.userId, userId)).all().map((row) => omit(row, ["userId"]));
  const plans = db.select().from(plan).where(eq(plan.userId, userId)).all().map((row) => omit(row, ["userId"]));
  const prefs = db.select().from(userPref).where(eq(userPref.userId, userId)).get();
  const remind = db.select().from(reminder).where(eq(reminder.userId, userId)).get();
  return {
    exportedAt: now.toISOString(),
    note: "这是你在「一橱晴好」里的全部个人数据。图片只列出地址，不含图片文件。",
    user: self ?? null,
    counts: { items: items.length, outfits: outfits.length, wearLogs: wear.length, plans: plans.length },
    preferences: prefs ? { scenes: prefs.scenes, styles: prefs.styles, avoidColors: prefs.avoidColors, gender: prefs.gender } : null,
    reminder: remind ? { enabled: remind.enabled, time: remind.remindAt } : null,
    clothingItems: items, outfits, wearLogs: wear, plans,
  };
}

/**
 * 永久删除账号和名下的全部数据。数据库里的关联表都是级联删除，这里先取出图片文件名，
 * 数据库删除成功后再删文件（文件删不掉不会让账号删除失败，只记数量）。
 */
export async function deleteUserAccount(userId: string): Promise<{ deleted: boolean; files: number; filesFailed: number }> {
  const files = db.select({ fileName: uploadAsset.fileName }).from(uploadAsset).where(eq(uploadAsset.userId, userId)).all().map((row) => row.fileName);
  const removed = db.delete(user).where(eq(user.id, userId)).returning({ id: user.id }).all().length;
  if (!removed) return { deleted: false, files: 0, filesFailed: 0 };
  let failed = 0;
  for (const fileName of files) {
    try { await removeAssetFiles(fileName); } catch { failed++; }
  }
  return { deleted: true, files: files.length, filesFailed: failed };
}
