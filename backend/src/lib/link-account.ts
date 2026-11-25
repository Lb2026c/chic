import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import * as schema from "../db/schema.js";

/**
 * 把一个账号（通常是游客）的数据整体迁移给另一个账号。
 * 外键是级联删除：这里漏迁的表，旧账号被删除时数据会跟着丢。新增带 user_id 的表要同步加到这里。
 * （reminder 只会属于微信登录的账号，游客不会有，所以不用迁。）
 */
export function moveUserData(previousId: string, nextId: string): void {
  if (previousId === nextId) return;
  db.transaction((tx) => {
    const to = { userId: nextId };
    tx.update(schema.clothingItem).set(to).where(eq(schema.clothingItem.userId, previousId)).run();
    tx.update(schema.outfit).set(to).where(eq(schema.outfit.userId, previousId)).run();
    tx.update(schema.outfitScore).set(to).where(eq(schema.outfitScore.userId, previousId)).run();
    tx.update(schema.uploadAsset).set(to).where(eq(schema.uploadAsset.userId, previousId)).run();
    tx.update(schema.wearLog).set(to).where(eq(schema.wearLog.userId, previousId)).run();
    tx.update(schema.plan).set(to).where(eq(schema.plan.userId, previousId)).run();
    // 共享衣橱和搭配建议：游客可能是邀请方、被邀请方、发送方或接收方
    tx.update(schema.wardrobeShare).set({ ownerId: nextId }).where(eq(schema.wardrobeShare.ownerId, previousId)).run();
    tx.update(schema.wardrobeShare).set({ viewerId: nextId }).where(eq(schema.wardrobeShare.viewerId, previousId)).run();
    tx.update(schema.shareSuggestion).set({ fromUserId: nextId }).where(eq(schema.shareSuggestion.fromUserId, previousId)).run();
    tx.update(schema.shareSuggestion).set({ toUserId: nextId }).where(eq(schema.shareSuggestion.toUserId, previousId)).run();
    // 偏好以 user_id 为主键：目标账号已设置过偏好时保留它的，游客的丢弃
    if (tx.select({ id: schema.userPref.userId }).from(schema.userPref).where(eq(schema.userPref.userId, nextId)).get()) {
      tx.delete(schema.userPref).where(eq(schema.userPref.userId, previousId)).run();
    } else {
      tx.update(schema.userPref).set(to).where(eq(schema.userPref.userId, previousId)).run();
    }
  });
}
