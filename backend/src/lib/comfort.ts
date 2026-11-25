import { desc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { wearLog } from "../db/schema.js";
import { comfortOffset } from "../services/insights.js";

/** 读取该用户最近的冷热反馈，算出体感偏移。没有足够记录时偏移为 0。 */
export function userComfort(userId: string): { offset: number; samples: number } {
  const rows = db.select({ feel: wearLog.feel, temperature: wearLog.temperature }).from(wearLog)
    .where(eq(wearLog.userId, userId)).orderBy(desc(wearLog.wearDate), desc(wearLog.id)).limit(60).all();
  return comfortOffset(rows);
}
