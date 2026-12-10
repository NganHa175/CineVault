import { apiClient } from "./apiClient";
import type { ContentAccess, WalletTransaction } from "@/types";

export interface UnlockApiResponse {
  balance: number;
  pricePaid: number;
  contentTitle: string;
  durationHours: number;
  expiresAt: string;
  transaction: WalletTransaction;
}

interface LibraryItem {
  contentId: string;
  contentType: "MOVIE" | "EPISODE";
  title: string;
  posterUrl: string;
  expiresAt: string;
  pricePaid: number;
  durationHours: number;
}

export async function getAccessList(userId: string): Promise<ContentAccess[]> {
  const { data } = await apiClient.get<{ items: LibraryItem[] }>("/purchases");
  return data.items.map((item) => ({
    contentId: item.contentId,
    contentType: item.contentType,
    userId,
    purchasedAt: new Date(
      new Date(item.expiresAt).getTime() - item.durationHours * 3600 * 1000,
    ).toISOString(),
    expiresAt: item.expiresAt,
    pricePaid: item.pricePaid,
    durationHours: item.durationHours,
  }));
}

export async function unlockContentApi(
  contentId: string,
  contentType: "MOVIE" | "EPISODE",
): Promise<UnlockApiResponse> {
  const { data } = await apiClient.post<UnlockApiResponse>(
    "/purchases/unlock",
    { contentId, contentType },
  );
  return data;
}
