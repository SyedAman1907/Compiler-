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
    maxLabViolations: 1,
    maxContestViolations: 1,
    gracePeriodMs: 3000,
    practiceStrictEnabled: false,
    practiceMaxViolations: 1,
    practiceRequireFullscreen: false,
    practiceAllowClipboard: true,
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
      if (pRes.data?.data) setPolicy(pRes.data.data);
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
      await api.put("/portal/hod/anti-cheating/policy", policy);
      toast.success("HOD anti-cheating policy updated");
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
      {/* Central HOD Policy Configuration */}
      <Card className="mb-6">
        <CardHeader className="py-3">
          <CardTitle className="text-sm">Institutional Anti-Cheating Policy</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
          <div>
            <Label className="text-xs">Lab Max Violations (2 or 3)</Label>
            <Input
              type="number"
              min={2}
              max={5}
              value={policy.maxLabViolations}
              onChange={(e) => setPolicy((p) => ({ ...p, maxLabViolations: Number(e.target.value) || 3 }))}
            />
          </div>
          <div>
            <Label className="text-xs">Contest Max Violations</Label>
            <Input
              type="number"
              min={2}
              max={5}
              value={policy.maxContestViolations}
              onChange={(e) => setPolicy((p) => ({ ...p, maxContestViolations: Number(e.target.value) || 3 }))}
            />
          </div>
          <div>
            <Label className="text-xs">Event Grace Window (ms)</Label>
            <Input
              type="number"
              min={1000}
              max={10000}
              step={500}
              value={policy.gracePeriodMs}
              onChange={(e) => setPolicy((p) => ({ ...p, gracePeriodMs: Number(e.target.value) || 3000 }))}
            />
          </div>
          <label className="flex items-center gap-2 text-xs pb-2">
            <input
              type="checkbox"
              checked={policy.practiceStrictEnabled}
              onChange={(e) =>
                setPolicy((p) => ({
                  ...p,
                  practiceStrictEnabled: e.target.checked,
                  practiceRequireFullscreen: e.target.checked,
                  practiceAllowClipboard: !e.target.checked,
                }))
              }
            />
            Strict Practice Mode
          </label>
          <Button onClick={() => void handleSavePolicy()} disabled={savingPolicy}>
            <Save className="h-3.5 w-3.5 mr-1.5" />
            {savingPolicy ? "Saving..." : "Save Policy"}
          </Button>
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
