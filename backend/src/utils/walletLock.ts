// Row-level wallet lock — prevents double-spend / lost-update races on walletBalance.
// Must be called inside prisma.$transaction: the row stays locked until the transaction commits.
import type { Prisma } from "@prisma/client";
import { notFound } from "./httpError";

export interface LockedWalletUser {
  id: string;
  name: string;
  email: string;
  walletBalance: number;
}

export async function lockUserWallet(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<LockedWalletUser> {
  const rows = await tx.$queryRaw<LockedWalletUser[]>`
    SELECT "id", "name", "email", "walletBalance"
    FROM "users"
    WHERE "id" = ${userId}
    FOR UPDATE
  `;
  const user = rows[0];
  if (!user) throw notFound("User not found");
  return { ...user, walletBalance: Number(user.walletBalance) };
}
