import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Loader2,
  Plus,
  Receipt,
  RefreshCw,
  ShieldCheck,
  XCircle,
  Zap,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { EmptyState, TransactionListSkeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/hooks/useAuth";
import { formatVND } from "@/lib/format";
import { getErrorMessage } from "@/services/apiClient";
import {
  createZaloPayOrderApi,
  getTransactions,
  getWalletOverview,
  queryZaloPayOrderApi,
} from "@/services/walletService";
import type { WalletTransaction } from "@/types";

const TOP_UP_AMOUNTS = [20000, 50000, 100000, 200000, 500000];
const PENDING_ZALOPAY_STORAGE_KEY = "cinevault_pending_zalopay_trans_id";
const ZALOPAY_ORDER_EXPIRE_MS = 15 * 60 * 1000;

const TYPE_LABELS: Record<string, string> = {
  TOP_UP: "Top Up",
  MOVIE_UNLOCK: "Movie Unlock",
  EPISODE_UNLOCK: "Episode Unlock",
  SUBSCRIPTION_PAYMENT: "Premium Payment",
  ADMIN_ADJUSTMENT: "Admin Adjustment",
};

type PaymentMethod = "ZALOPAY" | "DEMO";

interface PaymentBannerState {
  status: "CHECKING" | "COMPLETED" | "PENDING" | "FAILED";
  appTransId: string;
  message: string;
  amount?: number;
}

export default function WalletPage() {
  const { currentUser, addFunds, refreshUser, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [addOpen, setAddOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("ZALOPAY");
  const [selectedAmount, setSelectedAmount] = useState<number | null>(50000);
  const [customAmount, setCustomAmount] = useState("");
  const [filter, setFilter] = useState("");
  const [detailTx, setDetailTx] = useState<WalletTransaction | null>(null);
  const [processing, setProcessing] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<PaymentBannerState | null>(null);

  const pollAttemptsRef = useRef(0);
  const pollTimerRef = useRef<number | null>(null);
  const hasAutoCheckedRef = useRef(false);
  const verifyRef = useRef<
    | ((
        appTransId: string,
        options?: {
          showBanner?: boolean;
          allowAutoPoll?: boolean;
          cancelIfUnpaid?: boolean;
        },
      ) => Promise<void>)
    | null
  >(null);

  const { data: walletOverview } = useQuery({
    queryKey: ["wallet", "overview", currentUser?.id],
    queryFn: getWalletOverview,
    enabled: isAuthenticated,
  });

  const demoTopUpEnabled = Boolean(walletOverview?.demoTopUpEnabled);

  const { data: transactions = [], isLoading } = useQuery({
    queryKey: ["wallet", "transactions", currentUser?.id, filter],
    queryFn: () => getTransactions(filter || undefined),
    enabled: isAuthenticated,
  });

  const balance = currentUser?.walletBalance ?? 0;

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearPollTimer, [clearPollTimer]);

  const verifyZaloPayOrder = useCallback(
    async (
      appTransId: string,
      options: {
        showBanner?: boolean;
        allowAutoPoll?: boolean;
        cancelIfUnpaid?: boolean;
      } = {},
    ) => {
      const {
        showBanner = true,
        allowAutoPoll = false,
        cancelIfUnpaid = false,
      } = options;
      clearPollTimer();
      setVerifyingId(appTransId);
      if (showBanner) {
        setBanner({
          status: "CHECKING",
          appTransId,
          message: cancelIfUnpaid
            ? "Checking payment status before cancelling..."
            : "Verifying payment status with ZaloPay...",
        });
      }

      try {
        const res = await queryZaloPayOrderApi(appTransId, { cancelIfUnpaid });
        void queryClient.invalidateQueries({ queryKey: ["wallet"] });

        if (res.status === "COMPLETED") {
          sessionStorage.removeItem(PENDING_ZALOPAY_STORAGE_KEY);
          await refreshUser();
          if (showBanner) {
            setBanner({
              status: "COMPLETED",
              appTransId,
              amount: res.transaction.amount,
              message: `ZaloPay payment confirmed! ${formatVND(res.transaction.amount)} credited to your wallet.`,
            });
          }
          if (res.newlyCredited) {
            toast.success(
              `${formatVND(res.transaction.amount)} credited via ZaloPay!`,
            );
          } else {
            toast.success("ZaloPay payment already confirmed.");
          }
          return;
        }

        if (res.status === "FAILED") {
          sessionStorage.removeItem(PENDING_ZALOPAY_STORAGE_KEY);
          if (showBanner) {
            setBanner({
              status: "FAILED",
              appTransId,
              message: res.returnMessage || "ZaloPay payment failed or was cancelled.",
            });
          }
          toast.error(res.returnMessage || "ZaloPay payment failed or cancelled");
          return;
        }

        // Still PENDING
        if (showBanner) {
          setBanner({
            status: "PENDING",
            appTransId,
            message:
              res.returnMessage ||
              "Payment is still pending on ZaloPay. Complete payment or click Verify again.",
          });
        }

        if (allowAutoPoll && pollAttemptsRef.current < 4) {
          pollAttemptsRef.current += 1;
          pollTimerRef.current = window.setTimeout(() => {
            void verifyRef.current?.(appTransId, {
              showBanner: true,
              allowAutoPoll: true,
            });
          }, 3000);
        }
      } catch (err) {
        const msg = getErrorMessage(err, "Could not verify ZaloPay payment");
        if (showBanner) {
          setBanner({ status: "FAILED", appTransId, message: msg });
        }
        toast.error(msg);
      } finally {
        setVerifyingId(null);
      }
    },
    [clearPollTimer, queryClient, refreshUser],
  );

  useEffect(() => {
    verifyRef.current = verifyZaloPayOrder;
  }, [verifyZaloPayOrder]);

  // Auto-verify when returning from ZaloPay hosted checkout (?zalopay_trans_id=... or ?apptransid=...)
  useEffect(() => {
    if (!isAuthenticated || hasAutoCheckedRef.current) return;

    const paramTransId =
      searchParams.get("zalopay_trans_id") ?? searchParams.get("apptransid");
    const redirectStatus = searchParams.get("status");
    const storedTransId = sessionStorage.getItem(PENDING_ZALOPAY_STORAGE_KEY);
    const transIdToVerify = paramTransId || storedTransId;

    if (!transIdToVerify) return;
    hasAutoCheckedRef.current = true;
    pollAttemptsRef.current = 0;

    // ZaloPay redirect status: "1" = success; negative/other non-empty status = cancelled/failed
    const returnedCancelled =
      Boolean(paramTransId) &&
      redirectStatus !== null &&
      redirectStatus.trim() !== "" &&
      redirectStatus.trim() !== "1";

    // Clean ZaloPay redirect params from URL
    if (paramTransId) {
      const nextParams = new URLSearchParams(searchParams);
      [
        "zalopay_trans_id",
        "apptransid",
        "appid",
        "amount",
        "discountamount",
        "pmcid",
        "bankcode",
        "status",
        "checksum",
      ].forEach((k) => nextParams.delete(k));
      setSearchParams(nextParams, { replace: true });
    }

    const timer = window.setTimeout(() => {
      void verifyZaloPayOrder(transIdToVerify, {
        showBanner: true,
        allowAutoPoll: !returnedCancelled,
        cancelIfUnpaid: returnedCancelled,
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, searchParams, setSearchParams, verifyZaloPayOrder]);

  // Automatically re-check Wallet right when the oldest PENDING ZaloPay order reaches the 15-minute expiry mark
  useEffect(() => {
    if (!isAuthenticated) return;
    const pendingZaloPay = transactions.filter(
      (tx) =>
        tx.status === "PENDING" &&
        tx.paymentProvider === "ZALOPAY" &&
        Boolean(tx.externalOrderId),
    );
    if (pendingZaloPay.length === 0) return;

    const now = Date.now();
    const nextExpiryAt = Math.min(
      ...pendingZaloPay.map(
        (tx) => new Date(tx.createdAt).getTime() + ZALOPAY_ORDER_EXPIRE_MS,
      ),
    );
    const delayMs = Math.max(2_000, nextExpiryAt - now + 1_000);
    const timer = window.setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: ["wallet"] });
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, queryClient, transactions]);

  async function handleAddFunds() {
    const amt = selectedAmount ?? (customAmount ? Number(customAmount) : 0);
    if (!Number.isFinite(amt) || amt < 10000) {
      toast.error("Minimum top-up amount is 10,000 VND");
      return;
    }
    if (amt > 50_000_000) {
      toast.error("Maximum top-up amount is 50,000,000 VND");
      return;
    }

    setProcessing(true);
    try {
      if (paymentMethod === "ZALOPAY" || !demoTopUpEnabled) {
        const order = await createZaloPayOrderApi(Math.round(amt));
        sessionStorage.setItem(PENDING_ZALOPAY_STORAGE_KEY, order.appTransId);
        void queryClient.invalidateQueries({ queryKey: ["wallet"] });
        toast.info("Redirecting to ZaloPay payment gateway...");
        window.location.href = order.orderUrl;
        return;
      }

      await addFunds(Math.round(amt));
      toast.success(`${formatVND(amt)} added to your wallet!`);
      setAddOpen(false);
      setSelectedAmount(50000);
      setCustomAmount("");
    } catch (err) {
      toast.error(getErrorMessage(err, "Top-up failed"));
    } finally {
      setProcessing(false);
    }
  }

  if (!isAuthenticated) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <h1 className="text-2xl font-bold text-foreground mb-4">
          Sign in to view your Wallet
        </h1>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 py-8">
      <h1 className="text-2xl md:text-3xl font-bold text-foreground mb-6">
        My Wallet
      </h1>

      {/* ZaloPay return status banner */}
      {banner && (
        <div
          className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-sm ${
            banner.status === "COMPLETED"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : banner.status === "FAILED"
                ? "border-red-500/30 bg-red-500/10 text-red-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-200"
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            {banner.status === "CHECKING" ? (
              <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin" />
            ) : banner.status === "COMPLETED" ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            ) : banner.status === "FAILED" ? (
              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
            ) : (
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            )}
            <div className="min-w-0">
              <p className="font-semibold">{banner.message}</p>
              <p className="mt-0.5 font-mono text-xs opacity-75">
                Order ID: {banner.appTransId}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {banner.status === "PENDING" && (
              <button
                type="button"
                disabled={verifyingId === banner.appTransId}
                onClick={() => {
                  pollAttemptsRef.current = 0;
                  void verifyZaloPayOrder(banner.appTransId, {
                    showBanner: true,
                    allowAutoPoll: false,
                  });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Verify Now
              </button>
            )}
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="rounded-lg px-2 py-1 text-xs opacity-70 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Balance card */}
      <div className="rounded-2xl border border-border bg-gradient-to-br from-card to-muted/30 p-8 mb-8 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-40 h-40 rounded-full bg-primary/5 -translate-y-1/2 translate-x-1/2" />
        <p className="text-muted-foreground text-sm mb-1">Current Balance</p>
        <p className="text-4xl font-black text-foreground mb-4">
          {balance.toLocaleString("vi-VN")}{" "}
          <span className="text-xl text-muted-foreground font-medium">VND</span>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => setAddOpen(true)} variant="primary" size="lg">
            <Plus className="w-4 h-4" /> Add Funds
          </Button>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#0068ff]/30 bg-[#0068ff]/10 px-3 py-1.5 text-xs font-semibold text-[#4d9cff]">
            <ShieldCheck className="h-3.5 w-3.5" /> Supports ZaloPay Gateway
          </span>
        </div>
      </div>

      {/* Transactions */}
      <div>
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <h2 className="text-lg font-bold text-foreground">
            Transaction History
          </h2>
          <Select
            value={filter}
            onChange={setFilter}
            style="muted"
            className="py-1.5"
            options={[
              { value: "", label: "All Types" },
              ...Object.entries(TYPE_LABELS).map(([v, l]) => ({
                value: v,
                label: l,
              })),
            ]}
          />
        </div>

        {isLoading ? (
          <TransactionListSkeleton count={5} />
        ) : transactions.length === 0 ? (
          <EmptyState icon={Receipt} title="No transactions yet" />
        ) : (
          <div className="space-y-2">
            {transactions.map((tx) => {
              const isCredit = tx.amount > 0;
              const isPendingZaloPay =
                tx.status === "PENDING" &&
                tx.paymentProvider === "ZALOPAY" &&
                Boolean(tx.externalOrderId);

              return (
                <div
                  key={tx.id}
                  onClick={() => setDetailTx(tx)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setDetailTx(tx);
                    }
                  }}
                  className="w-full cursor-pointer flex items-center gap-4 p-4 rounded-2xl border border-border bg-card hover:border-primary/30 transition-colors text-left"
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                      tx.status === "PENDING"
                        ? "bg-amber-900/30 border border-amber-700/30"
                        : tx.status === "FAILED"
                          ? "bg-red-900/20 border border-red-700/20"
                          : isCredit
                            ? "bg-emerald-900/40 border border-emerald-700/30"
                            : "bg-red-900/20 border border-red-700/20"
                    }`}
                  >
                    {tx.status === "PENDING" ? (
                      <Clock className="w-4 h-4 text-amber-400" />
                    ) : tx.status === "FAILED" ? (
                      <XCircle className="w-4 h-4 text-red-400" />
                    ) : isCredit ? (
                      <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4 text-red-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-foreground font-semibold text-sm">
                        {TYPE_LABELS[tx.type] ?? tx.type}
                      </p>
                      {tx.paymentProvider === "ZALOPAY" && (
                        <span className="rounded bg-[#0068ff]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#4d9cff]">
                          ZaloPay
                        </span>
                      )}
                    </div>
                    {tx.relatedContentTitle && (
                      <p className="text-muted-foreground text-xs truncate">
                        {tx.relatedContentTitle}
                      </p>
                    )}
                    {tx.externalOrderId && (
                      <p className="text-muted-foreground font-mono text-[11px] truncate">
                        Order: {tx.externalOrderId}
                      </p>
                    )}
                    <p className="text-muted-foreground text-xs">
                      {new Date(tx.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0 flex flex-col items-end gap-1">
                    <p
                      className={`font-bold text-sm ${
                        tx.status === "FAILED"
                          ? "text-muted-foreground line-through"
                          : isCredit
                            ? "text-emerald-400"
                            : "text-red-400"
                      }`}
                    >
                      {isCredit ? "+" : ""}
                      {formatVND(tx.amount)}
                    </p>
                    <div className="flex items-center gap-2">
                      {isPendingZaloPay && (
                        <>
                          <button
                            type="button"
                            disabled={verifyingId === tx.externalOrderId}
                            onClick={(e) => {
                              e.stopPropagation();
                              void verifyZaloPayOrder(tx.externalOrderId!, {
                                showBanner: true,
                                allowAutoPoll: false,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${
                                verifyingId === tx.externalOrderId
                                  ? "animate-spin"
                                  : ""
                              }`}
                            />
                            Verify
                          </button>
                          <button
                            type="button"
                            disabled={verifyingId === tx.externalOrderId}
                            onClick={(e) => {
                              e.stopPropagation();
                              void verifyZaloPayOrder(tx.externalOrderId!, {
                                showBanner: true,
                                allowAutoPoll: false,
                                cancelIfUnpaid: true,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                          >
                            <XCircle className="h-3 w-3" />
                            Cancel
                          </button>
                        </>
                      )}
                      <span
                        className={`text-[11px] font-semibold ${
                          tx.status === "COMPLETED"
                            ? "text-emerald-400"
                            : tx.status === "PENDING"
                              ? "text-amber-400"
                              : "text-red-400"
                        }`}
                      >
                        {tx.status}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Funds modal */}
      <Modal
        open={addOpen}
        onClose={() => !processing && setAddOpen(false)}
        title="Add Funds to Wallet"
        size="md"
      >
        {/* Payment Method Selector */}
        <div className="mb-5">
          <label className="text-xs font-semibold text-muted-foreground block mb-2">
            Payment Method
          </label>
          <div className={demoTopUpEnabled ? "grid grid-cols-2 gap-2.5" : "grid grid-cols-1 gap-2.5"}>
            <button
              type="button"
              onClick={() => setPaymentMethod("ZALOPAY")}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                paymentMethod === "ZALOPAY" || !demoTopUpEnabled
                  ? "border-[#0068ff] bg-[#0068ff]/10"
                  : "border-border bg-muted/50 hover:border-[#0068ff]/40"
              }`}
            >
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0068ff] text-white">
                <CreditCard className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-bold text-foreground">
                  ZaloPay
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  QR / App / ATM / Card
                </span>
              </span>
            </button>

            {demoTopUpEnabled && (
              <button
                type="button"
                onClick={() => setPaymentMethod("DEMO")}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                  paymentMethod === "DEMO"
                    ? "border-primary bg-primary/10"
                    : "border-border bg-muted/50 hover:border-primary/40"
                }`}
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground border border-border">
                  <Zap className="h-4 w-4 text-amber-400" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-foreground">
                    Demo Instant
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    Dev-only test top-up
                  </span>
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Preset amounts */}
        <div className="mb-4">
          <label className="text-xs font-semibold text-muted-foreground block mb-2">
            Select Amount
          </label>
          <div className="grid grid-cols-3 gap-2">
            {TOP_UP_AMOUNTS.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => {
                  setSelectedAmount(amt);
                  setCustomAmount("");
                }}
                className={`py-2.5 rounded-xl border text-sm font-semibold transition-colors ${
                  selectedAmount === amt
                    ? paymentMethod === "ZALOPAY"
                      ? "bg-[#0068ff] text-white border-[#0068ff]"
                      : "bg-primary text-white border-primary"
                    : "bg-muted border-border text-foreground hover:border-primary/50"
                }`}
              >
                {(amt / 1000).toFixed(0)}K VND
              </button>
            ))}
          </div>
        </div>

        {/* Custom amount */}
        <div className="mb-5">
          <label className="text-xs font-semibold text-muted-foreground block mb-2">
            Or enter custom amount (min 10,000 VND)
          </label>
          <input
            type="number"
            min="10000"
            max="50000000"
            step="1000"
            value={customAmount}
            onChange={(e) => {
              setCustomAmount(e.target.value);
              setSelectedAmount(null);
            }}
            placeholder="e.g. 75000"
            className="w-full px-4 py-2.5 rounded-xl bg-muted border border-border text-foreground focus:outline-none focus:border-primary/50 text-sm"
          />
        </div>

        {paymentMethod === "ZALOPAY" ? (
          <div className="mb-5 rounded-xl border border-[#0068ff]/25 bg-[#0068ff]/5 p-3 text-xs text-muted-foreground leading-relaxed">
            You will be redirected to the official{" "}
            <strong className="text-foreground">ZaloPay Payment Gateway</strong>{" "}
            (Sandbox) to complete payment via ZaloPay QR, ATM card, or Visa/Mastercard.
            Your wallet is credited automatically once verified.
          </div>
        ) : (
          <p className="text-xs text-muted-foreground italic mb-5">
            Simulated wallet top-up — credited immediately for quick offline testing.
          </p>
        )}

        <Button
          fullWidth
          onClick={handleAddFunds}
          loading={processing}
          disabled={!selectedAmount && !customAmount}
          className={
            paymentMethod === "ZALOPAY"
              ? "!bg-[#0068ff] hover:!bg-[#0055d4]"
              : undefined
          }
        >
          {paymentMethod === "ZALOPAY" ? (
            <>
              <ExternalLink className="h-4 w-4" /> Pay with ZaloPay
            </>
          ) : (
            "Confirm Demo Top Up"
          )}
        </Button>
      </Modal>

      {/* Transaction detail modal */}
      <Modal
        open={!!detailTx}
        onClose={() => setDetailTx(null)}
        title="Transaction Details"
        size="sm"
      >
        {detailTx && (
          <div className="space-y-3 text-sm">
            {[
              ["ID", detailTx.id],
              ["Type", TYPE_LABELS[detailTx.type] ?? detailTx.type],
              ["Status", detailTx.status],
              detailTx.paymentProvider
                ? ["Payment Provider", detailTx.paymentProvider]
                : null,
              detailTx.externalOrderId
                ? ["Order ID", detailTx.externalOrderId]
                : null,
              detailTx.gatewayTransId
                ? ["ZaloPay Trans ID", detailTx.gatewayTransId]
                : null,
              [
                "Amount",
                `${detailTx.amount > 0 ? "+" : ""}${formatVND(detailTx.amount)}`,
              ],
              ["Balance Before", formatVND(detailTx.balanceBefore)],
              ["Balance After", formatVND(detailTx.balanceAfter)],
              detailTx.relatedContentTitle
                ? ["Content", detailTx.relatedContentTitle]
                : null,
              detailTx.purchasedDurationHours
                ? ["Duration", `${detailTx.purchasedDurationHours}h`]
                : null,
              detailTx.reason ? ["Note", detailTx.reason] : null,
              ["Date", new Date(detailTx.createdAt).toLocaleString()],
            ]
              .filter((row): row is [string, string] => row !== null)
              .map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="text-foreground font-medium text-right break-all">
                    {value}
                  </span>
                </div>
              ))}

            {detailTx.status === "PENDING" &&
              detailTx.paymentProvider === "ZALOPAY" &&
              detailTx.externalOrderId && (
                <div className="pt-3 border-t border-border flex gap-2">
                  <Button
                    fullWidth
                    size="sm"
                    loading={verifyingId === detailTx.externalOrderId}
                    onClick={async () => {
                      await verifyZaloPayOrder(detailTx.externalOrderId!, {
                        showBanner: true,
                        allowAutoPoll: false,
                      });
                      setDetailTx(null);
                    }}
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Verify Status
                  </Button>
                  <Button
                    fullWidth
                    size="sm"
                    variant="danger"
                    disabled={verifyingId === detailTx.externalOrderId}
                    onClick={async () => {
                      await verifyZaloPayOrder(detailTx.externalOrderId!, {
                        showBanner: true,
                        allowAutoPoll: false,
                        cancelIfUnpaid: true,
                      });
                      setDetailTx(null);
                    }}
                  >
                    <XCircle className="h-3.5 w-3.5" /> Cancel Order
                  </Button>
                </div>
              )}
          </div>
        )}
      </Modal>
    </div>
  );
}
