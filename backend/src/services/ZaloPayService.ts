// ZaloPayService — ZaloPay Payment Gateway API v2 integration (Create Order, Query Status, Webhook Callback)
import crypto from "node:crypto";
import type { WalletTransaction } from "@prisma/client";
import { env } from "../config/env";
import { prisma } from "../config/prisma";
import { accountLocked, badRequest, HttpError, notFound } from "../utils/httpError";
import { lockUserWallet } from "../utils/walletLock";
import { mapTxDTO, type WalletTxDTO } from "./WalletService";

interface ZaloPayCreateRaw {
  return_code: number;
  return_message?: string;
  sub_return_code?: number;
  sub_return_message?: string;
  zp_trans_token?: string;
  order_url?: string;
  order_token?: string;
  qr_code?: string;
}

interface ZaloPayQueryRaw {
  return_code: number;
  return_message?: string;
  sub_return_code?: number;
  sub_return_message?: string;
  is_processing?: boolean;
  amount?: number;
  zp_trans_id?: number | string;
}

export interface ZaloPayCreateOrderResult {
  appTransId: string;
  orderUrl: string;
  zpTransToken?: string | undefined;
  qrCode?: string | undefined;
  transaction: WalletTxDTO;
}

export interface ZaloPayQueryStatusResult {
  status: "COMPLETED" | "FAILED" | "PENDING";
  appTransId: string;
  returnMessage: string;
  balance: number;
  transaction: WalletTxDTO;
  newlyCredited?: boolean | undefined;
}

