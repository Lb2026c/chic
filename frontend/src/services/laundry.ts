import { apiRequest } from "./http";

export interface LaundryDue { id: number; name: string; colorName: string | null; wears: number; washAfter: number; thumbUrl: string | null; imageUrl: string | null }
export const getLaundry = () => apiRequest<{ items: LaundryDue[] }>("/insights/laundry");
