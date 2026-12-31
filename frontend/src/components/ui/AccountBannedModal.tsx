import { Mail, ShieldAlert } from "lucide-react";
import Button from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import type { AccountBannedNotice } from "@/services/apiClient";

interface AccountBannedModalProps {
  notice: AccountBannedNotice | null;
  onClose: () => void;
}

export function AccountBannedModal({
  notice,
  onClose,
}: AccountBannedModalProps) {
  const supportHref = notice
    ? `mailto:${notice.contactEmail}?subject=${encodeURIComponent("CineVault Account Ban Appeal")}`
    : "#";

  return (
    <Modal
      open={Boolean(notice)}
      onClose={onClose}
      title="Account Banned"
      size="md"
    >
      {notice && (
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-red-500/30 bg-red-500/15 text-red-400">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                Access to your CineVault account has been suspended
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {notice.forcedLogout
                  ? "You have been automatically signed out of your active session."
                  : "You cannot sign in while this account remains locked."}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm leading-relaxed text-foreground">
            <p>
              Your account has been banned for{" "}
              <span className="font-semibold text-red-400 break-words">
                &ldquo;{notice.banReason}&rdquo;
              </span>
              , please contact{" "}
              <a
                href={supportHref}
                className="font-semibold text-primary underline underline-offset-2 hover:text-primary/80"
              >
                {notice.contactEmail}
              </a>{" "}
              to appeal or request an account review.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <a
              href={supportHref}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-muted px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted/70"
            >
              <Mail className="h-4 w-4 text-primary" />
              Contact Support
            </a>
            <Button type="button" onClick={onClose}>
              I Understand
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
