import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth-schema.js";

export * from "./auth-schema.js";

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date()),
};

export const scene = sqliteTable("scene", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  formality: integer("formality").notNull(),
  description: text("description"),
  taboos: text("taboos", { mode: "json" }).$type<unknown[]>().default(sql`'[]'`),
  palette: text("palette", { mode: "json" }).$type<string[]>().default(sql`'[]'`),
  requiredItems: text("required_items", { mode: "json" }).$type<string[]>().default(sql`'[]'`),
  forbiddenItems: text("forbidden_items", { mode: "json" }).$type<string[]>().default(sql`'[]'`),
  questions: text("questions", { mode: "json" }).$type<unknown[]>().default(sql`'[]'`),
  weightConfig: text("weight_config", { mode: "json" }).$type<Record<string, number>>(),
  bundleCode: text("bundle_code"),
  sourceRef: text("source_ref"),
  status: integer("status").notNull().default(1),
  sort: integer("sort").notNull().default(0),
  ...timestamps,
});

export const clothingItem = sqliteTable(
  "clothing_item",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    subCategory: text("sub_category"),
    colorName: text("color_name"),
    colorHex: text("color_hex"),
    material: text("material"),
    seasons: text("seasons", { mode: "json" }).$type<string[]>().default(sql`'[]'`),
    styleTags: text("style_tags", { mode: "json" }).$type<string[]>().default(sql`'[]'`),
    brand: text("brand"),
    purchasePrice: real("purchase_price"),
    purchaseDate: text("purchase_date"),
    wearCount: integer("wear_count").notNull().default(0),
    imageUrl: text("image_url"),
    thumbUrl: text("thumb_url"),
    cutoutUrl: text("cutout_url"),
    maskUrl: text("mask_url"),
    aiTags: text("ai_tags", { mode: "json" }).$type<Record<string, unknown>>(),
    tryonReady: integer("tryon_ready", { mode: "boolean" }).notNull().default(false),
    status: integer("status").notNull().default(1),
    ...timestamps,
  },
  (t) => [index("idx_clothing_user_category").on(t.userId, t.category)],
);

export const outfit = sqliteTable("outfit", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text("name"),
  sceneId: integer("scene_id").references(() => scene.id),
  itemIds: text("item_ids", { mode: "json" }).$type<number[]>().default(sql`'[]'`),
  coverUrl: text("cover_url"),
  source: integer("source").notNull().default(1),
  visibility: integer("visibility").notNull().default(1),
  ...timestamps,
});

export const uploadAsset = sqliteTable("upload_asset", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  fileName: text("file_name").notNull().unique(),
  mimeType: text("mime_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  ...timestamps,
}, (t) => [index("idx_asset_user_created").on(t.userId, t.createdAt)]);

export const outfitScore = sqliteTable(
  "outfit_score",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    outfitId: integer("outfit_id").references(() => outfit.id),
    tryOnResultId: integer("try_on_result_id"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sceneId: integer("scene_id").references(() => scene.id),
    scoreType: integer("score_type").notNull().default(1),
    source: integer("source").notNull().default(1),
    imageHash: text("image_hash"),
    totalScore: integer("total_score"),
    grade: text("grade"),
    dimensionScores: text("dimension_scores", { mode: "json" }).$type<Record<string, unknown>>(),
    suggestions: text("suggestions", { mode: "json" }).$type<unknown[]>().default(sql`'[]'`),
    tabooHits: text("taboo_hits", { mode: "json" }).$type<unknown[]>().default(sql`'[]'`),
    confidence: real("confidence"),
    modelVersion: text("model_version"),
    appealStatus: integer("appeal_status").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("idx_score_user_created").on(t.userId, t.createdAt)],
);