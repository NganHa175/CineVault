import { prisma } from "../../config/prisma";
import { badRequest, conflict, notFound } from "../../utils/httpError";
import { lockUserWallet } from "../../utils/walletLock";
import { mapTxDTO, type WalletTxDTO } from "../WalletService";

export interface AdminTxDTO extends WalletTxDTO {
  userName: string;
  userEmail: string;
  isRefunded?: boolean | undefined;
}

const VALID_TX_TYPES = new Set([
  "TOP_UP",
  "MOVIE_UNLOCK",
  "EPISODE_UNLOCK",
  "SUBSCRIPTION_PAYMENT",
  "ADMIN_ADJUSTMENT",
]);

const VALID_TX_STATUSES = new Set(["COMPLETED", "FAILED", "PENDING"]);

const REFUNDABLE_TX_TYPES = new Set([
  "MOVIE_UNLOCK",
  "EPISODE_UNLOCK",
  "SUBSCRIPTION_PAYMENT",
]);

export const adminFinanceService = {
  async listTransactions(query?: {
    page?: number | undefined;
    limit?: number | undefined;
    type?: string | undefined;
    status?: string | undefined;
    q?: string | undefined;
  }): Promise<{
    transactions: AdminTxDTO[];
    pagination: { total: number; page: number; limit: number };
  }> {
    const page = Math.max(1, Math.trunc(query?.page ?? 1));
    const limit = Math.min(200, Math.max(1, Math.trunc(query?.limit ?? 50)));

    const safeType =
      query?.type && VALID_TX_TYPES.has(query.type)
        ? (query.type as
            | "TOP_UP"
            | "MOVIE_UNLOCK"
            | "EPISODE_UNLOCK"
            | "SUBSCRIPTION_PAYMENT"
            | "ADMIN_ADJUSTMENT")
        : undefined;
    const safeStatus =
      query?.status && VALID_TX_STATUSES.has(query.status)
        ? (query.status as "COMPLETED" | "FAILED" | "PENDING")
        : undefined;
    const searchQ = query?.q?.trim();

    const where = {
      ...(safeType ? { type: safeType } : {}),
      ...(safeStatus ? { status: safeStatus } : {}),
      ...(searchQ
        ? {
            OR: [
              { id: { contains: searchQ, mode: "insensitive" as const } },
              { userId: { contains: searchQ, mode: "insensitive" as const } },
              {
                contentTitle: {
                  contains: searchQ,
                  mode: "insensitive" as const,
                },
              },
              {
                externalOrderId: {
                  contains: searchQ,
                  mode: "insensitive" as const,
                },
              },
              {
                user: {
                  OR: [
                    {
                      name: { contains: searchQ, mode: "insensitive" as const },
                    },
                    {
                      email: { contains: searchQ, mode: "insensitive" as const },
                    },
                  ],
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.walletTransaction.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: { user: { select: { name: true, email: true } } },
      }),
      prisma.walletTransaction.count({ where }),
    ]);

    // Check which purchase transactions on this page have already been refunded (single IN query)
    const refundableKeys = rows
      .filter(
        (r) => r.status === "COMPLETED" && REFUNDABLE_TX_TYPES.has(r.type),
      )
      .map((r) => `REFUND:${r.id}`);

    const refundedKeys = new Set<string>();
    if (refundableKeys.length > 0) {
      const existingRefunds = await prisma.walletTransaction.findMany({
        where: { externalOrderId: { in: refundableKeys } },
        select: { externalOrderId: true },
      });
      for (const ref of existingRefunds) {
        if (ref.externalOrderId) refundedKeys.add(ref.externalOrderId);
      }
    }

    return {
      transactions: rows.map((tx) => ({
        ...mapTxDTO(tx),
        userName: tx.user.name,
        userEmail: tx.user.email,
        isRefunded: refundedKeys.has(`REFUND:${tx.id}`),
      })),
      pagination: { total, page, limit },
    };
  },

  /**
   * Idempotently refunds a completed purchase transaction (MOVIE_UNLOCK, EPISODE_UNLOCK, or SUBSCRIPTION_PAYMENT):
   * - Credits the exact original amount back to the user's wallet under row-level lock
   * - Uses unique externalOrderId = "REFUND:<originalTxId>" to prevent double-refunding
   * - Revokes the corresponding active ContentAccess or PremiumSubscription
   */
  async refundTransaction(
    adminId: string,
    transactionId: string,
    reason: string,
  ): Promise<AdminTxDTO> {
    const cleanReason = reason.trim();
    if (cleanReason.length < 2) {
      throw badRequest("Refund reason is required");
    }

    return prisma.$transaction(async (tx) => {
      const original = await tx.walletTransaction.findUnique({
        where: { id: transactionId },
      });
      if (!original) {
        throw notFound("Original transaction not found");
      }

      if (
        original.status !== "COMPLETED" ||
        !REFUNDABLE_TX_TYPES.has(original.type) ||
        original.amount >= 0
      ) {
        throw badRequest(
          "Only completed purchase transactions (movie/episode unlock or Premium) can be refunded",
        );
      }

      const refundKey = `REFUND:${original.id}`;
      const user = await lockUserWallet(tx, original.userId);

      const alreadyRefunded = await tx.walletTransaction.findUnique({
        where: { externalOrderId: refundKey },
      });
      if (alreadyRefunded) {
        throw conflict("This transaction has already been refunded");
      }

      const refundAmount = Math.abs(original.amount);
      const balanceBefore = user.walletBalance;
      const balanceAfter = balanceBefore + refundAmount;

      await tx.user.update({
        where: { id: user.id },
        data: { walletBalance: { increment: refundAmount } },
      });

      // Revoke the corresponding entitlement so refunded access cannot continue being watched
      const now = new Date();
      if (original.movieId) {
        await tx.contentAccess.updateMany({
          where: {
            userId: original.userId,
            movieId: original.movieId,
            expiresAt: { gt: now },
          },
          data: { expiresAt: now },
        });
      } else if (original.episodeId) {
        await tx.contentAccess.updateMany({
          where: {
            userId: original.userId,
            episodeId: original.episodeId,
            expiresAt: { gt: now },
          },
          data: { expiresAt: now },
        });
      } else if (original.subscriptionId) {
        await tx.premiumSubscription.updateMany({
          where: {
            id: original.subscriptionId,
            expirationDate: { gt: now },
          },
          data: { expirationDate: now },
        });
      }

      const refundTx = await tx.walletTransaction.create({
        data: {
          userId: user.id,
          type: "ADMIN_ADJUSTMENT",
          status: "COMPLETED",
          amount: refundAmount,
          balanceBefore,
          balanceAfter,
          movieId: original.movieId,
          episodeId: original.episodeId,
          subscriptionId: original.subscriptionId,
          contentTitle: original.contentTitle,
          paymentProvider: "REFUND",
          externalOrderId: refundKey,
          reason: `Refund for #${original.id.slice(0, 8)}: ${cleanReason}`,
          adminId,
        },
      });

      return {
        ...mapTxDTO(refundTx),
        userName: user.name,
        userEmail: user.email,
      };
    });
  },

  async adjustWallet(
    adminId: string,
    input: {
      userId: string;
      direction: "increase" | "decrease";
      amount: number;
      reason: string;
    },
  ): Promise<AdminTxDTO> {
    return prisma.$transaction(async (tx) => {
      const user = await lockUserWallet(tx, input.userId);

      const signedAmount =
        input.direction === "increase" ? input.amount : -input.amount;
      const balanceBefore = user.walletBalance;
      const balanceAfter = balanceBefore + signedAmount;

      if (balanceAfter < 0) {
        throw badRequest(
          `Adjustment would result in a negative balance (${balanceBefore.toLocaleString("vi-VN")} VND available)`,
        );
      }

      await tx.user.update({
        where: { id: user.id },
        data: { walletBalance: { increment: signedAmount } },
      });

      const created = await tx.walletTransaction.create({
        data: {
          userId: user.id,
          type: "ADMIN_ADJUSTMENT",
          status: "COMPLETED",
          amount: signedAmount,
          balanceBefore,
          balanceAfter,
          reason: input.reason.trim(),
          adminId,
        },
      });

      return {
        ...mapTxDTO(created),
        userName: user.name,
        userEmail: user.email,
      };
    });
  },
};
