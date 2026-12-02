import { cn } from "@/lib/utils";

type StatusVariant = "success" | "warning" | "danger" | "info" | "muted";

const variantClasses: Record<StatusVariant, string> = {
  success: "bg-emerald-900/40 text-emerald-400 border border-emerald-700/40",
  warning: "bg-amber-900/30 text-amber-400 border border-amber-700/40",
  danger: "bg-red-900/40 text-red-400 border border-red-700/40",
  info: "bg-blue-900/30 text-blue-400 border border-blue-700/40",
  muted: "bg-muted text-muted-foreground border border-border",
};

interface StatusBadgeProps {
  children: React.ReactNode;
  variant?: StatusVariant;
  className?: string;
}

/** Pill trang thai (PUBLISHED/HIDDEN/FREE/LOCKED/ACTIVE/COMPLETED...) - huy cac span violet tay. */
export function StatusBadge({ children, variant = "muted", className }: StatusBadgeProps) {
  return (
    <span className={cn("text-xs px-2 py-0.5 rounded-full font-semibold", variantClasses[variant], className)}>
      {children}
    </span>
  );
}