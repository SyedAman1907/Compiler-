"use client";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ShieldAlert, ShieldCheck, Clock, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

interface StudentAntiCheatingStatusPanelProps {
  regNo: string;
  mode: "PRACTICE" | "LAB" | "CONTEST";
  isSuspended: boolean;
  violationCount: number;
  maxViolations: number;
  compilerAccessStatus?: "ACTIVE" | "REVIEW_LOCKED" | "SUSPENDED" | "ACTIVE_AFTER_EXPIRY";
  suspensionExpiresAt?: string | null;
  lastViolation?: {
    type: string;
    timestamp: string;
    reviewStatus: string;
    reviewNotes?: string | null;
    reviewedAt?: string | null;
  } | null;
  onRefresh?: () => void;
}

export function StudentAntiCheatingStatusPanel({
  regNo,
  mode,
  isSuspended,
  violationCount,
  maxViolations,
  compilerAccessStatus,
  suspensionExpiresAt,
  lastViolation,
  onRefresh,
}: StudentAntiCheatingStatusPanelProps) {
  const [statusColor, setStatusColor] = useState<"green" | "amber" | "red">("green");
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (compilerAccessStatus === "SUSPENDED" || isSuspended) {
      setStatusColor("red");
    } else if (lastViolation?.reviewStatus === "PENDING" || violationCount > 0) {
      setStatusColor("amber");
    } else {
      setStatusColor("green");
    }

    if (suspensionExpiresAt) {
      const expMs = new Date(suspensionExpiresAt).getTime();
      const remaining = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
      setRemainingSeconds(remaining);
      if (remaining <= 0) {
        setStatusColor("green");
      }
    } else {
      setRemainingSeconds(null);
    }
  }, [isSuspended, violationCount, maxViolations, compilerAccessStatus, suspensionExpiresAt, lastViolation]);

  const remainingDisplay = useCallback(() => {
    if (remainingSeconds === null) return "-";
    const h = Math.floor(remainingSeconds / 3600);
    const m = Math.floor((remainingSeconds % 3600) / 60);
    const s = remainingSeconds % 60;
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }, [remainingSeconds]);

  const statusLabel = useCallback(() => {
    if (compilerAccessStatus === "SUSPENDED" || isSuspended) {
      return "SUSPENDED";
    }
    if (lastViolation?.reviewStatus === "PENDING") {
      return "PENDING_REVIEW";
    }
    if (lastViolation?.reviewStatus === "DISMISSED") {
      return "ACCESS_RESTORED";
    }
    if (violationCount > 0) {
      return "WARNING";
    }
    return "ACTIVE";
  }, [isSuspended, compilerAccessStatus, violationCount, lastViolation]);

  return (
    <Card className="border-t border-b">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Anti-Cheating Status
        </CardTitle>
        <div className="flex items-center gap-1">
          <Badge variant={statusColor === "green" ? "success" : statusColor === "amber" ? "warning" : "destructive"} className="text-xs uppercase tracking-wider">
            {statusLabel()}
          </Badge>
          {remainingSeconds != null && compilerAccessStatus === "SUSPENDED" && (
            <span className="text-[10px] font-mono text-muted-foreground">{remainingDisplay()}</span>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Violations</span>
            <span className="font-mono font-semibold">{violationCount}/{maxViolations}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Session</span>
            <span className="font-mono font-semibold capitalize">{mode.toLowerCase()}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Reg No</span>
            <span className="font-mono font-semibold">{regNo || "-"}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Last Event</span>
            <span className="font-mono font-semibold">{lastViolation?.type || "—"}</span>
          </div>
        </div>

        {lastViolation && (
          <div className="border rounded p-2 bg-muted/50 space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Recorded:</span>
              <span className="font-mono">{new Date(lastViolation.timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</span>
            </div>
            <div className="flex justify-between text-xs">
              <span className="text-muted-foreground">Review:</span>
              <span className="font-mono capitalize">{lastViolation.reviewStatus}</span>
            </div>
            {lastViolation.reviewNotes && (
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Note:</span>
                <span className="font-mono break-all">{lastViolation.reviewNotes}</span>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
          <span>Auto-restores after 24-hour suspension</span>
          {onRefresh && (
            <button
              onClick={() => void onRefresh()}
              className="text-xs hover:text-[#FF6D24] underline underline-offset-4"
            >
              Refresh
            </button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
