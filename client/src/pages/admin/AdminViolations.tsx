"use client";

import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Download, CheckCircle2, XCircle, Save } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

export function AdminViolations() {
  const [loading, setLoading] = useState(true);
  const [violations, setViolations] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [policy, setPolicy] = useState({
    practiceMaxViolations: 3,
    labMaxViolations: 3,
    contestMaxViolations: 3,
    suspensionDurationHours: 24,
    gracePeriodSeconds: 3,
    practiceStrictEnabled: false,
    practiceAllowClipboard: true,
    updatedAt: null as string | null,
    updatedBy: null as string | null,
  });
  const [savingPolicy, setSavingPolicy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [vRes, pRes] = await Promise.all([
        api.get("/admin/violations").catch(() => ({ data: { data: [] } })),
        api.get("/portal/hod/anti-cheating/policy").catch(() => ({ data: { data: null } })),
      ]);
      setViolations(vRes.data?.data || []);
      if (pRes.data?.data) {
        const p = pRes.data.data;
        setPolicy({
          practiceMaxViolations: Number(p.practiceMaxViolations ?? 3),
          labMaxViolations: Number(p.maxLabViolations ?? 3),
          contestMaxViolations: Number(p.maxContestViolations ?? 3),
          suspensionDurationHours: Number(p.suspensionDurationHours ?? 24),
          gracePeriodSeconds: Number(p.gracePeriodSeconds ?? 3),
          practiceStrictEnabled: Boolean(p.practiceStrictEnabled),
          practiceAllowClipboard: Boolean(p.practiceAllowClipboard),
          updatedAt: p.updatedAt ?? null,
          updatedBy: p.updatedBy ?? null,
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleReview(id: string, action: "CONFIRM" | "DISMISS") {
    const label = action === "CONFIRM" ? "Approve Violation (24h suspension)" : "Deny Violation (restore access)";
    const notes = window.prompt(`Mandatory reason to ${label}:`);
    if (!notes?.trim()) {
      toast.error("A review reason is required.");
      return;
    }
    try {
      await api.post(`/portal/violations/${id}/review`, { action, notes: notes.trim() });
      toast.success(action === "CONFIRM" ? "Violation approved (24h suspension applied)" : "Violation denied & access restored");
      await loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update violation");
    }
  }

  async function handleSavePolicy() {
    setSavingPolicy(true);
    try {
      await api.put("/portal/hod/anti-cheating/policy", {
        maxLabViolations: policy.labMaxViolations,
        maxContestViolations: policy.contestMaxViolations,
        gracePeriodMs: policy.gracePeriodSeconds * 1000,
        practiceStrictEnabled: policy.practiceStrictEnabled,
        practiceAllowClipboard: policy.practiceAllowClipboard,
      });
      toast.success("Institutional anti-cheating policy saved");
      await loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to save policy");
    } finally {
      setSavingPolicy(false);
    }
  }

  const filtered = violations.filter((v) => {
    const q = search.trim().toLowerCase();
    if (
      q &&
      !String(v.studentName || "").toLowerCase().includes(q) &&
      !String(v.registrationNumber || "").toLowerCase().includes(q)
    ) {
      return false;
    }
    if (subjectFilter && v.subjectCode !== subjectFilter) return false;
    if (statusFilter && v.reviewStatus !== statusFilter) return false;
    return true;
  });

  function exportCsv() {
    const rows = [
      ["Reg No", "Student", "Subject", "Session", "Type", "Severity", "Status", "Timestamp"].join(","),
      ...filtered.map((v) =>
        [
          v.registrationNumber,
          `"${v.studentName}"`,
          v.subjectCode || "",
          `"${v.sessionTitle || ""}"`,
          v.type,
          v.severity,
          v.reviewStatus,
          new Date(v.timestamp || v.createdAt).toISOString(),
        ].join(",")
      ),
    ];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "hod-violation-reports.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <PageShell
      title="Anti-Cheating & Violation Reports"
      subtitle="Configure institutional enforcement thresholds, review violations, and export audit reports"
    >
      {/* Central HOD Policy Configuration — single source of truth in PostgreSQL */}
      <Card className="mb-6">
        <CardHeader className="py-3">
          <CardTitle className="text-sm">Institutional Anti-Cheating Policy</CardTitle>
          <span className="text-[10px] text-muted-foreground">
            Authoritative values are persisted in PostgreSQL and consumed by the HOD portal, Faculty portal,
            student compiler, practice/lab/contest workspaces, backend middleware, Socket.IO authorization,
            and violation reporting. Default maximum: 3 violations (1st warning, 2nd final warning, 3rd automatic
            submission). Fullscreen and workspace maximization are always disabled; internal navigation never
            counts as a violation.
          </span>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <Label className="text-xs">Practice Maximum Violations</Label>
              <Input
                type="number"
                min={1}
                max={5}
                value={policy.practiceMaxViolations}
                onChange={(e) => setPolicy((p) => ({ ...p, practiceMaxViolations: Number(e.target.value) || 3 }))}
              />
            </div>
            <div>
              <Label className="text-xs">Laboratory Maximum Violations</Label>
              <Input
                type="number"
                min={1}
                max={5}
                value={policy.labMaxViolations}
                onChange={(e) => setPolicy((p) => ({ ...p, labMaxViolations: Number(e.target.value) || 3 }))}
              />
            </div>
            <div>
              <Label className="text-xs">Contest Maximum Violations</Label>
              <Input
                type="number"
                min={1}
                max={5}
                value={policy.contestMaxViolations}
                onChange={(e) => setPolicy((p) => ({ ...p, contestMaxViolations: Number(e.target.value) || 3 }))}
              />
            </div>
            <div>
              <Label className="text-xs">Suspension Duration (hours)</Label>
              <Input type="number" min={24} max={24} value={policy.suspensionDurationHours} readOnly className="bg-muted" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
            <div>
              <Label className="text-xs">Event Grace Window (seconds)</Label>
              <p className="text-[10px] text-muted-foreground">Deduplicates repeated browser events from the same incident. Default 3s.</p>
              <Input
                type="number"
                min={1}
                max={300}
                value={policy.gracePeriodSeconds}
                onChange={(e) => setPolicy((p) => ({ ...p, gracePeriodSeconds: Number(e.target.value) || 3 }))}
              />
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={policy.practiceStrictEnabled}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, practiceStrictEnabled: e.target.checked }))
                }
              />
              Strict Practice Mode
            </label>
            <div>
              <Label className="text-xs">Clipboard in Practice</Label>
              <Input
                type="checkbox"
                checked={policy.practiceAllowClipboard}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, practiceAllowClipboard: e.target.checked }))
                }
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[10px] text-muted-foreground">
            <span>Last updated: {policy.updatedAt ? new Date(policy.updatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"} IST</span>
            <span>Updated by: {policy.updatedBy || "—"}</span>
          </div>
          <div className="flex items-end gap-2">
            <Button onClick={() => void handleSavePolicy()} disabled={savingPolicy}>
              <Save className="h-3.5 w-3.5 mr-1.5" />
              {savingPolicy ? "Saving..." : "Save Policy"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reg no or student..."
            className="w-64"
          />
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All Subjects</option>
            <option value="ML">ML Lab</option>
            <option value="CNS">CNS Lab</option>
            <option value="CONTEST">Contests</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">All Status</option>
            <option value="PENDING">Pending</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="DISMISSED">Dismissed</option>
          </select>
        </div>
        <Button size="sm" variant="outline" onClick={exportCsv}>
          <Download className="h-3.5 w-3.5 mr-1.5" /> Export CSV
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No violations recorded.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Subject / Session</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="font-medium">
                    <div>{v.studentName}</div>
                    <div className="font-mono text-xs text-muted-foreground">{v.registrationNumber}</div>
                  </TableCell>
                  <TableCell className="text-xs">
                    <Badge variant="outline" className="mr-1.5">
                      {v.subjectCode || "LAB"}
                    </Badge>
                    {v.sessionTitle}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{v.type}</TableCell>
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
                        <Button size="sm" variant="destructive" onClick={() => void handleReview(v.id, "CONFIRM")}>
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => void handleReview(v.id, "DISMISS")}>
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
    </PageShell>
  );
}
