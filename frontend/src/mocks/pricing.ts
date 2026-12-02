// --- Pricing: preset gia mac dinh + gia Premium (mock) ---
// Spec muc 19: he thong chi cho toi da 2 preset gia mac dinh dang active.
import type { PricePreset } from "@/types";

/** Gia Premium duy nhat (VND / thang) - spec muc 5.7 */
export const PREMIUM_PRICE = 99000; // VND / month

export const MOCK_PRICE_PRESETS: PricePreset[] = [
  { id: "pp1", name: "Default Price 1", amount: 3000, isActive: true },
  { id: "pp2", name: "Default Price 2", amount: 7000, isActive: true },
];