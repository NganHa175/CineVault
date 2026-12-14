// WalletController — ví của tôi
import type { Request, Response } from "express";
import { WalletService } from "../services/WalletService";
import { parse } from "../utils/validate";
import { topUpSchema } from "../validators/wallet.validator";

function parsePositiveInt(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.trunc(n) : undefined;
}

export const WalletController = {
  // GET /api/wallet
  async overview(req: Request, res: Response) {
    res.json(await WalletService.overview(req.user!.userId));
  },

  // GET /api/wallet/transactions
  async transactions(req: Request, res: Response) {
    res.json(
      await WalletService.listTransactions(req.user!.userId, {
        page: parsePositiveInt(req.query.page),
        limit: parsePositiveInt(req.query.limit),
        type: req.query.type?.toString(),
      }),
    );
  },

  // POST /api/wallet/topup
  async topUp(req: Request, res: Response) {
    const { amount } = parse(topUpSchema, req.body);
    const result = await WalletService.topUp(req.user!.userId, amount);
    res.status(201).json({ message: "Nạp tiền thành công", ...result });
  },
};
