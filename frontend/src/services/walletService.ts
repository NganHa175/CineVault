import { apiClient } from "./apiClient";
import type { WalletTransaction } from "@/types";

export interface WalletOverviewResponse {
  balance: number;
  recentTransactions: WalletTransaction[];
}

export async function getWalletOverview(): Promise<WalletOverviewResponse> {
  const { data } = await apiClient.get<WalletOverviewResponse>("/wallet");
  return data;
}

export async function getTransactions(type?: string): Promise<WalletTransaction[]> {
  const { data } = await apiClient.get<{
    transactions: WalletTransaction[];
    pagination: { total: number; page: number; limit: number };
  }>("/wallet/transactions", {
    params: { limit: 100, ...(type ? { type } : {}) },
  });
  return data.transactions;
}

export async function topUpWalletApi(
  amount: number,
): Promise<{ balance: number; transaction: WalletTransaction }> {
  const { data } = await apiClient.post<{
    message: string;
    balance: number;
    transaction: WalletTransaction;
  }>("/wallet/topup", { amount });
  return data;
}
