import * as React from "react";
import { AlertCircle, Inbox, RefreshCw, ShieldAlert, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface StateProps {
  title: string;
  description?: string;
  icon?: React.ElementType;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  className,
}: StateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-md border border-dashed border-border bg-card/50 px-6 py-10 text-center",
        className
      )}
    >
      <div className="mb-3 rounded-md border border-border bg-background p-2.5 text-muted-foreground">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {description && (
        <p className="mt-1 max-w-md text-xs text-muted-foreground leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Unable to load data",
  description = "An unexpected error occurred while communicating with the server.",
  onRetry,
  className,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-md border border-destructive/30 bg-destructive/5 px-6 py-8 text-center",
        className
      )}
    >
      <AlertCircle className="h-6 w-6 text-destructive mb-2.5" />
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">{description}</p>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry} className="mt-4 gap-1.5">
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </Button>
      )}
    </div>
  );
}

export function PermissionDeniedState({
  title = "Access Restricted",
  description = "You do not have permission to view this academic resource.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <EmptyState
      icon={ShieldAlert}
      title={title}
      description={description}
    />
  );
}

export function ServiceUnavailableState({
  service = "Service",
  description = "This external service is currently offline. Unrelated platform features remain available.",
  onRetry,
}: {
  service?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <EmptyState
      icon={WifiOff}
      title={`${service} Unavailable`}
      description={description}
      action={
        onRetry ? (
          <Button type="button" variant="outline" size="sm" onClick={onRetry} className="gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" />
            Check Status
          </Button>
        ) : undefined
      }
    />
  );
}
