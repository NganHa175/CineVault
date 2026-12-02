import { PREMIUM_PRICE } from "@/mocks/pricing";

/** Gia Premium duy nhat (VND / thang). TODO.API: GET /subscription/price */
export async function getPremiumPrice(): Promise<number> {
  return PREMIUM_PRICE;
}