import { MOCK_TRANSACTIONS } from "@/mocks/wallet";
import type { WalletTransaction } from "@/types";

/** Lich su giao dich theo user. TODO.API: GET /wallet/transactions?userId= */
export async function getTransactions(userId: string): Promise<WalletTransaction[]> {
  return MOCK_TRANSACTIONS.filter((t) => t.userId === userId);
}

/** TODO.API: GET /wallet/balance?userId= */
export async function getBalance(userId: string): Promise<number> {
  const txs = MOCK_TRANSACTIONS.filter((t) => t.userId === userId);
  const last = txs[0];
  return last ? last.balanceAfter : 0;
}