// WalletService — ví VND: số dư, lịch sử giao dịch, nạp tiền
// Nguyên tắc: chỉ THÊM bản ghi giao dịch, không sửa/xóa (append-only)
import type { WalletTransaction } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { notFound } from "../utils/httpError";
import { lockUserWallet } from "../utils/walletLock";
import {
  ZALOPAY_ORDER_EXPIRE_MS,
  ZaloPayService,
} from "./ZaloPayService";

export interface WalletTxDTO {
  id: string;
  userId: string;
  type: "TOP_UP" | "MOVIE_UNLOCK" | "EPISODE_UNLOCK" | "SUBSCRIPTION_PAYMENT" | "ADMIN_ADJUSTMENT";
  status: "COMPLETED" | "FAILED" | "PENDING";
  amount: number; // dương = cộng ví, âm = trừ ví
  balanceBefore: number;
  balanceAfter: number;
  relatedContentId?: string | undefined;
  relatedContentType?: "MOVIE" | "EPISODE" | undefined;
  relatedContentTitle?: string | undefined;
  purchasedDurationHours?: number | undefined;
  reason?: string | undefined;
  paymentProvider?: string | undefined;
  externalOrderId?: string | undefined;
  gatewayTransId?: string | undefined;
  createdAt: string;
}

// Chuyển bản ghi DB về đúng kiểu FE đang dùng (WalletTransaction trong types/index.ts)
export function mapTxDTO(t: WalletTransaction): WalletTxDTO {
  return {
    id: t.id,
    userId: t.userId,
    type: t.type,
    status: t.status,
    amount: t.amount,
    balanceBefore: t.balanceBefore,
    balanceAfter: t.balanceAfter,
    relatedContentId: t.movieId ?? t.episodeId ?? undefined,
    relatedContentType: t.movieId
      ? ("MOVIE" as const)
      : t.episodeId
        ? ("EPISODE" as const)
        : undefined,
    relatedContentTitle: t.contentTitle ?? undefined,
    purchasedDurationHours: t.durationHours ?? undefined,
    reason: t.reason ?? undefined,
    paymentProvider: t.paymentProvider ?? undefined,
    externalOrderId: t.externalOrderId ?? undefined,
    gatewayTransId: t.gatewayTransId ?? undefined,
    createdAt: t.createdAt.toISOString(),
  };
}

function getExpiredPendingZaloPayIds(rows: WalletTransaction[]): string[] {
  const cutoff = Date.now() - ZALOPAY_ORDER_EXPIRE_MS;
  return rows
    .filter(
      (r) =>
        r.type === "TOP_UP" &&
        r.status === "PENDING" &&
        r.paymentProvider === "ZALOPAY" &&
        Boolean(r.externalOrderId) &&
        r.createdAt.getTime() <= cutoff,
    )
    .map((r) => r.externalOrderId as string);
}

export const WalletService = {
  // GET /api/wallet — số dư + 5 giao dịch gần nhất
  async overview(userId: string) {
    let [user, recent] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { walletBalance: true },
      }),
      prisma.walletTransaction.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
    ]);
    if (!user) throw notFound("Không tìm thấy người dùng");

    const expiredIds = getExpiredPendingZaloPayIds(recent);
    if (expiredIds.length > 0) {
      const changed = await ZaloPayService.reconcileExpiredOrdersForUser(
        userId,
        expiredIds,
      );
      if (changed) {
        [user, recent] = await Promise.all([
          prisma.user.findUnique({
            where: { id: userId },
            select: { walletBalance: true },
          }),
          prisma.walletTransaction.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
            take: 5,
          }),
        ]);
        if (!user) throw notFound("Không tìm thấy người dùng");
      }
    }

    return {
      balance: user.walletBalance,
      recentTransactions: recent.map(mapTxDTO),
      demoTopUpEnabled: env.ALLOW_DEMO_TOPUP,
    };
  },

  // GET /api/wallet/transactions?page&limit&type
  async listTransactions(
    userId: string,
    query: { page?: number | undefined; limit?: number | undefined; type?: string | undefined },
  ) {
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 10)));
    const validTypes = new Set<WalletTransaction["type"]>([
      "TOP_UP",
      "MOVIE_UNLOCK",
      "EPISODE_UNLOCK",
      "SUBSCRIPTION_PAYMENT",
      "ADMIN_ADJUSTMENT",
    ]);
    const safeType =
      query.type && validTypes.has(query.type as WalletTransaction["type"])
        ? (query.type as WalletTransaction["type"])
        : undefined;
    const where = {
      userId,
      ...(safeType ? { type: safeType } : {}),
    };

    let [rows, total] = await Promise.all([
      prisma.walletTransaction.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.walletTransaction.count({ where }),
    ]);

    const expiredIds = getExpiredPendingZaloPayIds(rows);
    if (expiredIds.length > 0) {
      const changed = await ZaloPayService.reconcileExpiredOrdersForUser(
        userId,
        expiredIds,
      );
      if (changed) {
        rows = await prisma.walletTransaction.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
        });
      }
    }

    return {
      transactions: rows.map(mapTxDTO),
      pagination: { total, page, limit },
    };
  },

  // POST /api/wallet/topup { amount } — cổng thanh toán giả lập (demo)
  async topUp(userId: string, amount: number) {
    return prisma.$transaction(async (tx) => {
      const user = await lockUserWallet(tx, userId);

      const balanceBefore = user.walletBalance;
      const balanceAfter = balanceBefore + amount;

      await tx.user.update({
        where: { id: userId },
        data: { walletBalance: { increment: amount } },
      });

      const txRecord = await tx.walletTransaction.create({
        data: {
          userId,
          type: "TOP_UP",
          status: "COMPLETED",
          amount,
          balanceBefore,
          balanceAfter,
          paymentProvider: "SIMULATED",
        },
      });

      return { balance: balanceAfter, transaction: mapTxDTO(txRecord) };
    });
  },
};
