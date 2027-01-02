"use client";

import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Loader2, Pause, Play, Plus, RefreshCw, StopCircle } from "lucide-react";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { getSocket } from "@/services/socket";
import { toast } from "sonner";

function badgeVariant(status: string): "success" | "warning" | "destructive" | "secondary" {
  const s = String(status || "").toUpperCase();
  if (s === "ACTIVE" || s === "ONGOING") return "success";
  if (s === "PAUSED" || s === "FEEDBACK_OPEN") return "warning";
  if (s === "ENDED" || s === "CANCELLED" || s === "MISSED") return "destructive";
  return "secondary";
}

export function FacultyLabSessions() {
  const token = useAuthStore((s) => s.token);
  const [loading, setLoading] = useState(true);
  const [labs, setLabs] = useState<any[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [endTarget, setEndTarget] = useState<any | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/faculty/lab-sessions");
      setLabs(res.data?.data || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to load laboratory sessions");
      setLabs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (!token) return;
    const sock = getSocket(token);
    const onUpdate = () => {
      void loadSessions();
    };
    sock.on("lab:session:updated", onUpdate);
    sock.on("connect", onUpdate);
    return () => {
      sock.off("lab:session:updated", onUpdate);
      sock.off("connect", onUpdate);
    };
  }, [token, loadSessions]);

  const runAction = async (id: string, action: "start" | "pause" | "resume" | "end") => {
    if (busyId) return;
    setBusyId(`${id}:${action}`);
    try {
      const res = await api.post(`/portal/hod/lab-schedules/${id}/${action}`);
      const alreadyEnded = res.data?.data?.alreadyEnded;
      if (action === "end") {
        toast.success(
          alreadyEnded
            ? "Session was already ended — laboratory programs remain locked."
            : "Laboratory session ended — assigned programs are now locked."
        );
        setEndTarget(null);
      } else if (action === "pause") {
        toast.success("Laboratory session paused — execution temporarily locked.");
      } else if (action === "resume") {
        toast.success("Laboratory session resumed — eligible programs unlocked.");
      } else {
        toast.success("Laboratory session started — eligible programs unlocked.");
      }
      await loadSessions();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.error ||
          err?.response?.data?.message ||
          `Failed to ${action} laboratory session`
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <PageShell title="Lab Sessions" subtitle="Create, start, pause, resume and end your assigned laboratory sessions">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex gap-2">
          <Button asChild className="bg-[#2D493B] hover:bg-[#233b2f] text-white">
            <Link to="/faculty/live-labs?create=1">
              <Plus className="mr-2 h-4 w-4" /> Create Lab Session
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/faculty/live-labs">Manage Scheduling &amp; Questions</Link>
          </Button>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void loadSessions()}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : labs.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-muted-foreground text-sm">
          <p>No laboratory sessions found for your assigned sections yet.</p>
          <Button asChild size="sm" className="bg-[#2D493B] text-white">
            <Link to="/faculty/live-labs?create=1">
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Create Your First Session
            </Link>
          </Button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Session Title</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Section / Group</TableHead>
                <TableHead>Start Time (IST)</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {labs.map((lab) => {
                const st = String(lab.status || "").toUpperCase();
                const isActive = st === "ACTIVE" || st === "ONGOING" || st === "FEEDBACK_OPEN";
                const isPaused = st === "PAUSED";
                const isScheduled = st === "SCHEDULED";
                const isEnded = st === "ENDED" || st === "COMPLETED" || st === "CANCELLED" || st === "RESCHEDULED";

                return (
                  <TableRow key={lab.id}>
                    <TableCell className="font-medium text-xs">
                      {lab.title}
                      {lab.weekNumber ? <span className="ml-1.5 text-[10px] text-muted-foreground">(W{lab.weekNumber})</span> : null}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{lab.subjectCode || lab.subject || "Lab"}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {lab.section || "—"} {lab.group && lab.group !== "All" ? `(${lab.group})` : ""}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{lab.startTime || "—"}</TableCell>
                    <TableCell>
                      <Badge variant={badgeVariant(st)}>{st}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {isScheduled && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            disabled={busyId !== null}
                            onClick={() => void runAction(lab.id, "start")}
                          >
                            <Play className="h-3 w-3 mr-1" /> Start
                          </Button>
                        )}
                        {isActive && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            disabled={busyId !== null}
                            onClick={() => void runAction(lab.id, "pause")}
                          >
                            <Pause className="h-3 w-3 mr-1" /> Pause
                          </Button>
                        )}
                        {isPaused && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            disabled={busyId !== null}
                            onClick={() => void runAction(lab.id, "resume")}
                          >
                            <Play className="h-3 w-3 mr-1" /> Resume
                          </Button>
                        )}
                        {!isEnded && (
                          <Button
                            size="sm"
                            variant="destructive"
                            className="h-7 text-[11px]"
                            disabled={busyId !== null}
                            onClick={() => setEndTarget(lab)}
                          >
                            <StopCircle className="h-3 w-3 mr-1" /> End
                          </Button>
                        )}
                        <Button size="sm" asChild variant="ghost" className="h-7 text-[11px]">
                          <Link to="/faculty/live-labs">Manage</Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {endTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border bg-background p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-bold text-destructive flex items-center gap-2">
              <StopCircle className="h-4 w-4" /> End Laboratory Session?
            </h3>
            <p className="text-xs text-muted-foreground">
              Ending <strong>{endTarget.title}</strong> will record the actual ending time, stop all new lab code executions and submissions, and immediately lock assigned laboratory programs until the next authorized session. Existing saved drafts, submissions and marks remain preserved.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEndTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={busyId !== null}
                onClick={() => void runAction(endTarget.id, "end")}
              >
                {busyId === `${endTarget.id}:end` && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
                Confirm End Session
              </Button>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
