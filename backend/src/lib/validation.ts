import { z } from "zod";

export const clothingCategories = [
  "top",
  "bottom",
  "dress",
  "outerwear",
  "shoes",
  "bag",
  "accessory",
] as const;

export const seasons = ["spring", "summer", "autumn", "winter"] as const;

const assetPath = z
  .string()
  .regex(/^\/api\/v1\/assets\/[A-Za-z0-9_-]{8,128}$/, "必须是本人已上传的资产路径");

const optionalNullableString = (max: number) => z.string().trim().min(1).max(max).nullable().optional();

export const clothingFields = {
  category: z.enum(clothingCategories),
  subCategory: optionalNullableString(64),
  colorName: optionalNullableString(32),
  colorHex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "颜色值必须是六位十六进制")
    .nullable()
    .optional(),
  material: optionalNullableString(64),
  seasons: z.array(z.enum(seasons)).max(4).refine((items) => new Set(items).size === items.length, "季节不能重复").optional(),
  styleTags: z
    .array(z.string().trim().min(1).max(32))
    .max(12)
    .refine((items) => new Set(items).size === items.length, "风格标签不能重复")
    .optional(),
  brand: optionalNullableString(64),
  purchasePrice: z.number().finite().min(0).max(1_000_000).nullable().optional(),
  purchaseDate: z.string().trim().max(32).nullable().optional(),
  imageUrl: assetPath.nullable().optional(),
};

export const clothingCreateSchema = z.object(clothingFields).strict();
export const clothingUpdateSchema = z
  .object(clothingFields)
  .strict()
  .refine((value) => Object.keys(value).length > 0, "至少提供一个可修改字段");

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const assetPathSchema = assetPath;

export function pageResult<T>(items: T[], page: number, pageSize: number, total: number) {
  return {
    items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}
