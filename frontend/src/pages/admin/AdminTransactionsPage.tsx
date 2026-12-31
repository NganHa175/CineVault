import { useState } from "react";
import {
  Search,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  RotateCcw,
} from "lucide-react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Modal } from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { Skeleton, TableRowsSkeleton } from "@/components/ui/Skeleton";
import { toast } from "sonner";
import { getErrorMessage } from "@/services/apiClient";
import {
  adjustUserWalletApi,
  getAdminTransactionsPage,
  getAllUsers,
  refundTransactionApi,
  type AdminTransaction,
} from "@/services/adminService";

const PAGE_SIZE = 20;

const TYPE_LABELS: Record<string, string> = {
  TOP_UP: "Top Up",
  MOVIE_UNLOCK: "Movie Unlock",
  EPISODE_UNLOCK: "Episode Unlock",
  SUBSCRIPTION_PAYMENT: "Premium Payment",
  ADMIN_ADJUSTMENT: "Admin Adjustment",
};

const REFUNDABLE_TYPES = new Set([
  "MOVIE_UNLOCK",
  "EPISODE_UNLOCK",
  "SUBSCRIPTION_PAYMENT",
]);

function isRefundableTx(tx: AdminTransaction): boolean {
  return (
    tx.status === "COMPLETED" &&
    REFUNDABLE_TYPES.has(tx.type) &&
    tx.amount < 0 &&
    !tx.isRefunded
  );
}