function hmacSha256(key: string, data: string): string {
  return crypto.createHmac("sha256", key).update(data).digest("hex");
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.toLowerCase(), "utf8");
  const bufB = Buffer.from(b.toLowerCase(), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** ZaloPay requires the YYMMDD prefix of app_trans_id to use Vietnam timezone (UTC+7). */
function getVietnamYYMMDD(now = new Date()): string {
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const yy = String(vn.getUTCFullYear()).slice(-2);
  const mm = String(vn.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(vn.getUTCDate()).padStart(2, "0");
  return `${yy}${mm}${dd}`;
}

function buildRedirectUrl(appTransId: string, originHint?: string): string {
  let base = env.ZALOPAY_REDIRECT_URL;
  if (!base) {
    const safeOrigin =
      originHint && /^https?:\/\/[^/\s]+$/i.test(originHint.trim())
        ? originHint.trim().replace(/\/+$/, "")
        : env.CLIENT_URL.replace(/\/+$/, "");
    base = `${safeOrigin}/wallet`;
  }
  try {
    const url = new URL(base);
    url.searchParams.set("zalopay_trans_id", appTransId);
    return url.toString();
  } catch {
    return `${base}?zalopay_trans_id=${encodeURIComponent(appTransId)}`;
  }
}

async function postZaloPayForm<T>(path: string, form: Record<string, string>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(`${env.ZALOPAY_ENDPOINT}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new HttpError(502, `ZaloPay API HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new HttpError(504, "Kết nối tới cổng thanh toán ZaloPay bị quá thời gian.");
    }
    throw new HttpError(502, "Không thể kết nối tới cổng thanh toán ZaloPay.");
  } finally {
    clearTimeout(timer);
  }
}

type FinalizeOrderResult =
  | { outcome: "NOT_FOUND" }
  | { outcome: "AMOUNT_MISMATCH"; expected: number; received: number }
  | {
      outcome: "ALREADY_COMPLETED" | "CREDITED";
      balance: number;
      transaction: WalletTxDTO;
    };

/**
 * Idempotently marks a ZaloPay top-up as COMPLETED and credits the user's wallet.
 * Safe under concurrent webhook callback + /query polling + background reconciler:
 * - Rejects mismatched paid amounts (never trusts callback amount over DB order amount).
 * - Recovers orders previously marked FAILED if a verified ZaloPay payment arrives late.
 * - Never double-credits an already COMPLETED order.
 */
async function finalizeOrderSuccess(
  appTransId: string,
  zpTransId?: string | number | null,
  paidAmount?: number,
): Promise<FinalizeOrderResult> {
  return prisma.$transaction(async (tx) => {
    const initial = await tx.walletTransaction.findUnique({
      where: { externalOrderId: appTransId },
    });
    if (!initial) return { outcome: "NOT_FOUND" };

    const user = await lockUserWallet(tx, initial.userId);
    const record = await tx.walletTransaction.findUnique({
      where: { id: initial.id },
    });
    if (!record) return { outcome: "NOT_FOUND" };

    if (record.status === "COMPLETED") {
      return {
        outcome: "ALREADY_COMPLETED",
        balance: user.walletBalance,
        transaction: mapTxDTO(record),
      };
    }

    if (paidAmount !== undefined) {
      if (!Number.isFinite(paidAmount) || Math.round(paidAmount) !== record.amount) {
        return {
          outcome: "AMOUNT_MISMATCH",
          expected: record.amount,
          received: Number(paidAmount),
        };
      }
    }

    const creditAmount = record.amount;
    const balanceBefore = user.walletBalance;
    const balanceAfter = balanceBefore + creditAmount;
    const zpIdStr =
      zpTransId !== undefined &&
      zpTransId !== null &&
      String(zpTransId).trim() !== "" &&
      String(zpTransId) !== "0"
        ? String(zpTransId)
        : null;

    // Allow transition from PENDING or FAILED -> COMPLETED when payment is verified by ZaloPay
    const claimed = await tx.walletTransaction.updateMany({
      where: { id: record.id, status: { in: ["PENDING", "FAILED"] } },
      data: {
        status: "COMPLETED",
        balanceBefore,
        balanceAfter,
        ...(zpIdStr ? { gatewayTransId: zpIdStr } : {}),
        reason: zpIdStr
          ? `ZaloPay Top-Up (#${zpIdStr})`
          : `ZaloPay Top-Up (${appTransId})`,
      },
    });

    if (claimed.count === 0) {
      const latest = await tx.walletTransaction.findUnique({
        where: { id: record.id },
      });
      return {
        outcome: "ALREADY_COMPLETED",
        balance: user.walletBalance,
        transaction: mapTxDTO(latest ?? record),
      };
    }

    await tx.user.update({
      where: { id: record.userId },
      data: { walletBalance: { increment: creditAmount } },
    });

    const updated = await tx.walletTransaction.findUnique({
      where: { id: record.id },
    });

    return {
      outcome: "CREDITED",
      balance: balanceAfter,
      transaction: mapTxDTO(updated ?? record),
    };
  });
}

// ZaloPay orders expire after 15 minutes (900 seconds) per ZaloPay v2 gateway specification
export const ZALOPAY_ORDER_EXPIRE_MS = 15 * 60 * 1000;

let reconcilerRunning = false;

async function markOrderFailedIfPending(params: {
  recordId: string;
  userId: string;
  appTransId: string;
  failReason: string;
  fallbackRecord: WalletTransaction;
  fallbackBalance: number;
}): Promise<ZaloPayQueryStatusResult> {
  // Conditional update ensures a concurrent COMPLETED webhook is never overwritten
  await prisma.walletTransaction.updateMany({
    where: { id: params.recordId, status: "PENDING" },
    data: {
      status: "FAILED",
      reason: params.failReason,
    },
  });

  const [latestRecord, latestUser] = await Promise.all([
    prisma.walletTransaction.findUnique({ where: { id: params.recordId } }),
    prisma.user.findUnique({
      where: { id: params.userId },
      select: { walletBalance: true },
    }),
  ]);

  if (latestRecord?.status === "COMPLETED") {
    return {
      status: "COMPLETED",
      appTransId: params.appTransId,
      returnMessage: "Giao dịch đã hoàn tất và cộng tiền vào ví.",
      balance: latestUser?.walletBalance ?? params.fallbackBalance,
      transaction: mapTxDTO(latestRecord),
      newlyCredited: false,
    };
  }

  return {
    status: "FAILED",
    appTransId: params.appTransId,
    returnMessage: params.failReason,
    balance: latestUser?.walletBalance ?? params.fallbackBalance,
    transaction: mapTxDTO(latestRecord ?? params.fallbackRecord),
    newlyCredited: false,
  };
}

export const ZaloPayService = {
  /** POST /api/wallet/zalopay/create — persists PENDING record first, then creates ZaloPay v2 order */
  async createTopUpOrder(
    userId: string,
    amount: number,
    originHint?: string,
  ): Promise<ZaloPayCreateOrderResult> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        walletBalance: true,
        accountStatus: true,
        banReason: true,
      },
    });
    if (!user) throw notFound("Không tìm thấy người dùng");
    if (user.accountStatus === "LOCKED") {
      throw accountLocked(user.banReason);
    }

    const appId = env.ZALOPAY_APP_ID;
    const appTime = Date.now();
    const uniqueSuffix = `${String(appTime).slice(-6)}${crypto.randomInt(100, 999)}`;
    const appTransId = `${getVietnamYYMMDD()}_${uniqueSuffix}`;
    const appUser = user.email || user.id;
    const redirectUrl = buildRedirectUrl(appTransId, originHint);
    const embedData = JSON.stringify({ redirecturl: redirectUrl });
    const item = JSON.stringify([
      {
        itemid: "cinevault_wallet_topup",
        itemname: "CineVault Wallet Top-Up",
        itemprice: amount,
        itemquantity: 1,
      },
    ]);
    const description = `CineVault - Nap vi ${amount.toLocaleString("vi-VN")} VND (#${uniqueSuffix})`;

    const macInput = [
      appId,
      appTransId,
      appUser,
      amount,
      appTime,
      embedData,
      item,
    ].join("|");
    const mac = hmacSha256(env.ZALOPAY_KEY1, macInput);

    const payload: Record<string, string> = {
      app_id: String(appId),
      app_user: appUser,
      app_time: String(appTime),
      amount: String(amount),
      app_trans_id: appTransId,
      embed_data: embedData,
      item,
      description,
      bank_code: "",
      mac,
    };

    if (env.ZALOPAY_CALLBACK_URL) {
      payload.callback_url = env.ZALOPAY_CALLBACK_URL;
    }

    // Persist PENDING order in DB BEFORE calling ZaloPay so an immediate callback never misses it
    const txRecord = await prisma.walletTransaction.create({
      data: {
        userId,
        type: "TOP_UP",
        status: "PENDING",
        amount,
        balanceBefore: user.walletBalance,
        balanceAfter: user.walletBalance,
        paymentProvider: "ZALOPAY",
        externalOrderId: appTransId,
        reason: `ZaloPay Top-Up (${appTransId})`,
      },
    });

    let zpRes: ZaloPayCreateRaw;
    try {
      zpRes = await postZaloPayForm<ZaloPayCreateRaw>("/create", payload);
    } catch (err) {
      await prisma.walletTransaction
        .updateMany({
          where: { id: txRecord.id, status: "PENDING" },
          data: {
            status: "FAILED",
            reason:
              err instanceof Error
                ? `ZaloPay /create error: ${err.message}`
                : "ZaloPay /create failed",
          },
        })
        .catch(() => undefined);
      throw err;
    }

    if (zpRes.return_code !== 1 || !zpRes.order_url) {
      const errMsg =
        zpRes.sub_return_message ||
        zpRes.return_message ||
        `ZaloPay từ chối tạo đơn (code ${zpRes.return_code})`;
      await prisma.walletTransaction
        .updateMany({
          where: { id: txRecord.id, status: "PENDING" },
          data: { status: "FAILED", reason: errMsg },
        })
        .catch(() => undefined);
      throw new HttpError(502, errMsg);
    }

    return {
      appTransId,
      orderUrl: zpRes.order_url,
      zpTransToken: zpRes.zp_trans_token,
      qrCode: zpRes.qr_code,
      transaction: mapTxDTO(txRecord),
    };
  },

  /** POST /api/wallet/zalopay/query — verifies real order status with ZaloPay and credits wallet on success */
  async queryOrderStatus(
    userId: string,
    appTransId: string,
    options?: { cancelIfUnpaid?: boolean | undefined },
  ): Promise<ZaloPayQueryStatusResult> {
    const cleanId = appTransId.trim();
    if (!cleanId) throw badRequest("Thiếu mã giao dịch ZaloPay (appTransId)");

    const record = await prisma.walletTransaction.findUnique({
      where: { externalOrderId: cleanId },
    });
    if (!record || record.userId !== userId) {
      throw notFound("Không tìm thấy giao dịch nạp ví ZaloPay này");
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { walletBalance: true },
    });
    const currentBalance = user?.walletBalance ?? 0;

    if (record.status === "COMPLETED") {
      return {
        status: "COMPLETED",
        appTransId: cleanId,
        returnMessage: "Giao dịch đã hoàn tất và cộng tiền vào ví.",
        balance: currentBalance,
        transaction: mapTxDTO(record),
        newlyCredited: false,
      };
    }

    if (record.status === "FAILED") {
      return {
        status: "FAILED",
        appTransId: cleanId,
        returnMessage: record.reason || "Giao dịch đã thất bại hoặc bị hủy.",
        balance: currentBalance,
        transaction: mapTxDTO(record),
        newlyCredited: false,
      };
    }

    const appId = env.ZALOPAY_APP_ID;
    const macInput = `${appId}|${cleanId}|${env.ZALOPAY_KEY1}`;
    const mac = hmacSha256(env.ZALOPAY_KEY1, macInput);

    const zpRes = await postZaloPayForm<ZaloPayQueryRaw>("/query", {
      app_id: String(appId),
      app_trans_id: cleanId,
      mac,
    });

    // return_code = 1: Paid successfully (always takes priority over expiry/cancel)
    if (zpRes.return_code === 1) {
      const finalized = await finalizeOrderSuccess(
        cleanId,
        zpRes.zp_trans_id,
        zpRes.amount,
      );
      if (finalized.outcome === "NOT_FOUND") {
        throw notFound("Không tìm thấy giao dịch nạp ví ZaloPay này");
      }
      if (finalized.outcome === "AMOUNT_MISMATCH") {
        throw new HttpError(
          409,
          `Số tiền ZaloPay (${finalized.received}) không khớp với đơn hàng (${finalized.expected})`,
        );
      }
      return {
        status: "COMPLETED",
        appTransId: cleanId,
        returnMessage:
          zpRes.return_message || "Thanh toán ZaloPay thành công!",
        balance: finalized.balance,
        transaction: finalized.transaction,
        newlyCredited: finalized.outcome === "CREDITED",
      };
    }

    // return_code = 2: Failed / Cancelled / Expired on ZaloPay
    if (zpRes.return_code === 2 && !zpRes.is_processing) {
      const failReason =
        zpRes.sub_return_message ||
        zpRes.return_message ||
        "Giao dịch ZaloPay thất bại hoặc đã hủy.";

      return markOrderFailedIfPending({
        recordId: record.id,
        userId,
        appTransId: cleanId,
        failReason,
        fallbackRecord: record,
        fallbackBalance: currentBalance,
      });
    }

    // Explicit user cancellation (or negative redirect status from ZaloPay) after confirming unpaid
    if (options?.cancelIfUnpaid) {
      return markOrderFailedIfPending({
        recordId: record.id,
        userId,
        appTransId: cleanId,
        failReason: "Giao dịch ZaloPay đã bị hủy hoặc không được hoàn tất.",
        fallbackRecord: record,
        fallbackBalance: currentBalance,
      });
    }

    // ZaloPay Sandbox often keeps unstarted/expired orders at return_code=3 ("Giao dịch chưa được thực hiện").
    // Mark FAILED once the 15-minute ZaloPay payment window has elapsed (late webhooks still recover FAILED -> COMPLETED).
    const orderAgeMs = Date.now() - record.createdAt.getTime();
    if (orderAgeMs >= ZALOPAY_ORDER_EXPIRE_MS) {
      return markOrderFailedIfPending({
        recordId: record.id,
        userId,
        appTransId: cleanId,
        failReason:
          "Đơn thanh toán ZaloPay đã hết hạn (quá 15 phút chưa thanh toán).",
        fallbackRecord: record,
        fallbackBalance: currentBalance,
      });
    }

    // return_code = 3 (or is_processing) within the 15-minute payment window: still pending
    return {
      status: "PENDING",
      appTransId: cleanId,
      returnMessage:
        zpRes.return_message ||
        "Giao dịch đang chờ thanh toán trên ZaloPay.",
      balance: currentBalance,
      transaction: mapTxDTO(record),
      newlyCredited: false,
    };
  },

  /** Reconciles any expired (>15m) PENDING ZaloPay orders belonging to a specific user (called lazily on wallet read). */
  async reconcileExpiredOrdersForUser(
    userId: string,
    candidateOrderIds?: string[],
  ): Promise<boolean> {
    const expiredBefore = new Date(Date.now() - ZALOPAY_ORDER_EXPIRE_MS);
    const expiredOrders = await prisma.walletTransaction.findMany({
      where: {
        userId,
        type: "TOP_UP",
        status: "PENDING",
        paymentProvider: "ZALOPAY",
        externalOrderId: candidateOrderIds?.length
          ? { in: candidateOrderIds }
          : { not: null },
        createdAt: { lte: expiredBefore },
      },
      orderBy: { createdAt: "asc" },
      take: 10,
      select: { externalOrderId: true },
    });

    if (expiredOrders.length === 0) return false;

    let changed = false;
    for (const order of expiredOrders) {
      if (!order.externalOrderId) continue;
      try {
        const res = await this.queryOrderStatus(userId, order.externalOrderId);
        if (res.status !== "PENDING") changed = true;
      } catch (err) {
        console.warn(
          `[ZaloPay] Lazy expiry check failed for ${order.externalOrderId}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
    return changed;
  },

  /** POST /api/wallet/zalopay/callback — Server-to-Server webhook from ZaloPay (verified with KEY2) */
  async handleCallback(body: {
    data?: unknown;
    mac?: unknown;
  }): Promise<{ return_code: number; return_message: string }> {
    try {
      const dataStr = typeof body.data === "string" ? body.data : "";
      const reqMac = typeof body.mac === "string" ? body.mac : "";

      if (!dataStr || !reqMac) {
        return { return_code: -1, return_message: "missing data or mac" };
      }

      const computedMac = hmacSha256(env.ZALOPAY_KEY2, dataStr);
      if (!timingSafeHexEqual(reqMac, computedMac)) {
        return { return_code: -1, return_message: "mac not equal" };
      }

      const parsed = JSON.parse(dataStr) as {
        app_id?: number;
        app_trans_id?: string;
        amount?: number;
        zp_trans_id?: number | string;
      };
      if (parsed.app_id !== undefined && Number(parsed.app_id) !== env.ZALOPAY_APP_ID) {
        return { return_code: -1, return_message: "app_id mismatch" };
      }
      if (!parsed.app_trans_id) {
        return { return_code: -1, return_message: "missing app_trans_id" };
      }
      if (typeof parsed.amount !== "number" || !Number.isFinite(parsed.amount) || parsed.amount <= 0) {
        return { return_code: -1, return_message: "invalid amount" };
      }

      const result = await finalizeOrderSuccess(
        parsed.app_trans_id,
        parsed.zp_trans_id,
        parsed.amount,
      );

      if (result.outcome === "NOT_FOUND") {
        // Tell ZaloPay to retry rather than falsely acknowledging a missing order
        return { return_code: 0, return_message: "order not found" };
      }
      if (result.outcome === "AMOUNT_MISMATCH") {
        return {
          return_code: -1,
          return_message: `amount mismatch (expected ${result.expected}, got ${result.received})`,
        };
      }

      return { return_code: 1, return_message: "success" };
    } catch (err) {
      // return_code = 0 instructs ZaloPay to retry delivery up to 3 times
      return {
        return_code: 0,
        return_message: err instanceof Error ? err.message : "callback error",
      };
    }
  },

  /** Background job: polls ZaloPay /query for stale PENDING orders when users close the tab without a public callback */
  async reconcilePendingOrders(): Promise<{ checked: number; credited: number; failed: number }> {
    if (reconcilerRunning) {
      return { checked: 0, credited: 0, failed: 0 };
    }
    reconcilerRunning = true;
    let checked = 0;
    let credited = 0;
    let failed = 0;

    try {
      const now = Date.now();
      const olderThan = new Date(now - 90_000); // wait 90s before background polling
      const newerThan = new Date(now - 48 * 3600 * 1000); // reconcile orders from last 48h

      const pendingOrders = await prisma.walletTransaction.findMany({
        where: {
          type: "TOP_UP",
          status: "PENDING",
          paymentProvider: "ZALOPAY",
          externalOrderId: { not: null },
          createdAt: { gte: newerThan, lte: olderThan },
        },
        orderBy: { createdAt: "asc" },
        take: 25,
        select: { userId: true, externalOrderId: true },
      });

      for (const order of pendingOrders) {
        if (!order.externalOrderId) continue;
        checked += 1;
        try {
          const res = await this.queryOrderStatus(order.userId, order.externalOrderId);
          if (res.status === "COMPLETED" && res.newlyCredited) credited += 1;
          else if (res.status === "FAILED") failed += 1;
        } catch (err) {
          console.warn(
            `[ZaloPay reconciler] Failed to query ${order.externalOrderId}:`,
            err instanceof Error ? err.message : err,
          );
        }
      }
    } finally {
      reconcilerRunning = false;
    }

    return { checked, credited, failed };
  },
};
