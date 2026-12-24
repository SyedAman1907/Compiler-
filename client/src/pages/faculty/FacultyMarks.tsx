"use client";

import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Download, Search, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

export function FacultyMarks() {
  const [loading, setLoading] = useState(true);
  const [marks, setMarks] = useState<any[]>([]);
  const [roster, setRoster] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editScore, setEditScore] = useState<string>("");
  const [savingId, setSavingId] = useState<string | null>(null);

  async function loadData() {
    setLoading(true);
    try {
      const [marksRes, rosterRes] = await Promise.all([
        api.get("/faculty/marks").catch(() => ({ data: { data: [] } })),
        api.get("/portal/faculty/students?limit=100").catch(() => ({ data: { data: { students: [] } } })),
      ]);
      setMarks(marksRes.data?.data || []);
      setRoster(rosterRes.data?.data?.students || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function handleSaveScore(id: string, maxMarks: number, prevMarks?: number | null) {
    const trimmed = editScore.trim();
    if (!trimmed) {
      toast.error("Please enter marks");
      return;
    }
    const val = Number(trimmed);
    if (!Number.isFinite(val) || val < 0 || val > maxMarks) {
      toast.error(`Marks must be between 0 and ${maxMarks}`);
      return;
    }
    let reason: string | undefined;
    if (prevMarks !== null && prevMarks !== undefined && Number(prevMarks) !== val) {
      const entered = window.prompt("Enter reason for modifying evaluated marks:");
      if (!entered?.trim()) {
        toast.error("Reason is required when modifying previously evaluated marks");
        return;
      }
      reason = entered.trim();
    }
    setSavingId(id);
    try {
      await api.patch(`/faculty/marks/${id}`, { marksObtained: val, reason });
      toast.success("Marks updated and audited");
      setEditingId(null);
      await loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.response?.data?.message || "Failed to update marks");
    } finally {
      setSavingId(null);
    }
  }

  function exportCsv() {
    const rows = [
      ["Registration No", "Student Name", "Session / Lab", "Marks Obtained", "Max Marks", "Status"].join(","),
      ...displayRows.map((r) =>
        [
          r.registrationNumber,
          `"${r.studentName}"`,
          `"${r.sessionTitle}"`,
          r.marksObtained ?? "Not graded",
          r.maxMarks,
          r.evalStatus,
        ].join(",")
      ),
    ];
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "faculty-marks.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const displayRows: any[] =
    marks.length > 0
      ? marks.map((m) => ({
          id: m.id,
          editable: true,
          registrationNumber: m.registrationNumber || "-",
          studentName: m.studentName,
          sessionTitle: m.sessionTitle || "Lab",
          marksObtained: m.marksObtained,
          maxMarks: m.maxMarks || 100,
          evalStatus: m.marksObtained !== null && m.marksObtained !== undefined ? "Evaluated" : "Not graded",
        }))
      : roster.map((s) => ({
          id: s.id || s.registrationNumber,
          editable: false,
          registrationNumber: s.registrationNumber,
          studentName: s.fullName,
          sessionTitle: `${s.subjectCode || "LAB"} (Group ${s.group || "-"})`,
          marksObtained: null,
          maxMarks: 100,
          evalStatus: "Not attempted",
        }));

  const filtered = displayRows.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(r.studentName || "").toLowerCase().includes(q) ||
      String(r.registrationNumber || "").toLowerCase().includes(q)
    );
  });

  return (
    <PageShell
      title="Marks Calculation"
      subtitle="View assigned student marks, edit evaluations with audit logging, or export mark sheets"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reg no or student..."
            className="w-full rounded border border-input bg-background px-3 py-2 pl-9 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        <Button size="sm" variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
          <Download className="h-3.5 w-3.5 mr-1.5" /> Export CSV
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No assigned students or recorded marks found for this faculty account.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Reg Number</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Laboratory / Session</TableHead>
                <TableHead>Marks</TableHead>
                <TableHead>Max</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-mono text-xs">{m.registrationNumber}</TableCell>
                  <TableCell className="font-medium">{m.studentName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{m.sessionTitle}</TableCell>
                  <TableCell className="text-sm font-medium">
                    {editingId === m.id ? (
                      <Input
                        type="number"
                        className="h-8 w-20"
                        value={editScore}
                        onChange={(e) => setEditScore(e.target.value)}
                      />
                    ) : m.marksObtained !== null && m.marksObtained !== undefined ? (
                      m.marksObtained
                    ) : (
                      <span className="text-muted-foreground text-xs">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{m.maxMarks}</TableCell>
                  <TableCell>
                    <Badge variant={m.evalStatus === "Evaluated" ? "success" : "secondary"}>
                      {m.evalStatus}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {m.editable ? (
                      editingId === m.id ? (
                        <Button
                          size="sm"
                          disabled={savingId === m.id}
                          onClick={() => void handleSaveScore(m.id, m.maxMarks, m.marksObtained)}
                        >
                          {savingId === m.id ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
                          Save
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingId(m.id);
                            setEditScore(String(m.marksObtained ?? 0));
                          }}
                        >
                          Edit
                        </Button>
                      )
                    ) : (
                      <span className="text-xs text-muted-foreground">Awaiting submission</span>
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
