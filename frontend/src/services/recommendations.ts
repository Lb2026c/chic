import type { RecommendationReplacement, RecommendationResult } from "../types/api";
import { apiRequest } from "./http";
export const createRecommendations = (sceneCode: string, temperature?: number, answers: Record<string, string> = {}, replacement?: RecommendationReplacement) =>
  apiRequest<RecommendationResult>("/recommendations", { method: "POST", data: { sceneCode, ...(temperature === undefined ? {} : { temperature }), answers, ...(replacement ? { replacement } : {}) } });
