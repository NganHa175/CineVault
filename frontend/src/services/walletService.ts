import { apiClient } from "./apiClient";
import type { WalletTransaction } from "@/types";

export interface WalletOverviewResponse {
  balance: number;
  recentTransactions: WalletTransaction[];
  demoTopUpEnabled?: boolean;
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

export interface ZaloPayCreateOrderResponse {
  appTransId: string;
  orderUrl: string;
  zpTransToken?: string;
  qrCode?: string;
  transaction: WalletTransaction;
}

export interface ZaloPayQueryStatusResponse {
  status: "COMPLETED" | "FAILED" | "PENDING";
  appTransId: string;
  returnMessage: string;
  balance: number;
  transaction: WalletTransaction;
  newlyCredited?: boolean;
}

export async function createZaloPayOrderApi(
  amount: number,
): Promise<ZaloPayCreateOrderResponse> {
  const { data } = await apiClient.post<ZaloPayCreateOrderResponse>(
    "/wallet/zalopay/create",
    { amount },
  );
  return data;
}

export async function queryZaloPayOrderApi(
  appTransId: string,
  options?: { cancelIfUnpaid?: boolean },
): Promise<ZaloPayQueryStatusResponse> {
  const { data } = await apiClient.post<ZaloPayQueryStatusResponse>(
    "/wallet/zalopay/query",
    {
      appTransId,
      ...(options?.cancelIfUnpaid ? { cancelIfUnpaid: true } : {}),
    },
  );
  return data;
}

export async function cancelZaloPayOrderApi(
  appTransId: string,
): Promise<ZaloPayQueryStatusResponse> {
  const { data } = await apiClient.post<ZaloPayQueryStatusResponse>(
    "/wallet/zalopay/cancel",
    { appTransId },
  );
  return data;
}
