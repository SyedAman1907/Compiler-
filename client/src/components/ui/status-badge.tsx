import { cn } from "@/lib/utils";

type StatusVariant =
  | "neutral"
  | "success"
  | "warning"
  | "danger"
  | "accent"
  | "info";

const STATUS_STYLES: Record<StatusVariant, string> = {
  neutral: "bg-secondary text-secondary-foreground border-border",
  success: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
  warning: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
  danger: "bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800",
  accent: "bg-accent/15 text-foreground border-accent/40",
  info: "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800",
};

const DOT_STYLES: Record<StatusVariant, string> = {
  neutral: "bg-muted-foreground",
  success: "bg-emerald-600",
  warning: "bg-amber-600",
  danger: "bg-red-600",
  accent: "bg-accent",
  info: "bg-sky-600",
};

export interface StatusBadgeProps {
  label: string;
  variant?: StatusVariant;
  dot?: boolean;
  className?: string;
}

export function StatusBadge({ label, variant = "neutral", dot = false, className }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        STATUS_STYLES[variant],
        className
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 rounded-full", DOT_STYLES[variant])} />}
      {label}
    </span>
  );
}
