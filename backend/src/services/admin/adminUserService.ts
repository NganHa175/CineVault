import { prisma } from "../../config/prisma";
import { badRequest, notFound } from "../../utils/httpError";
import { toUserDTO, type PremiumInfo, type UserDTO } from "../AuthService";
import {
  invalidateUserActiveCache,
  SessionEventService,
} from "../SessionEventService";

export const adminUserService = {
  async listUsers(): Promise<{ users: UserDTO[] }> {
    const rows = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        subscriptions: {
          orderBy: { expirationDate: "desc" },
          take: 1,
        },
      },
    });

    const now = new Date();
    const users = rows.map((u) => {
      const latest = u.subscriptions[0];
      const premium: PremiumInfo = !latest
        ? { status: "NONE" }
        : {
            status: latest.expirationDate > now ? "ACTIVE" : "EXPIRED",
            startDate: latest.startDate.toISOString(),
            expirationDate: latest.expirationDate.toISOString(),
          };
      return toUserDTO(u, premium);
    });

    return { users };
  },

  async updateUserStatus(
    adminId: string,
    userId: string,
    accountStatus: "ACTIVE" | "LOCKED",
    reason?: string | undefined,
  ): Promise<{
    accountStatus: "ACTIVE" | "LOCKED";
    banReason: string | null;
    bannedAt: string | null;
    forcedLogoutSessions: number;
  }> {
    if (adminId === userId && accountStatus === "LOCKED") {
      throw badRequest("You cannot lock your own admin account");
    }

    const cleanReason = reason?.trim() ?? "";
    if (accountStatus === "LOCKED" && cleanReason.length < 2) {
      throw badRequest("A ban message is required when locking an account");
    }

    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) throw notFound("User not found");

    const bannedAt = accountStatus === "LOCKED" ? new Date() : null;
    const banReason = accountStatus === "LOCKED" ? cleanReason : null;

    await prisma.user.update({
      where: { id: userId },
      data: {
        accountStatus,
        banReason,
        bannedAt,
      },
    });

    invalidateUserActiveCache(userId);
    const forcedLogoutSessions =
      accountStatus === "LOCKED"
        ? SessionEventService.notifyAccountLocked(userId, banReason)
        : 0;

    return {
      accountStatus,
      banReason,
      bannedAt: bannedAt ? bannedAt.toISOString() : null,
      forcedLogoutSessions,
    };
  },
};
