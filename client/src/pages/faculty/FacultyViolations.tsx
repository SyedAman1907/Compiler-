"use client";

import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, RefreshCw, ShieldCheck, ShieldOff, CheckCircle2, XCircle, Search, Eye } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { useAuthStore } from "@/stores/authStore";
import { getSocket } from "@/services/socket";
import { StudentDetailsDrawer } from "@/components/StudentDetailsDrawer";

export function FacultyViolations() {
  const { token } = useAuthStore();
  const [loading, setLoading] = useState(true);
  const [violations, setViolations] = useState<any[]>([]);
  const [monitoring, setMonitoring] = useState<any>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [selectedQid, setSelectedQid] = useState("");
  const [plagiarism, setPlagiarism] = useState<any>(null);
  const [tab, setTab] = useState<"violations" | "live" | "plagiarism">("violations");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "PENDING" | "CONFIRMED" | "DISMISSED">("ALL");
  const [reviewTarget, setReviewTarget] = useState<{ v: any; action: "CONFIRM" | "DISMISS" } | null>(null);
  const [reviewReason, setReviewReason] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [inspectRegNo, setInspectRegNo] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [vRes, mRes, qRes] = await Promise.all([
        api.get("/faculty/violations").catch(() => ({ data: { data: [] } })),
        api.get("/faculty/live-monitoring").catch(() => ({ data: { data: null } })),
        api.get("/faculty/question-bank").catch(() => ({ data: { data: [] } })),
      ]);
      setViolations(vRes.data?.data || []);
      setMonitoring(mRes.data?.data || null);
      const qList = qRes.data?.data || [];
      setQuestions(qList);
      if (!selectedQid && qList.length > 0) setSelectedQid(qList[0].id);
    } finally {
      setLoading(false);
    }
  }, [selectedQid]);

  useEffect(() => {
    void loadAll();
    const t = window.setInterval(() => {
      api.get("/faculty/live-monitoring").then((r) => setMonitoring(r.data?.data || null)).catch(() => {});
    }, 15000);
    return () => window.clearInterval(t);
  }, [loadAll]);

  useEffect(() => {
    if (!token) return;
    const sock = getSocket(token);
    const onUpdate = () => {
      void loadAll();
    };
    sock.on("violation:recorded", onUpdate);
    sock.on("violation:new", onUpdate);
    sock.on("violation:reviewed", onUpdate);
    return () => {
      sock.off("violation:recorded", onUpdate);
      sock.off("violation:new", onUpdate);
      sock.off("violation:reviewed", onUpdate);
    };
  }, [token, loadAll]);

  async function submitReview() {
    if (!reviewTarget || !reviewReason.trim()) {
      toast.error("A mandatory review reason is required.");
      return;
    }
    setReviewing(true);
    try {
      await api.post(`/portal/violations/${reviewTarget.v.id}/review`, {
        action: reviewTarget.action,
        notes: reviewReason.trim(),
      });
      toast.success(
        reviewTarget.action === "CONFIRM"
          ? "Violation approved (24h suspension applied)"
          : "Violation denied & student access restored"
      );
      setReviewTarget(null);
      setReviewReason("");
      await loadAll();
    } catch (err: any) {
      const status = err?.response?.status;
      const serverMsg = err?.response?.data?.error || err?.response?.data?.message;
      const fallbackByStatus =
        status === 400
          ? "Invalid review data."
          : status === 401
          ? "Session expired. Please sign in again."
          : status === 403
          ? "Faculty is not authorized to review this violation."
          : status === 404
          ? "Violation not found."
          : status === 409
          ? "Violation already reviewed."
          : status >= 500
          ? "Server failed to save the review."
          : "Network error while saving review.";
      toast.error(serverMsg || fallbackByStatus);
    } finally {
      setReviewing(false);
    }
  }

  async function handleToggleSuspend(participantId: string, suspend: boolean) {
    const reason = window.prompt(suspend ? "Reason for locking/suspending attempt:" : "Reason for reactivating attempt:");
    if (!reason?.trim()) return;
    try {
      await api.post(
        suspend
          ? `/portal/assessment/suspend/${participantId}`
          : `/portal/assessment/reactivate/${participantId}`,
        { reason: reason.trim() }
      );
      toast.success(suspend ? "Attempt suspended" : "Attempt reactivated");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update attempt");
    }
  }

  async function runPlagiarismCheck() {
    if (!selectedQid) return;
    try {
      const res = await api.get(`/faculty/plagiarism/${selectedQid}`);
      setPlagiarism(res.data?.data || null);
    } catch {
      toast.error("Failed to analyze code similarity");
    }
  }

  const summary = monitoring?.summary || {};
  const pendingCount = violations.filter((v) => v.reviewStatus === "PENDING").length;
  const approvedCount = violations.filter((v) => v.reviewStatus === "CONFIRMED").length;
  const deniedCount = violations.filter((v) => v.reviewStatus === "DISMISSED").length;
  const filteredViolations = violations.filter((v) => {
    if (statusFilter !== "ALL" && v.reviewStatus !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(v.studentName || "").toLowerCase().includes(q) ||
      String(v.registrationNumber || "").toLowerCase().includes(q) ||
      String(v.type || "").toLowerCase().includes(q)
    );
  });

  return (
    <PageShell
      title="Live Monitoring, Violations & Similarity"
      subtitle="Review integrity indicators, manage assessment attempts, and inspect code similarity"
    >
      {/* Live Monitoring Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mb-5">
        {[
          { label: "Total Violations", val: violations.length },
          { label: "Pending Reviews", val: pendingCount },
          { label: "Approved (24h)", val: approvedCount },
          { label: "Denied / Restored", val: deniedCount },
          { label: "Active / Coding", val: summary.active ?? 0 },
          { label: "Warnings", val: summary.withWarnings ?? 0 },
          { label: "Locked", val: summary.locked ?? 0 },
        ].map((c) => (
          <div key={c.label} className="rounded-md border border-border bg-card p-3">
            <div className="text-[11px] text-muted-foreground">{c.label}</div>
            <div className="text-lg font-bold">{c.val}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex gap-2">
          <Button size="sm" variant={tab === "violations" ? "default" : "outline"} onClick={() => setTab("violations")}>
            Violations ({violations.length})
          </Button>
          <Button size="sm" variant={tab === "live" ? "default" : "outline"} onClick={() => setTab("live")}>
            Live Attempts ({(monitoring?.participants || []).length})
          </Button>
          <Button size="sm" variant={tab === "plagiarism" ? "default" : "outline"} onClick={() => setTab("plagiarism")}>
            Code Similarity
          </Button>
        </div>
        <Button size="sm" variant="outline" onClick={() => void loadAll()}>
          <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Refresh
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : tab === "violations" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-72">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by reg no, name, or type..."
                className="pl-9"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="rounded-md border border-input bg-background px-3 py-2 text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="PENDING">Pending Review ({pendingCount})</option>
              <option value="CONFIRMED">Approved ({approvedCount})</option>
              <option value="DISMISSED">Denied ({deniedCount})</option>
            </select>
          </div>
          {filteredViolations.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground text-sm">No violations recorded.</div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Session</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Severity</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Timestamp</TableHead>
                    <TableHead className="text-right">Review</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredViolations.map((v) => (
                    <TableRow key={v.id}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-1.5">
                          <span>{v.studentName}</span>
                          {v.registrationNumber && (
                            <button
                              type="button"
                              onClick={() => setInspectRegNo(v.registrationNumber)}
                              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              title="View Student Details"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="font-mono text-xs text-muted-foreground">{v.registrationNumber}</div>
                      </TableCell>
                      <TableCell className="text-xs">{v.sessionTitle}</TableCell>
                      <TableCell className="text-xs">{v.type}</TableCell>
                      <TableCell>
                        <Badge variant={v.severity === "HIGH" ? "destructive" : v.severity === "MEDIUM" ? "secondary" : "outline"}>
                          {v.severity}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={v.reviewStatus === "CONFIRMED" ? "destructive" : v.reviewStatus === "DISMISSED" ? "secondary" : "outline"}>
                          {v.reviewStatus === "CONFIRMED" ? "APPROVED" : v.reviewStatus === "DISMISSED" ? "DENIED" : "PENDING_REVIEW"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {new Date(v.timestamp || v.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                      </TableCell>
                      <TableCell className="text-right">
                        {v.reviewStatus === "PENDING" ? (
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={reviewing}
                              onClick={() => {
                                setReviewReason("");
                                setReviewTarget({ v, action: "CONFIRM" });
                              }}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={reviewing}
                              onClick={() => {
                                setReviewReason("");
                                setReviewTarget({ v, action: "DISMISS" });
                              }}
                            >
                              <XCircle className="h-3.5 w-3.5 mr-1" /> Deny
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {v.reviewNotes ? `Reason: ${v.reviewNotes}` : "Decision finalized"}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      ) : tab === "live" ? (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Reg No</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Session</TableHead>
                <TableHead>Connection</TableHead>
                <TableHead>Warnings</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">Controls</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(monitoring?.participants || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-12 text-center text-muted-foreground text-sm">
                    No active laboratory assessment sessions right now.
                  </TableCell>
                </TableRow>
              ) : (
                (monitoring?.participants || []).map((p: any) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-mono text-xs">{p.registrationNumber}</TableCell>
                    <TableCell>{p.studentName}</TableCell>
                    <TableCell className="text-xs">{p.sessionTitle}</TableCell>
                    <TableCell>
                      <Badge variant={p.isOnline ? "success" : "secondary"}>
                        {p.isOnline ? "Online" : "Disconnected"}
                      </Badge>
                    </TableCell>
                    <TableCell>{p.violationCount}</TableCell>
                    <TableCell>
                      <Badge variant={p.isSuspended ? "destructive" : "outline"}>
                        {p.isSuspended ? "Locked / Suspended" : p.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {p.isSuspended ? (
                        <Button size="sm" variant="outline" onClick={() => void handleToggleSuspend(p.id, false)}>
                          <ShieldCheck className="h-3.5 w-3.5 mr-1" /> Reactivate
                        </Button>
                      ) : (
                        <Button size="sm" variant="destructive" onClick={() => void handleToggleSuspend(p.id, true)}>
                          <ShieldOff className="h-3.5 w-3.5 mr-1" /> Lock Attempt
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 items-center">
            <select
              value={selectedQid}
              onChange={(e) => setSelectedQid(e.target.value)}
              className="rounded border border-input bg-background px-3 py-2 text-sm min-w-[260px]"
            >
              {questions.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title}
                </option>
              ))}
            </select>
            <Button onClick={() => void runPlagiarismCheck()}>Analyze Similarity</Button>
          </div>
          {plagiarism && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Analyzed {plagiarism.analyzedSubmissions} latest submissions. {plagiarism.note}
              </p>
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student A</TableHead>
                      <TableHead>Student B</TableHead>
                      <TableHead>Language</TableHead>
                      <TableHead>Similarity</TableHead>
                      <TableHead>Indicator</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(plagiarism.flaggedPairs || []).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="py-8 text-center text-muted-foreground text-sm">
                          No submission pairs above 50% structural token similarity.
                        </TableCell>
                      </TableRow>
                    ) : (
                      plagiarism.flaggedPairs.map((pair: any, idx: number) => (
                        <TableRow key={idx}>
                          <TableCell className="text-xs">
                            {pair.studentA.registrationNumber} — {pair.studentA.fullName}
                          </TableCell>
                          <TableCell className="text-xs">
                            {pair.studentB.registrationNumber} — {pair.studentB.fullName}
                          </TableCell>
                          <TableCell>{pair.language}</TableCell>
                          <TableCell className="font-semibold">{pair.similarityPct}%</TableCell>
                          <TableCell>
                            <Badge variant={pair.indicator === "HIGH" ? "destructive" : "secondary"}>
                              {pair.indicator}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </div>
      )}

      <Dialog open={Boolean(reviewTarget)} onOpenChange={(o) => { if (!o && !reviewing) setReviewTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {reviewTarget?.action === "CONFIRM"
                ? "Confirm Violation Approval (24h Suspension)"
                : "Deny Violation & Restore Compiler Access"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              Student: <strong>{reviewTarget?.v?.studentName}</strong> ({reviewTarget?.v?.registrationNumber}) • Type:{" "}
              <strong>{reviewTarget?.v?.type}</strong>
            </p>
            <div className="space-y-1">
              <Label>Mandatory Review Reason</Label>
              <Input
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder={
                  reviewTarget?.action === "CONFIRM"
                    ? "Enter reason for confirming violation and applying 24h suspension..."
                    : "Enter reason for denying violation and restoring student access..."
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={reviewing} onClick={() => setReviewTarget(null)}>
              Cancel
            </Button>
            <Button
              variant={reviewTarget?.action === "CONFIRM" ? "destructive" : "default"}
              disabled={reviewing || !reviewReason.trim()}
              onClick={() => void submitReview()}
            >
              {reviewing && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              {reviewTarget?.action === "CONFIRM" ? "Approve & Suspend 24h" : "Deny & Restore Access"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <StudentDetailsDrawer
        identifier={inspectRegNo}
        onClose={() => setInspectRegNo(null)}
      />
    </PageShell>
  );
}
