import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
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
    // 待洗 / 收纳中：暂时不参与推荐，但仍在衣橱里
    laundry: integer("laundry", { mode: "boolean" }).notNull().default(false),
    stored: integer("stored", { mode: "boolean" }).notNull().default(false),
    // 不对共享衣橱的人显示：对方看不到这件，也读不到它的照片
    shareHidden: integer("share_hidden", { mode: "boolean" }).notNull().default(false),
    // 上次洗完之后穿了几次（点“洗好了”清零），用来提醒该洗了
    wearsSinceWash: integer("wears_since_wash").notNull().default(0),
    status: integer("status").notNull().default(1),
    ...timestamps,
  },
  (t) => [
    index("idx_clothing_user_category").on(t.userId, t.category),
    index("idx_clothing_user_status_category").on(t.userId, t.status, t.category),
    index("idx_clothing_user_status_created").on(t.userId, t.status, t.createdAt),
  ],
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
}, (t) => [index("idx_outfit_user").on(t.userId, t.id)]);

// 搭配里每件单品一行：位置 + 保存时的单品快照。
// outfit.item_ids（JSON）仍保留并在同一事务里同步写入，用于保持显示顺序和兼容旧数据；
// 「某件衣物出现在哪些搭配」「衣物是否被引用」以这张表为准（item_id 有索引）。
export interface ItemSnapshot {
  category: string; subCategory: string | null; colorName: string | null; colorHex: string | null;
  material: string | null; brand: string | null; imageUrl: string | null; thumbUrl: string | null;
}
export const outfitItem = sqliteTable("outfit_item", {
  outfitId: integer("outfit_id").notNull().references(() => outfit.id, { onDelete: "cascade" }),
  itemId: integer("item_id").notNull().references(() => clothingItem.id),
  position: integer("position").notNull().default(0),
  snapshot: text("snapshot", { mode: "json" }).$type<ItemSnapshot>().notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  primaryKey({ columns: [t.outfitId, t.itemId] }),
  index("idx_outfit_item_item").on(t.itemId),
]);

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
// 穿着记录：「今天穿了这套」+ 事后的冷热反馈，用来校准个人体感、统计哪些衣物久未穿。
export const wearLog = sqliteTable("wear_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  wearDate: text("wear_date").notNull(),
  itemIds: text("item_ids", { mode: "json" }).$type<number[]>().notNull().default(sql`'[]'`),
  outfitId: integer("outfit_id").references(() => outfit.id, { onDelete: "set null" }),
  sceneCode: text("scene_code"),
  temperature: real("temperature"),
  feel: integer("feel"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("idx_wear_user_date").on(t.userId, t.wearDate)]);

// 日程：某一天有什么场合，首页会在前一天提醒。
export const plan = sqliteTable("plan", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  planDate: text("plan_date").notNull(),
  title: text("title").notNull(),
  sceneCode: text("scene_code"),
  note: text("note"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("idx_plan_user_date").on(t.userId, t.planDate)]);

// 共享衣橱：owner 生成邀请码，viewer 输入后可只读查看并给出搭配建议。
export const wardrobeShare = sqliteTable("wardrobe_share", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  viewerId: text("viewer_id").references(() => user.id, { onDelete: "cascade" }),
  code: text("code").notNull().unique(),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("idx_share_owner").on(t.ownerId), index("idx_share_viewer").on(t.viewerId)]);

export const shareSuggestion = sqliteTable("share_suggestion", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  shareId: integer("share_id").notNull().references(() => wardrobeShare.id, { onDelete: "cascade" }),
  fromUserId: text("from_user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  toUserId: text("to_user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  itemIds: text("item_ids", { mode: "json" }).$type<number[]>().notNull().default(sql`'[]'`),
  message: text("message"),
  status: integer("status").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("idx_suggestion_to").on(t.toUserId, t.status), index("idx_suggestion_share").on(t.shareId)]);

// 开局三问：常去的场合、偏爱的风格、不想穿的颜色。指南和补衣建议会参考它。
export const userPref = sqliteTable("user_pref", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  scenes: text("scenes", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  styles: text("styles", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  avoidColors: text("avoid_colors", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
  // 穿搭类型：female 女装、male 男装、any 都可以。指南会据此去掉不适合的公式
  gender: text("gender").notNull().default("any"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 早晨提醒（微信订阅消息）。每授权一次只能发一条，quota 是还能发几条。
export const reminder = sqliteTable("reminder", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  remindAt: text("remind_at").notNull().default("07:30"),
  quota: integer("quota").notNull().default(0),
  lastSent: text("last_sent"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});


// 屏蔽：blocker 不想再和 blocked 有共享往来。双向生效：任何一方屏蔽了对方，都不能再加入、不能发建议。
export const userBlock = sqliteTable("user_block", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  blockerId: text("blocker_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  blockedId: text("blocked_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [uniqueIndex("uq_user_block").on(t.blockerId, t.blockedId), index("idx_user_block_blocked").on(t.blockedId)]);

// 举报：留给人工处理的记录。被举报的人注销账号后记录仍保留（所以 target_user_id 不设外键），按保留期限定期清理。
export const report = sqliteTable("report", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  reporterId: text("reporter_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  targetUserId: text("target_user_id").notNull(),
  kind: text("kind").notNull(),
  refId: integer("ref_id"),
  reason: text("reason").notNull(),
  detail: text("detail"),
  snapshot: text("snapshot", { mode: "json" }).$type<Record<string, unknown>>(),
  status: integer("status").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("idx_report_created").on(t.createdAt), index("idx_report_reporter").on(t.reporterId, t.createdAt)]);
