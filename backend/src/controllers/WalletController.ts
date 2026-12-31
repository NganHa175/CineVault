// WalletController — ví của tôi & tích hợp thanh toán ZaloPay v2
import type { Request, Response } from "express";
import { env } from "../config/env";
import { WalletService } from "../services/WalletService";
import { ZaloPayService } from "../services/ZaloPayService";
import { forbidden } from "../utils/httpError";
import { parse } from "../utils/validate";
import { topUpSchema, zaloPayQuerySchema } from "../validators/wallet.validator";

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

  // POST /api/wallet/topup (strictly gated behind ALLOW_DEMO_TOPUP=true in non-production)
  async topUp(req: Request, res: Response) {
    if (!env.ALLOW_DEMO_TOPUP) {
      throw forbidden(
        "Tính năng nạp tiền demo đã bị tắt. Vui lòng nạp qua cổng ZaloPay.",
      );
    }
    const { amount } = parse(topUpSchema, req.body);
    const result = await WalletService.topUp(req.user!.userId, amount);
    res.status(201).json({ message: "Nạp tiền thành công", ...result });
  },

  // POST /api/wallet/zalopay/create
  async createZaloPayOrder(req: Request, res: Response) {
    const { amount } = parse(topUpSchema, req.body);
    const originHeader =
      typeof req.headers.origin === "string" ? req.headers.origin : undefined;
    const result = await ZaloPayService.createTopUpOrder(
      req.user!.userId,
      amount,
      originHeader,
    );
    res.status(201).json(result);
  },

  // POST /api/wallet/zalopay/query
  async queryZaloPayOrder(req: Request, res: Response) {
    const { appTransId, cancelIfUnpaid } = parse(zaloPayQuerySchema, req.body);
    const result = await ZaloPayService.queryOrderStatus(
      req.user!.userId,
      appTransId,
      { cancelIfUnpaid },
    );
    res.json(result);
  },

  // POST /api/wallet/zalopay/cancel (verifies with ZaloPay first; credits if paid, marks FAILED if unpaid)
  async cancelZaloPayOrder(req: Request, res: Response) {
    const { appTransId } = parse(zaloPayQuerySchema, req.body);
    const result = await ZaloPayService.queryOrderStatus(
      req.user!.userId,
      appTransId,
      { cancelIfUnpaid: true },
    );
    res.json(result);
  },

  // POST /api/wallet/zalopay/callback (server-to-server webhook from ZaloPay)
  async zaloPayCallback(req: Request, res: Response) {
    const result = await ZaloPayService.handleCallback(
      (req.body ?? {}) as { data?: unknown; mac?: unknown },
    );
    res.json(result);
  },
};
