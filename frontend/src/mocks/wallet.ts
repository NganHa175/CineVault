// --- Wallet: lich su giao dich (mock) ---
import type { WalletTransaction } from "@/types";

export const MOCK_TRANSACTIONS: WalletTransaction[] = [
  { id: "tx1", userId: "u1", type: "TOP_UP", status: "COMPLETED", amount: 50000, balanceBefore: 2000, balanceAfter: 52000, createdAt: "2026-09-10T14:30:00Z" },
  { id: "tx2", userId: "u1", type: "MOVIE_UNLOCK", status: "COMPLETED", amount: -3000, balanceBefore: 55000, balanceAfter: 52000, relatedContentId: "m3", relatedContentType: "MOVIE", relatedContentTitle: "The Dark Knight", purchasedDurationHours: 48, createdAt: "2026-09-11T09:15:00Z" },
  { id: "tx3", userId: "u1", type: "EPISODE_UNLOCK", status: "COMPLETED", amount: -3000, balanceBefore: 52000, balanceAfter: 49000, relatedContentId: "ep4", relatedContentType: "EPISODE", relatedContentTitle: "MADMAX (Stranger Things S2E1)", purchasedDurationHours: 24, createdAt: "2026-09-11T20:00:00Z" },
  { id: "tx4", userId: "u2", type: "TOP_UP", status: "COMPLETED", amount: 100000, balanceBefore: 20000, balanceAfter: 120000, createdAt: "2026-08-28T11:00:00Z" },
  { id: "tx5", userId: "u2", type: "SUBSCRIPTION_PAYMENT", status: "COMPLETED", amount: -99000, balanceBefore: 120000, balanceAfter: 21000, createdAt: "2026-08-31T10:00:00Z" },
  { id: "tx6", userId: "u1", type: "MOVIE_UNLOCK", status: "FAILED", amount: -7000, balanceBefore: 3000, balanceAfter: 3000, relatedContentId: "m17", relatedContentType: "MOVIE", relatedContentTitle: "Avatar: The Way of Water", purchasedDurationHours: 72, createdAt: "2026-09-12T08:30:00Z" },
  { id: "tx7", userId: "u4", type: "ADMIN_ADJUSTMENT", status: "COMPLETED", amount: 5000, balanceBefore: 0, balanceAfter: 5000, reason: "Compensation for service disruption", createdAt: "2026-09-05T15:00:00Z" },
  { id: "tx8", userId: "u1", type: "TOP_UP", status: "COMPLETED", amount: 20000, balanceBefore: 0, balanceAfter: 20000, createdAt: "2026-09-01T12:00:00Z" },
];