import { cn } from "@/lib/utils";

interface SelectOption {
  label: string;
  value: string;
}

interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  /** card = nen bg-card (bang admin); muted = nen bg-muted (filter nho) */
  style?: "card" | "muted";
  className?: string;
}

/** Select native styled theo design system - thay the cac <select> viet tay lap lai. */
export function Select({ value, onChange, options, style = "card", className }: SelectProps) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "px-3 py-2 rounded-xl border text-sm text-foreground focus:outline-none focus:border-primary/50",
        style === "card" ? "bg-card border-border" : "bg-muted border-border",
        className
      )}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}