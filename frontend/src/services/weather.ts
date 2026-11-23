import type { Weather } from "../types/api";
import { apiRequest } from "./http";
export const getForecast = (day: "today" | "tomorrow" = "tomorrow") => apiRequest<Weather>(`/weather/forecast?day=${day}`);
