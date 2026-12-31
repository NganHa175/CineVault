import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ChevronRight,
  Crown,
  Lock,
  Search,
  ShieldAlert,
  Unlock,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Skeleton, TableRowsSkeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/hooks/useAuth";
import { DEFAULT_SUPPORT_EMAIL, getErrorMessage } from "@/services/apiClient";
import {
  getAllTransactions,
  getAllUsers,
  updateUserStatusApi,
} from "@/services/adminService";
import type { User } from "@/types";

const QUICK_BAN_REASONS = [
  "Violation of Terms of Service",
  "Suspicious payment or refund abuse",
  "Unauthorized account sharing",
  "Fraudulent or abusive activity",
] as const;

export default function AdminUsersPage() {
  const { currentUser } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [premFilter, setPremFilter] = useState("");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [banTarget, setBanTarget] = useState<User | null>(null);
  const [banReason, setBanReason] = useState("");
  const [banError, setBanError] = useState<string | null>(null);
  const [unlockTarget, setUnlockTarget] = useState<User | null>(null);

  const { data: users = [], isLoading } = useQuery({
    queryKey: ["admin", "users"],
    queryFn: getAllUsers,
  });

  const { data: transactions = [] } = useQuery({
    queryKey: ["admin", "transactions"],
    queryFn: getAllTransactions,
  });

  const statusMutation = useMutation({
    mutationFn: ({
      userId,
      status,
      reason,
    }: {
      userId: string;
      status: "ACTIVE" | "LOCKED";
      reason?: string;
    }) => updateUserStatusApi(userId, status, reason),
    onSuccess: (res, vars) => {
      if (vars.status === "LOCKED") {
        const forcedLabel =
          res.forcedLogoutSessions > 0
            ? ` (forced logout sent to ${res.forcedLogoutSessions} active session${res.forcedLogoutSessions > 1 ? "s" : ""})`
            : "";
        toast.success(`Account locked${forcedLabel}`);
        setBanTarget(null);
        setBanReason("");
        setBanError(null);
      } else {
        toast.success("Account unlocked");
        setUnlockTarget(null);
      }
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const selectedUser = selectedUserId
    ? (users.find((u) => u.id === selectedUserId) ?? null)
    : null;

  const filtered = users.filter((u) => {
    if (
      search &&
      !u.name.toLowerCase().includes(search.toLowerCase()) &&
      !u.email.toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    if (roleFilter && u.role !== roleFilter) return false;
    if (premFilter && u.premium.status !== premFilter) return false;
    return true;
  });

  function handleLockAction(u: User) {
    if (u.accountStatus === "ACTIVE") {
      setBanTarget(u);
      setBanReason("");
      setBanError(null);
    } else {
      setUnlockTarget(u);
    }
  }

  function handleConfirmBan(event: FormEvent) {
    event.preventDefault();
    if (!banTarget) return;
    const trimmed = banReason.trim();
    if (trimmed.length < 2) {
      setBanError(
        "Please enter a ban message/reason for this user (at least 2 characters).",
      );
      return;
    }
    setBanError(null);
    statusMutation.mutate({
      userId: banTarget.id,
      status: "LOCKED",
      reason: trimmed,
    });
  }

  function handleConfirmUnlock() {
    if (!unlockTarget) return;
    statusMutation.mutate({
      userId: unlockTarget.id,
      status: "ACTIVE",
    });
  }

  const userTx = selectedUser
    ? transactions.filter((t) => t.userId === selectedUser.id)
    : [];

  const trimmedBanReason = banReason.trim();

  return (
    <div>
      <h1 className="text-2xl font-bold text-foreground mb-6">
        User Management
      </h1>

      <div className="flex flex-wrap gap-3 mb-6">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name or email..."
            className="pl-9 pr-4 py-2 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none focus:border-primary/50 w-56"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none"
        >
          <option value="">All Roles</option>
          <option value="USER">User</option>
          <option value="ADMIN">Admin</option>
        </select>
        <select
          value={premFilter}
          onChange={(e) => setPremFilter(e.target.value)}
          className="px-3 py-2 rounded-xl bg-card border border-border text-sm text-foreground focus:outline-none"
        >
          <option value="">All Premium</option>
          <option value="ACTIVE">Premium Active</option>
          <option value="EXPIRED">Premium Expired</option>
          <option value="NONE">No Premium</option>
        </select>
        <span className="ml-auto text-sm text-muted-foreground self-center">
          {isLoading ? (
            <Skeleton className="h-4 w-16 inline-block align-middle rounded-md" />
          ) : (
            `${filtered.length} users`
          )}
        </span>
      </div>

      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="border-b border-border">
                {[
                  "Name",
                  "Email",
                  "Role",
                  "Premium",
                  "Status",
                  "Balance",
                  "Actions",
                ].map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <TableRowsSkeleton rows={6} columns={7} />
              ) : (
                filtered.map((u) => (
                  <tr
                    key={u.id}
                    className="border-b border-border/50 hover:bg-muted/20"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center flex-shrink-0">
                          <span className="text-primary text-xs font-bold">
                            {u.name[0]}
                          </span>
                        </div>
                        <span className="text-foreground font-medium">
                          {u.name}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground text-xs">
                      {u.email}
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-foreground">
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {u.premium.status === "ACTIVE" ? (
                        <span className="flex items-center gap-1 text-xs text-amber-400">
                          <Crown className="w-3 h-3" />
                          Active
                        </span>
                      ) : u.premium.status === "EXPIRED" ? (
                        <span className="text-xs text-muted-foreground">
                          Expired
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                            u.accountStatus === "ACTIVE"
                              ? "bg-emerald-900/40 text-emerald-400"
                              : "bg-red-900/40 text-red-400"
                          }`}
                        >
                          {u.accountStatus}
                        </span>
                        {u.accountStatus === "LOCKED" && u.banReason && (
                          <span
                            title={u.banReason}
                            className="max-w-[180px] truncate text-[11px] text-red-400/80"
                          >
                            {u.banReason}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-foreground text-xs">
                      {u.walletBalance.toLocaleString("vi-VN")} VND
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={u.id === currentUser?.id}
                          onClick={() => handleLockAction(u)}
                          className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                          title={
                            u.id === currentUser?.id
                              ? "Cannot lock your own admin account"
                              : u.accountStatus === "ACTIVE"
                                ? "Lock account (requires ban reason)"
                                : "Unlock account"
                          }
                        >
                          {u.accountStatus === "ACTIVE" ? (
                            <Lock className="w-3.5 h-3.5 text-foreground" />
                          ) : (
                            <Unlock className="w-3.5 h-3.5 text-foreground" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedUserId(u.id)}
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
      </div>

      {/* Mandatory Ban / Lock Reason Modal */}
      <Modal
        open={Boolean(banTarget)}
        onClose={() => {
          if (statusMutation.isPending) return;
          setBanTarget(null);
          setBanReason("");
          setBanError(null);
        }}
        title="Lock User Account"
        size="md"
      >
        {banTarget && (
          <form onSubmit={handleConfirmBan} className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/60 p-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/15 border border-red-500/30 text-red-400">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">
                  {banTarget.name}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {banTarget.email} · {banTarget.role}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p className="leading-relaxed">
                If this user is currently signed in, they will be{" "}
                <strong className="font-semibold text-amber-100">
                  forcibly logged out immediately
                </strong>{" "}
                and shown your ban message.
              </p>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="admin-ban-reason"
                  className="text-xs font-semibold text-foreground"
                >
                  Ban Reason / Message to User{" "}
                  <span className="text-red-400">*</span>
                </label>
                <span className="text-[11px] text-muted-foreground">
                  {banReason.length}/500
                </span>
              </div>
              <textarea
                id="admin-ban-reason"
                rows={3}
                maxLength={500}
                required
                value={banReason}
                onChange={(e) => {
                  setBanReason(e.target.value);
                  if (banError) setBanError(null);
                }}
                placeholder="Explain why this account is being banned (mandatory)..."
                className="w-full rounded-xl border border-border bg-muted px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none resize-none"
              />
              {banError && (
                <p className="mt-1 text-xs font-medium text-red-400">
                  {banError}
                </p>
              )}

              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK_BAN_REASONS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setBanReason(preset);
                      setBanError(null);
                    }}
                    className="rounded-lg border border-border bg-muted/70 px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-3">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-red-400">
                Popup Preview Shown to User
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Your account has been banned for{" "}
                <span className="font-semibold text-foreground">
                  &ldquo;{trimmedBanReason || "[reason]"}&rdquo;
                </span>
                , please contact{" "}
                <span className="font-semibold text-primary">
                  {DEFAULT_SUPPORT_EMAIL}
                </span>{" "}
                to appeal or request an account review.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                disabled={statusMutation.isPending}
                onClick={() => {
                  setBanTarget(null);
                  setBanReason("");
                  setBanError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="danger"
                loading={statusMutation.isPending}
                disabled={trimmedBanReason.length < 2}
              >
                <Lock className="h-4 w-4" />
                Lock Account
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Unlock Confirmation Modal */}
      <Modal
        open={Boolean(unlockTarget)}
        onClose={() => !statusMutation.isPending && setUnlockTarget(null)}
        title="Unlock User Account"
        size="sm"
      >
        {unlockTarget && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Restore sign-in and streaming access for{" "}
              <span className="font-semibold text-foreground">
                {unlockTarget.name}
              </span>{" "}
              ({unlockTarget.email})?
            </p>
            {unlockTarget.banReason && (
              <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs">
                <p className="mb-1 font-semibold text-red-400">
                  Previous Ban Reason
                </p>
                <p className="text-foreground/90">{unlockTarget.banReason}</p>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                disabled={statusMutation.isPending}
                onClick={() => setUnlockTarget(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                loading={statusMutation.isPending}
                onClick={handleConfirmUnlock}
              >
                <Unlock className="h-4 w-4" />
                Unlock Account
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* User detail modal */}
      <Modal
        open={Boolean(selectedUser)}
        onClose={() => setSelectedUserId(null)}
        title={selectedUser?.name ?? ""}
        size="md"
      >
        {selectedUser && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-sm">
              {[
                ["Email", selectedUser.email],
                ["Role", selectedUser.role],
                ["Status", selectedUser.accountStatus],
                [
                  "Wallet",
                  `${selectedUser.walletBalance.toLocaleString("vi-VN")} VND`,
                ],
                ["Premium", selectedUser.premium.status],
                [
                  "Member Since",
                  new Date(selectedUser.createdAt).toLocaleDateString(),
                ],
              ].map(([k, v]) => (
                <div key={k} className="p-3 rounded-xl bg-muted">
                  <p className="text-muted-foreground text-xs mb-0.5">{k}</p>
                  <p className="text-foreground font-medium text-sm">{v}</p>
                </div>
              ))}
            </div>

            {selectedUser.accountStatus === "LOCKED" && (
              <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-3.5 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wider text-red-400 mb-1">
                  Ban Message Sent to User
                </p>
                <p className="text-foreground break-words">
                  {selectedUser.banReason || "No ban reason recorded."}
                </p>
                {selectedUser.bannedAt && (
                  <p className="mt-1.5 text-[11px] text-muted-foreground">
                    Locked on{" "}
                    {new Date(selectedUser.bannedAt).toLocaleString()}
                  </p>
                )}
              </div>
            )}

            <div>
              <p className="text-foreground font-semibold text-sm mb-2">
                Recent Transactions
              </p>
              {userTx.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  No transactions.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {userTx.slice(0, 8).map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between p-2 rounded-lg bg-muted text-xs"
                    >
                      <span className="text-muted-foreground">
                        {tx.type.replace(/_/g, " ")} ·{" "}
                        {new Date(tx.createdAt).toLocaleDateString()}
                      </span>
                      <span
                        className={
                          tx.amount > 0
                            ? "text-emerald-400 font-semibold"
                            : "text-red-400 font-semibold"
                        }
                      >
                        {tx.amount > 0 ? "+" : ""}
                        {tx.amount.toLocaleString("vi-VN")} VND
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {selectedUser.id !== currentUser?.id && (
              <div className="flex justify-end border-t border-border pt-3">
                <Button
                  type="button"
                  size="sm"
                  variant={
                    selectedUser.accountStatus === "ACTIVE"
                      ? "danger"
                      : "secondary"
                  }
                  onClick={() => handleLockAction(selectedUser)}
                >
                  {selectedUser.accountStatus === "ACTIVE" ? (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      Lock Account
                    </>
                  ) : (
                    <>
                      <Unlock className="h-3.5 w-3.5" />
                      Unlock Account
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
