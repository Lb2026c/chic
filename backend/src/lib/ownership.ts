import { and, eq, inArray } from "drizzle-orm";
import { db } from "../db/index.js";
import { clothingItem, scene } from "../db/schema.js";
import { notFound } from "./errors.js";
import { assertOwnedImage } from "./assets.js";

export async function assertOwnedActiveItems(userId: string, itemIds: number[]): Promise<void> {
  const rows = await db
    .select({ id: clothingItem.id })
    .from(clothingItem)
    .where(
      and(
        eq(clothingItem.userId, userId),
        eq(clothingItem.status, 1),
        inArray(clothingItem.id, itemIds),
      ),
    );
  if (rows.length !== itemIds.length) throw notFound("衣物不存在");
}

export async function assertActiveScene(sceneId: number): Promise<void> {
  const row = await db
    .select({ id: scene.id })
    .from(scene)
    .where(and(eq(scene.id, sceneId), eq(scene.status, 1)))
    .get();
  if (!row) throw notFound("场景不存在");
}

export function validateOwnedImage(userId: string, url: string | null | undefined): void {
  if (url) assertOwnedImage(userId, url);
}
