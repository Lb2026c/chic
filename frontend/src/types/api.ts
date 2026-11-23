export interface Envelope<T> { code: number; message: string; data: T; traceId: string }
export interface User { id: string; name: string; email?: string | null; image?: string | null; emailVerified?: boolean; isAnonymous: boolean }
export interface SceneQuestion { key: string; text: string; options: string[] }
export interface Scene { id: number; code: string; name: string; category: string; formality: number; description: string | null; questions: SceneQuestion[]; taboos: unknown[]; palette: string[]; requiredItems: string[]; forbiddenItems: string[] }
export interface ClothingItem { id: number; userId: string; category: string; subCategory: string | null; colorName: string | null; colorHex: string | null; material: string | null; seasons: string[]; styleTags: string[]; brand: string | null; imageUrl: string | null; thumbUrl: string | null; status: number }
export interface OutfitSlot { category: string; label: string; itemId: number | null; name?: string; placeholder?: boolean }
export interface RecommendationCheck { ruleId: string; status: "matched" | "unmet" | "unknown"; message: string }
export interface RecommendationAnswer { key: string; value: string; usedForRanking: boolean; reason?: string }
export interface Recommendation { id: string; title: string; source: "wardrobe" | "template"; itemIds: number[]; items: OutfitSlot[]; missingCategories: string[]; reasons: string[]; cautions: string[]; assessment: string; checks?: RecommendationCheck[]; canSave?: boolean; recordedAnswers?: RecommendationAnswer[]; usedAnswers?: RecommendationAnswer[] }
export interface RecommendationResult { scene: Pick<Scene, "id" | "code" | "name">; temperature: number | null; recommendations: Recommendation[]; ruleVersion?: string; ruleSource?: string; searchStatus?: "found" | "no_replacement"; usedAnswers?: RecommendationAnswer[]; recordedAnswers?: RecommendationAnswer[] }
export interface RecommendationReplacement { baseItemIds: number[]; targetItemId: number }
export interface Outfit { id: number; userId: string; name: string | null; sceneId: number | null; itemIds: number[]; coverUrl: string | null; source: number; visibility: number; createdAt: string | number; updatedAt: string | number }
export interface Weather { source: "live" | "stale" | "unavailable"; city: string; location: string; date: string; notice?: string; tempMin: number | null; tempMax: number | null; text: string | null; windScale: number | null; humidity: number | null; uvIndex: number | null; precipMm: number | null; band: { label: string; layers: string; items: string[] } | null; advice: string[]; reason: string }
export interface UploadedAsset { id: string; url: string; mimeType: string; byteSize: number; width: number; height: number }
export interface PageResult<T> { items: T[]; page: number; pageSize: number; total: number }
