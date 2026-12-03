import { eq, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { clothingItem, outfit, uploadAsset, wearLog } from "../db/schema.js";
import { env } from "../env.js";
import { AppError, ErrorCode } from "./errors.js";

// 每个账号的数量和空间上限。放在写入口检查，超了就拒绝并说明怎么腾出空间。
export type QuotaKind = "items" | "outfits" | "assets" | "wear";

export const quotas = {
  items: env.QUOTA_ITEMS, outfits: env.QUOTA_OUTFITS, assets: env.QUOTA_ASSETS, wear: env.QUOTA_WEAR_LOGS, assetKb: env.QUOTA_ASSET_KB,
} as const;

const messages: Record<QuotaKind, (limit: number) => string> = {
  items: (limit) => `衣橱最多放 ${limit} 件（含已归档的）。先把不用的衣物永久删除，再继续添加。`,
  outfits: (limit) => `最多保存 ${limit} 套搭配，请先删掉一些。`,
  assets: (limit) => `照片最多 ${limit} 张，请先删掉不用的衣物或照片。`,
  wear: (limit) => `穿着记录最多 ${limit} 条，请先删掉一些旧记录。`,
};
const exhausted = (message: string) => new AppError(ErrorCode.QUOTA_EXHAUSTED, message, 403);

function used(kind: QuotaKind, owner: string): number {
  const table = kind === "items" ? clothingItem : kind === "outfits" ? outfit : kind === "assets" ? uploadAsset : wearLog;
  return db.select({ n: sql<number>`count(*)` }).from(table).where(eq(table.userId, owner)).get()?.n ?? 0;
}

/** 再加 adding 个会不会超过上限；超了就抛 403（40201）。 */
export function assertRoom(kind: QuotaKind, owner: string, adding = 1): void {
  const limit = quotas[kind];
  if (used(kind, owner) + adding > limit) throw exhausted(messages[kind](limit));
}

/** 照片占用的空间（只算原图，缩略图小得多，不另算） */
export function assertAssetBytes(owner: string, adding: number): void {
  const total = db.select({ n: sql<number>`coalesce(sum(${uploadAsset.byteSize}), 0)` }).from(uploadAsset).where(eq(uploadAsset.userId, owner)).get()?.n ?? 0;
  if (total + adding > quotas.assetKb * 1024) {
    throw exhausted(`照片占用的空间已经满了（上限约 ${Math.max(1, Math.round(quotas.assetKb / 1024))} MB），请先删掉一些照片。`);
  }
}
