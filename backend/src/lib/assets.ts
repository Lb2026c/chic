import { and, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { uploadAsset } from "../db/schema.js";
import { badRequest, notFound } from "./errors.js";

export const assetUrl = (id: string) => `/api/v1/assets/${id}`;

function assetIdFromUrl(url: string): string | undefined {
  const uuidOnly = /^\/api\/v1\/assets\/([0-9a-f-]{36})$/.exec(url);
  if (uuidOnly) return uuidOnly[1];
  const legacyOwnerPath = /^\/api\/v1\/assets\/[^/]+\/([0-9a-f-]{36})$/.exec(url);
  return legacyOwnerPath?.[1];
}

export function assertOwnedImage(userId: string, url: string): void {
  const id = assetIdFromUrl(url);
  if (!id) throw badRequest("图片必须使用本人上传后返回的资产地址");
  const asset = db.select().from(uploadAsset).where(and(eq(uploadAsset.id, id), eq(uploadAsset.userId, userId))).get();
  if (!asset) throw notFound("图片不存在");
}