export default function AdminTransactionsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [detailTx, setDetailTx] = useState<AdminTransaction | null>(null);
  const [refundTarget, setRefundTarget] = useState<AdminTransaction | null>(
    null,
  );
  const [refundReason, setRefundReason] = useState("");
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustUser, setAdjustUser] = useState("");
  const [adjustDir, setAdjustDir] = useState<"increase" | "decrease">(
    "increase",
  );
  const [adjustAmt, setAdjustAmt] = useState("");
  const [adjustReason, setAdjustReason] = useState("");

  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      "admin",
      "transactions",
      page,
      PAGE_SIZE,
      typeFilter,
      statusFilter,
      search.trim(),
    ],
    queryFn: () =>
      getAdminTransactionsPage({
        page,
        limit: PAGE_SIZE,
        type: typeFilter || undefined,
        status: statusFilter || undefined,
        q: search.trim() || undefined,
      }),
    placeholderData: keepPreviousData,
  });

  const transactions = data?.transactions ?? [];
  const totalCount = data?.pagination.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const { data: users = [] } = useQuery({
    queryKey: ["admin", "users"],
    queryFn: getAllUsers,
  });

  const invalidateFinancialQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin"] });
    void queryClient.invalidateQueries({ queryKey: ["auth"] });
    void queryClient.invalidateQueries({ queryKey: ["wallet"] });
  };

  const adjustMutation = useMutation({
    mutationFn: () =>
      adjustUserWalletApi({
        userId: adjustUser,
        direction: adjustDir,
        amount: Number(adjustAmt),
        reason: adjustReason.trim(),
      }),
    onSuccess: (tx) => {
      toast.success(`Wallet adjusted for ${tx.userName ?? adjustUser}`);
      setAdjustOpen(false);
      setAdjustUser("");
      setAdjustAmt("");
      setAdjustReason("");
      setAdjustDir("increase");
      invalidateFinancialQueries();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const refundMutation = useMutation({
    mutationFn: () =>
      refundTransactionApi(refundTarget!.id, refundReason.trim()),
    onSuccess: (tx) => {
      toast.success(
        `Refunded ${tx.amount.toLocaleString("vi-VN")} VND to ${tx.userName ?? tx.userId}`,
      );
      setRefundTarget(null);
      setRefundReason("");
      setDetailTx(null);
      invalidateFinancialQueries();
    },
    onError: (err) => toast.error(getErrorMessage(err, "Refund failed")),
  });

  function handleAdjust() {
    if (
      !adjustUser ||
      !adjustAmt ||
      Number(adjustAmt) < 1000 ||
      !adjustReason.trim()
    ) {
      toast.error("Fill all fields (minimum 1,000 VND)");
      return;
    }
    adjustMutation.mutate();
  }

  function handleConfirmRefund() {
    if (!refundTarget) return;
    if (refundReason.trim().length < 2) {
      toast.error("Please enter a reason for the refund");
      return;
    }
    refundMutation.mutate();
  }

  const getUserName = (tx: AdminTransaction) =>
    tx.userName ?? users.find((u) => u.id === tx.userId)?.name ?? tx.userId;

  return (
    <div>
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <h1 className="text-2xl font-bold text-foreground">
          Transaction Management
        </h1>
        <Button onClick={() => setAdjustOpen(true)} variant="secondary">
          Admin Adjustment
        </Button>
      </div>

      <div className="flex flex-wrap gap-3 mb-6">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Transaction ID, user, or title..."
            className="pl-9 pr-4 py-2 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:border-primary/50 w-60"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none"
        >
          <option value="">All Types</option>
          {Object.entries(TYPE_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none"
        >
          <option value="">All Statuses</option>
          <option value="COMPLETED">Completed</option>
          <option value="FAILED">Failed</option>
          <option value="PENDING">Pending</option>
        </select>
        <span className="ml-auto text-sm text-muted-foreground self-center">
          {isLoading ? (
            <Skeleton className="h-4 w-24 inline-block align-middle rounded-md" />
          ) : (
            `${totalCount} transactions`
          )}
        </span>
      </div>

      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[700px]">
            <thead>
              <tr className="border-b border-border">
                {[
                  "ID",
                  "User",
                  "Type",
                  "Amount",
                  "Balance After",
                  "Status",
                  "Date",
                  "",
                ].map((h, i) => (
                  <th
                    key={i}
                    className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <TableRowsSkeleton rows={6} columns={8} />
              ) : transactions.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-10 text-center text-sm text-muted-foreground"
                  >
                    No transactions match the current filters.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr
                    key={tx.id}
                    className="border-b border-border/50 hover:bg-muted/20"
                  >
                    <td className="px-4 py-3 text-muted-foreground font-mono text-xs">
                      {tx.id.slice(0, 8)}
                    </td>
                    <td className="px-4 py-3 text-foreground text-sm">
                      {getUserName(tx)}
                    </td>
                    <td className="px-4 py-3 text-foreground text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{TYPE_LABELS[tx.type] ?? tx.type}</span>
                        {tx.paymentProvider === "REFUND" && (
                          <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-bold text-blue-400">
                            REFUND
                          </span>
                        )}
                        {tx.isRefunded && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-400">
                            Refunded
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className={`px-4 py-3 font-semibold text-sm ${
                        tx.amount > 0 ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      {tx.amount > 0 ? "+" : ""}
                      {tx.amount.toLocaleString("vi-VN")} VND
                    </td>
                    <td className="px-4 py-3 text-foreground text-sm">
                      {tx.balanceAfter.toLocaleString("vi-VN")} VND
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                          tx.status === "COMPLETED"
                            ? "bg-emerald-900/40 text-emerald-400"
                            : tx.status === "FAILED"
                              ? "bg-red-900/40 text-red-400"
                              : "bg-amber-900/40 text-amber-400"
                        }`}
                      >
                        {tx.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground text-xs">
                      {new Date(tx.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {isRefundableTx(tx) && (
                          <button
                            type="button"
                            title="Refund transaction"
                            onClick={() => {
                              setRefundTarget(tx);
                              setRefundReason("");
                            }}
                            className="h-7 px-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 transition-colors inline-flex items-center gap-1 text-[11px] font-semibold"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Refund
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailTx(tx)}
                          className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors"
                          title="View details"
                        >
                          <ChevronRight className="w-3.5 h-3.5 text-foreground" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Server-side pagination footer */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
            <span>
              Page <strong className="text-foreground">{page}</strong> of{" "}
              <strong className="text-foreground">{totalPages}</strong> ·{" "}
              {totalCount} total
              {isFetching && !isLoading ? " · Updating..." : ""}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted px-2.5 py-1.5 font-medium text-foreground hover:bg-muted/70 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted px-2.5 py-1.5 font-medium text-foreground hover:bg-muted/70 disabled:opacity-40"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Detail modal */}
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
              ["User", getUserName(detailTx)],
              ["Type", TYPE_LABELS[detailTx.type] ?? detailTx.type],
              ["Status", detailTx.status],
              detailTx.paymentProvider
                ? ["Provider", detailTx.paymentProvider]
                : null,
              detailTx.externalOrderId
                ? ["Reference", detailTx.externalOrderId]
                : null,
              [
                "Amount",
                `${detailTx.amount > 0 ? "+" : ""}${detailTx.amount.toLocaleString("vi-VN")} VND`,
              ],
              [
                "Balance Before",
                `${detailTx.balanceBefore.toLocaleString("vi-VN")} VND`,
              ],
              [
                "Balance After",
                `${detailTx.balanceAfter.toLocaleString("vi-VN")} VND`,
              ],
              detailTx.relatedContentTitle
                ? ["Content", detailTx.relatedContentTitle]
                : null,
              detailTx.purchasedDurationHours
                ? ["Duration", `${detailTx.purchasedDurationHours}h`]
                : null,
              detailTx.reason ? ["Reason", detailTx.reason] : null,
              detailTx.isRefunded ? ["Refund Status", "Already Refunded"] : null,
              ["Date", new Date(detailTx.createdAt).toLocaleString()],
            ]
              .filter((row): row is [string, string] => row !== null)
              .map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4">
                  <span className="text-muted-foreground">{k}</span>
                  <span className="text-foreground font-medium text-right break-all">
                    {v}
                  </span>
                </div>
              ))}

            {isRefundableTx(detailTx) && (
              <div className="pt-3 border-t border-border">
                <Button
                  fullWidth
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setRefundTarget(detailTx);
                    setRefundReason("");
                  }}
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Refund This Purchase
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Refund confirmation modal */}
      <Modal
        open={!!refundTarget}
        onClose={() => !refundMutation.isPending && setRefundTarget(null)}
        title="Refund Purchase Transaction"
        size="sm"
      >
        {refundTarget && (
          <div className="space-y-4">
            <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-900/20 border border-amber-700/30">
              <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" />
              <p className="text-amber-200 text-xs leading-relaxed">
                This will credit{" "}
                <strong>
                  {Math.abs(refundTarget.amount).toLocaleString("vi-VN")} VND
                </strong>{" "}
                back to <strong>{getUserName(refundTarget)}</strong>&apos;s
                wallet and immediately revoke the unlocked content or Premium
                access tied to this transaction. Each transaction can only be
                refunded once.
              </p>
            </div>
            <div className="text-xs space-y-1 rounded-xl bg-muted/50 border border-border p-3">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Original Tx</span>
                <span className="font-mono text-foreground">
                  {refundTarget.id.slice(0, 12)}
                </span>
              </div>
              {refundTarget.relatedContentTitle && (
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Item</span>
                  <span className="text-foreground font-medium truncate">
                    {refundTarget.relatedContentTitle}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Refund Amount</span>
                <span className="text-emerald-400 font-bold">
                  +{Math.abs(refundTarget.amount).toLocaleString("vi-VN")} VND
                </span>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1.5">
                Refund Reason *
              </label>
              <textarea
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="e.g. Duplicate unlock, playback issue, customer request..."
                rows={2}
                className="w-full px-3.5 py-2.5 rounded-xl bg-muted border border-border text-foreground focus:outline-none focus:border-primary/50 text-sm resize-none"
              />
            </div>
            <div className="flex gap-3">
              <Button
                fullWidth
                variant="ghost"
                disabled={refundMutation.isPending}
                onClick={() => setRefundTarget(null)}
              >
                Cancel
              </Button>
              <Button
                fullWidth
                loading={refundMutation.isPending}
                onClick={handleConfirmRefund}
              >
                <RotateCcw className="w-4 h-4" /> Confirm Refund
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Admin adjustment modal */}
      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title="Admin Wallet Adjustment"
        size="sm"
      >
        <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-900/20 border border-amber-700/30 mb-5">
          <AlertTriangle className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" />
          <p className="text-amber-200 text-xs leading-relaxed">
            This directly modifies a user&apos;s wallet balance for manual
            top-ups or compensation. To reverse a purchase, use the Refund
            button on the original transaction row.
          </p>
        </div>
        <div className="space-y-4 mb-6">
          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-2">
              User
            </label>
            <select
              value={adjustUser}
              onChange={(e) => setAdjustUser(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-muted border border-border text-sm text-foreground focus:outline-none"
            >
              <option value="">Select user...</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email}) ·{" "}
                  {u.walletBalance.toLocaleString("vi-VN")} VND
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-2">
              Direction
            </label>
            <div className="flex gap-2">
              {(["increase", "decrease"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setAdjustDir(d)}
                  className={`flex-1 py-2 rounded-xl text-sm font-medium transition-colors ${
                    adjustDir === d
                      ? "bg-primary text-white"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {d.charAt(0).toUpperCase() + d.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-2">
              Amount (VND)
            </label>
            <input
              type="number"
              min="1000"
              value={adjustAmt}
              onChange={(e) => setAdjustAmt(e.target.value)}
              placeholder="e.g. 10000"
              className="w-full px-4 py-2.5 rounded-xl bg-muted border border-border text-foreground focus:outline-none focus:border-primary/50 text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-2">
              Reason
            </label>
            <textarea
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              placeholder="Reason for adjustment..."
              rows={2}
              className="w-full px-4 py-2.5 rounded-xl bg-muted border border-border text-foreground focus:outline-none focus:border-primary/50 text-sm resize-none"
            />
          </div>
        </div>
        <div className="flex gap-3">
          <Button
            fullWidth
            variant="ghost"
            onClick={() => setAdjustOpen(false)}
          >
            Cancel
          </Button>
          <Button
            fullWidth
            loading={adjustMutation.isPending}
            onClick={handleAdjust}
          >
            Confirm Adjustment
          </Button>
        </div>
      </Modal>
    </div>
  );
}
