import type { Scene } from "../types/api";
import { apiRequest } from "./http";
export const listScenes = () => apiRequest<Scene[]>("/scenes");
export const getScene = (code: string) => apiRequest<Scene>(`/scenes/${encodeURIComponent(code)}`);
