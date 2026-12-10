import { apiClient } from "./apiClient";
import type { WalletTransaction } from "@/types";

export interface PremiumPlanDTO {
  id: string;
  name: string;
  price: number;
  durationDays: number;
}

export async function getPremiumPlans(): Promise<PremiumPlanDTO[]> {
  const { data } = await apiClient.get<{ plans: PremiumPlanDTO[] }>(
    "/premium/plans",
  );
  return data.plans;
}

export async function subscribePremiumApi(planId: string): Promise<{
  balance: number;
  subscription: {
    status: "ACTIVE";
    startDate: string;
    expirationDate: string;
  };
  transaction: WalletTransaction;
}> {
  const { data } = await apiClient.post("/premium/subscribe", { planId });
  return data;
}
