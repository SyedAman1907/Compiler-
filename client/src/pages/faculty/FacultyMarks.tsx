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
  const [yearFilter, setYearFilter] = useState("ALL");
  const [semFilter, setSemFilter] = useState("ALL");
  const [sectionFilter, setSectionFilter] = useState("ALL");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editScore, setEditScore] = useState<string>("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [draftScores, setDraftScores] = useState<Record<string, string>>({});
  const [bulkSaving, setBulkSaving] = useState(false);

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
          year: m.year ?? null,
          semester: m.semester ?? null,
          section: m.section || "-",
          sessionTitle: m.sessionTitle || "Lab",
          marksObtained: m.marksObtained,
          maxMarks: m.maxMarks || 100,
          evalStatus: m.marksObtained !== null && m.marksObtained !== undefined ? "Published" : "Not Assigned",
        }))
      : roster.map((s) => ({
          id: s.id || s.registrationNumber,
          editable: false,
          registrationNumber: s.registrationNumber,
          studentName: s.fullName,
          year: s.year ?? null,
          semester: s.semester ?? null,
          section: s.labSection || s.section || "-",
          sessionTitle: `${s.subjectCode || "LAB"} (Group ${s.group || "-"})`,
          marksObtained: null,
          maxMarks: 100,
          evalStatus: "Not Assigned",
        }));

  const uniqueSections = Array.from(new Set(displayRows.map((r) => r.section).filter((v) => v && v !== "-"))).sort();

  const filtered = displayRows.filter((r) => {
    if (yearFilter !== "ALL" && String(r.year ?? "") !== yearFilter) return false;
    if (semFilter !== "ALL" && String(r.semester ?? "") !== semFilter) return false;
    if (sectionFilter !== "ALL" && r.section !== sectionFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(r.studentName || "").toLowerCase().includes(q) ||
      String(r.registrationNumber || "").toLowerCase().includes(q)
    );
  });

  async function handleBulkPublish() {
    const entries = Object.entries(draftScores).filter(([, v]) => v.trim() !== "");
    if (entries.length === 0) {
      toast.error("Enter marks in one or more rows first.");
      return;
    }
    setBulkSaving(true);
    let ok = 0;
    let fail = 0;
    for (const [id, raw] of entries) {
      const row = filtered.find((r) => r.id === id && r.editable);
      if (!row) continue;
      const val = Number(raw);
      if (!Number.isFinite(val) || val < 0 || val > row.maxMarks) {
        fail++;
        continue;
      }
      try {
        await api.patch(`/faculty/marks/${id}`, { marksObtained: val, reason: "End-of-day bulk marks publication" });
        ok++;
      } catch {
        fail++;
      }
    }
    setBulkSaving(false);
    setDraftScores({});
    if (ok > 0) toast.success(`Published marks for ${ok} record(s)`);
    if (fail > 0) toast.error(`${fail} row(s) failed validation or save`);
    await loadData();
  }

  return (
    <PageShell
      title="Marks Allocation"
      subtitle="Allocate and publish official faculty marks separately from automated program completion (unassigned marks stay Not Assigned)"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reg no or student..."
              className="w-full rounded border border-input bg-background px-3 py-2 pl-9 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </div>
          <select
            aria-label="Filter by year"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="h-9 rounded border border-input bg-background px-2.5 text-xs"
          >
            <option value="ALL">All Years</option>
            <option value="1">I Year</option>
            <option value="2">II Year</option>
            <option value="3">III Year</option>
            <option value="4">IV Year</option>
          </select>
          <select
            aria-label="Filter by semester"
            value={semFilter}
            onChange={(e) => setSemFilter(e.target.value)}
            className="h-9 rounded border border-input bg-background px-2.5 text-xs"
          >
            <option value="ALL">All Semesters</option>
            <option value="1">Sem I</option>
            <option value="2">Sem II</option>
          </select>
          <select
            aria-label="Filter by section"
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            className="h-9 rounded border border-input bg-background px-2.5 text-xs"
          >
            <option value="ALL">All Sections</option>
            {uniqueSections.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          {Object.values(draftScores).some((v) => v.trim() !== "") && (
            <Button size="sm" onClick={() => void handleBulkPublish()} disabled={bulkSaving}>
              {bulkSaving ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
              Publish Selected
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Export CSV
          </Button>
        </div>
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
                    ) : m.editable ? (
                      <Input
                        type="number"
                        min={0}
                        max={m.maxMarks}
                        placeholder="Not Assigned"
                        className="h-8 w-28 text-xs"
                        value={draftScores[m.id] ?? (m.marksObtained !== null && m.marksObtained !== undefined ? String(m.marksObtained) : "")}
                        onChange={(e) => setDraftScores((prev) => ({ ...prev, [m.id]: e.target.value }))}
                      />
                    ) : m.marksObtained !== null && m.marksObtained !== undefined ? (
                      m.marksObtained
                    ) : (
                      <span className="text-muted-foreground text-xs">Not Assigned</span>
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
