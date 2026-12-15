import * as React from "react";
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

type AlertVariant = "default" | "destructive" | "success" | "warning";

const VARIANT_STYLES: Record<AlertVariant, string> = {
  default: "border-border bg-card text-foreground",
  destructive: "border-destructive/40 bg-destructive/10 text-destructive dark:bg-destructive/20 dark:text-red-300",
  success: "border-emerald-600/30 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  warning: "border-accent/40 bg-accent/10 text-foreground dark:bg-accent/20",
};

const VARIANT_ICONS: Record<AlertVariant, React.ElementType> = {
  default: Info,
  destructive: AlertCircle,
  success: CheckCircle2,
  warning: AlertTriangle,
};

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  title?: string;
}

export function Alert({ variant = "default", title, className, children, ...props }: AlertProps) {
  const Icon = VARIANT_ICONS[variant];
  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm leading-snug",
        VARIANT_STYLES[variant],
        className
      )}
      {...props}
    >
      <Icon className="h-4 w-4 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        {title && <p className="font-semibold mb-0.5">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}
