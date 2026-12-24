"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  FileSpreadsheet,
  History,
  Loader2,
  Save,
  Send,
  Upload,
} from "lucide-react";
import { api } from "@/services/api";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";

interface EditableRow {
  criteria1: string;
  criteria2: string;
  criteria3: string;
}

export function InternalMarksPage() {
  const { user } = useAuthStore();
  const isHod = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";

  const [academicYear, setAcademicYear] = useState("2026-2027");
  const [yearSem, setYearSem] = useState("3-2");
  const [subjectCode, setSubjectCode] = useState("");
  const [section, setSection] = useState("");
  const [groupName, setGroupName] = useState("ALL");
  const [facultyId, setFacultyId] = useState("");
  const [assessmentId, setAssessmentId] = useState("");
  const [search, setSearch] = useState("");
  const [statFilter, setStatFilter] = useState<"ALL" | "ENTERED" | "PENDING" | "PUBLISHED">("ALL");

  const [edits, setEdits] = useState<Record<string, EditableRow>>({});
  const [saving, setSaving] = useState(false);
  const [publishReasonOpen, setPublishReasonOpen] = useState(false);
  const [updateReason, setUpdateReason] = useState("");

  const [criteriaOpen, setCriteriaOpen] = useState(false);
  const [criteriaForm, setCriteriaForm] = useState({
    assessmentId: "",
    title: "Internal Assessment 1",
    description: "",
    criteria1Name: "Criteria 1",
    criteria1Max: "10",
    criteria2Name: "Criteria 2",
    criteria2Max: "10",
    criteria3Name: "Criteria 3",
    criteria3Max: "10",
  });

  const [auditOpen, setAuditOpen] = useState(false);

  const [yearNum, semNum] = useMemo(() => {
    const [y, s] = yearSem.split("-").map(Number);
    return [y || 3, s || 2];
  }, [yearSem]);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["internal-marks-ws", academicYear, yearNum, semNum, subjectCode, section, groupName, facultyId, assessmentId, search],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (academicYear) p.set("academicYear", academicYear);
      p.set("year", String(yearNum));
      p.set("semester", String(semNum));
      if (subjectCode) p.set("subjectCode", subjectCode);
      if (section) p.set("section", section);
      if (groupName && groupName !== "ALL") p.set("groupName", groupName);
      if (facultyId) p.set("facultyId", facultyId);
      if (assessmentId) p.set("assessmentId", assessmentId);
      if (search.trim()) p.set("search", search.trim());
      const res = await api.get(`/portal/internal-marks?${p.toString()}`);
      return res.data?.data;
    },
  });

  useEffect(() => {
    if (!data) return;
    if (!subjectCode && data.filters?.subjects?.[0]) {
      setSubjectCode(data.filters.subjects[0].code);
    }
    if (!assessmentId && data.activeAssessment?.id) {
      setAssessmentId(data.activeAssessment.id);
    }
    const nextEdits: Record<string, EditableRow> = {};
    for (const r of data.rows || []) {
      nextEdits[r.registrationNumber] = {
        criteria1: r.criteria1 === null || r.criteria1 === undefined ? "" : String(r.criteria1),
        criteria2: r.criteria2 === null || r.criteria2 === undefined ? "" : String(r.criteria2),
        criteria3: r.criteria3 === null || r.criteria3 === undefined ? "" : String(r.criteria3),
      };
    }
    setEdits(nextEdits);
  }, [data]);

  const activeAssessment = data?.activeAssessment;
  const c1Max = Number(activeAssessment?.criteria1Max ?? 10);
  const c2Max = Number(activeAssessment?.criteria2Max ?? 10);
  const c3Max = Number(activeAssessment?.criteria3Max ?? 10);
  const maxTotal = Number(activeAssessment?.maxTotal ?? c1Max + c2Max + c3Max);

  const visibleRows = useMemo(() => {
    const rows = data?.rows || [];
    if (statFilter === "ENTERED") return rows.filter((r: any) => r.totalMarks !== null);
    if (statFilter === "PENDING") return rows.filter((r: any) => r.totalMarks === null);
    if (statFilter === "PUBLISHED") return rows.filter((r: any) => r.status === "PUBLISHED");
    return rows;
  }, [data, statFilter]);

  const parseNum = (s: string): number | null => {
    if (s.trim() === "") return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  };

  const handleSave = async (publish: boolean, reason?: string) => {
    if (!activeAssessment?.id) {
      toast.error("No active assessment selected");
      return;
    }
    const rows = data?.rows || [];
    const payloadEntries: any[] = [];
    let hasPublishedChange = false;

    for (const r of rows) {
      const ed = edits[r.registrationNumber];
      if (!ed) continue;
      const c1 = parseNum(ed.criteria1);
      const c2 = parseNum(ed.criteria2);
      const c3 = parseNum(ed.criteria3);
      if (Number.isNaN(c1) || Number.isNaN(c2) || Number.isNaN(c3)) {
        toast.error(`Invalid mark value for ${r.registrationNumber}`);
        return;
      }
      if ((c1 !== null && (c1 < 0 || c1 > c1Max)) || (c2 !== null && (c2 < 0 || c2 > c2Max)) || (c3 !== null && (c3 < 0 || c3 > c3Max))) {
        toast.error(`${r.registrationNumber}: Marks exceed configured limits (0–${c1Max}, 0–${c2Max}, 0–${c3Max})`);
        return;
      }
      if (r.status === "PUBLISHED" && (c1 !== r.criteria1 || c2 !== r.criteria2 || c3 !== r.criteria3)) {
        hasPublishedChange = true;
      }
      if (c1 !== null || c2 !== null || c3 !== null || r.entryId) {
        payloadEntries.push({
          registrationNumber: r.registrationNumber,
          criteria1: c1,
          criteria2: c2,
          criteria3: c3,
        });
      }
    }

    if (hasPublishedChange && !reason?.trim()) {
      setPublishReasonOpen(true);
      return;
    }

    setSaving(true);
    try {
      await api.post("/portal/internal-marks/save", {
        assessmentId: activeAssessment.id,
        publish,
        reason: reason?.trim() || undefined,
        entries: payloadEntries,
      });
      toast.success(publish ? "Internal marks published & students notified" : "Draft internal marks saved");
      setPublishReasonOpen(false);
      setUpdateReason("");
      await refetch();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || "Failed to save marks");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCriteria = async () => {
    try {
      const res = await api.post("/portal/internal-marks/criteria", {
        assessmentId: criteriaForm.assessmentId || undefined,
        title: criteriaForm.title,
        description: criteriaForm.description,
        academicYear,
        year: yearNum,
        semester: semNum,
        subjectCode: subjectCode || data?.filters?.subjects?.[0]?.code,
        criteria1Name: criteriaForm.criteria1Name,
        criteria1Max: Number(criteriaForm.criteria1Max),
        criteria2Name: criteriaForm.criteria2Name,
        criteria2Max: Number(criteriaForm.criteria2Max),
        criteria3Name: criteriaForm.criteria3Name,
        criteria3Max: Number(criteriaForm.criteria3Max),
      });
      toast.success("Assessment criteria updated");
      setCriteriaOpen(false);
      if (res.data?.data?.id) setAssessmentId(res.data.data.id);
      await refetch();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update criteria");
    }
  };

  const handleExport = async (format: "excel" | "pdf") => {
    try {
      const p = new URLSearchParams();
      p.set("format", format);
      if (academicYear) p.set("academicYear", academicYear);
      p.set("year", String(yearNum));
      p.set("semester", String(semNum));
      if (subjectCode) p.set("subjectCode", subjectCode);
      if (section) p.set("section", section);
      if (groupName && groupName !== "ALL") p.set("groupName", groupName);
      if (facultyId) p.set("facultyId", facultyId);
      if (assessmentId) p.set("assessmentId", assessmentId);
      const res = await api.get(`/portal/internal-marks/export?${p.toString()}`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `rgmcse-internal-marks-${subjectCode || "report"}.${format === "pdf" ? "pdf" : "xlsx"}`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${format.toUpperCase()} report`);
    } catch {
      toast.error(`Failed to export ${format.toUpperCase()}`);
    }
  };

  const handleDownloadTemplate = () => {
    const c1Key = activeAssessment?.criteria1Name || "Criteria 1";
    const c2Key = activeAssessment?.criteria2Name || "Criteria 2";
    const c3Key = activeAssessment?.criteria3Name || "Criteria 3";
    const header = ["Registration Number", "Student Name", c1Key, c2Key, c3Key].join(",");
    const csvRows = (data?.rows || []).map((r: any) =>
      [
        r.registrationNumber,
        `"${String(r.studentName || "").replace(/"/g, '""')}"`,
        r.criteria1 ?? "",
        r.criteria2 ?? "",
        r.criteria3 ?? "",
      ].join(",")
    );
    const blob = new Blob(["\uFEFF" + [header, ...csvRows].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `internal-marks-template-${subjectCode || "subject"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length < 2) {
        toast.error("CSV file is empty");
        return;
      }
      const parseLine = (line: string) =>
        line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
      const headers = parseLine(lines[0]);
      const regIdx = headers.findIndex((h) => /reg/i.test(h));
      const c1Idx = headers.findIndex((h) => h.toLowerCase() === (activeAssessment?.criteria1Name || "Criteria 1").toLowerCase() || /criteria\s*1/i.test(h));
      const c2Idx = headers.findIndex((h) => h.toLowerCase() === (activeAssessment?.criteria2Name || "Criteria 2").toLowerCase() || /criteria\s*2/i.test(h));
      const c3Idx = headers.findIndex((h) => h.toLowerCase() === (activeAssessment?.criteria3Name || "Criteria 3").toLowerCase() || /criteria\s*3/i.test(h));
      if (regIdx < 0) {
        toast.error("Registration Number column not found");
        return;
      }
      const next = { ...edits };
      let matched = 0;
      for (const line of lines.slice(1)) {
        const cols = parseLine(line);
        const reg = String(cols[regIdx] || "").trim().toUpperCase();
        if (!reg || !next[reg]) continue;
        next[reg] = {
          criteria1: c1Idx >= 0 && cols[c1Idx] !== undefined ? cols[c1Idx] : next[reg].criteria1,
          criteria2: c2Idx >= 0 && cols[c2Idx] !== undefined ? cols[c2Idx] : next[reg].criteria2,
          criteria3: c3Idx >= 0 && cols[c3Idx] !== undefined ? cols[c3Idx] : next[reg].criteria3,
        };
        matched += 1;
      }
      setEdits(next);
      toast.success(`Loaded ${matched} student rows. Review and click Save Draft or Publish.`);
    } catch {
      toast.error("Failed to parse CSV file");
    } finally {
      e.target.value = "";
    }
  };

  const stats = data?.analytics || {};

  return (
    <PageShell
      title={isHod ? "HOD Internal Marks Monitoring" : "Internal Marks Management"}
      subtitle={
        isHod
          ? "Department-wide internal assessment monitoring, faculty progress, and consolidated exports"
          : "Configure criteria, enter/import student internal marks, save drafts, and publish results"
      }
    >
      <div className="space-y-5">
        {/* Filters */}
        <Card>
          <CardContent className="pt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs">
            <select value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} className="rounded-md border bg-background px-2 py-1.5">
              {(data?.filters?.academicYears || ["2026-2027"]).map((y: string) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <select value={yearSem} onChange={(e) => setYearSem(e.target.value)} className="rounded-md border bg-background px-2 py-1.5">
              {(data?.filters?.yearSemesters || []).map((ys: any) => (
                <option key={ys.code} value={ys.code}>{ys.label}</option>
              ))}
            </select>
            <select value={subjectCode} onChange={(e) => { setSubjectCode(e.target.value); setAssessmentId(""); }} className="rounded-md border bg-background px-2 py-1.5">
              {(data?.filters?.subjects || []).map((s: any) => (
                <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
              ))}
            </select>
            <select value={section} onChange={(e) => setSection(e.target.value)} className="rounded-md border bg-background px-2 py-1.5">
              <option value="">All Sections</option>
              {(data?.filters?.sections || []).map((s: string) => (
                <option key={s} value={s}>Section {s}</option>
              ))}
            </select>
            <select value={groupName} onChange={(e) => setGroupName(e.target.value)} className="rounded-md border bg-background px-2 py-1.5">
              <option value="ALL">All Groups</option>
              {(data?.filters?.groups || ["A", "B"]).map((g: string) => (
                <option key={g} value={g}>Group {g}</option>
              ))}
            </select>
            {isHod && (
              <select value={facultyId} onChange={(e) => setFacultyId(e.target.value)} className="rounded-md border bg-background px-2 py-1.5">
                <option value="">All Faculty</option>
                {(data?.filters?.facultyList || []).map((f: any) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            )}
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search Reg.No / Name" className="h-8 text-xs" />
          </CardContent>
        </Card>

        {/* Analytics Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <Card onClick={() => setStatFilter("ALL")} className="cursor-pointer hover:border-[#2D493B]">
            <CardContent className="p-3">
              <div className="text-muted-foreground">Assigned Students</div>
              <div className="text-xl font-bold">{stats.totalAssigned ?? 0}</div>
            </CardContent>
          </Card>
          <Card onClick={() => setStatFilter("ENTERED")} className="cursor-pointer hover:border-[#2D493B]">
            <CardContent className="p-3">
              <div className="text-muted-foreground">Marks Entered</div>
              <div className="text-xl font-bold text-emerald-700">{stats.marksEntered ?? 0}</div>
            </CardContent>
          </Card>
          <Card onClick={() => setStatFilter("PENDING")} className="cursor-pointer hover:border-[#2D493B]">
            <CardContent className="p-3">
              <div className="text-muted-foreground">Marks Pending</div>
              <div className="text-xl font-bold text-amber-600">{stats.marksPending ?? 0}</div>
            </CardContent>
          </Card>
          <Card onClick={() => setStatFilter("PUBLISHED")} className="cursor-pointer hover:border-[#2D493B]">
            <CardContent className="p-3">
              <div className="text-muted-foreground">Published</div>
              <div className="text-xl font-bold text-[#2D493B]">{stats.publishedCount ?? 0}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-muted-foreground">Avg / Max</div>
              <div className="text-xl font-bold">{stats.averageMarks ?? 0} / {maxTotal}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-muted-foreground">High / Low</div>
              <div className="text-xl font-bold">{stats.highestMarks ?? 0} / {stats.lowestMarks ?? 0}</div>
            </CardContent>
          </Card>
        </div>

        {/* Actions Bar */}
        <Card>
          <CardHeader className="pb-3 flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <ClipboardList className="h-4 w-4 text-[#FF7F50]" />
                {activeAssessment?.title || "Internal Assessment"} ({visibleRows.length} students)
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {activeAssessment?.criteria1Name || "Criteria 1"} ({c1Max}) +{" "}
                {activeAssessment?.criteria2Name || "Criteria 2"} ({c2Max}) +{" "}
                {activeAssessment?.criteria3Name || "Criteria 3"} ({c3Max}) = Max {maxTotal}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!isHod && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCriteriaForm({
                        assessmentId: activeAssessment?.id || "",
                        title: activeAssessment?.title || "Internal Assessment 1",
                        description: activeAssessment?.description || "",
                        criteria1Name: activeAssessment?.criteria1Name || "Criteria 1",
                        criteria1Max: String(activeAssessment?.criteria1Max ?? 10),
                        criteria2Name: activeAssessment?.criteria2Name || "Criteria 2",
                        criteria2Max: String(activeAssessment?.criteria2Max ?? 10),
                        criteria3Name: activeAssessment?.criteria3Name || "Criteria 3",
                        criteria3Max: String(activeAssessment?.criteria3Max ?? 10),
                      });
                      setCriteriaOpen(true);
                    }}
                  >
                    <Edit3 className="h-3.5 w-3.5 mr-1" /> Edit Criteria
                  </Button>
                  <Button size="sm" variant="outline" onClick={handleDownloadTemplate}>
                    <FileSpreadsheet className="h-3.5 w-3.5 mr-1" /> Template
                  </Button>
                  <label className="inline-flex cursor-pointer items-center rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted">
                    <Upload className="h-3.5 w-3.5 mr-1" /> Import CSV
                    <input type="file" accept=".csv" onChange={handleExcelImport} className="hidden" />
                  </label>
                  <Button size="sm" variant="outline" disabled={saving} onClick={() => void handleSave(false)}>
                    {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
                    Save Draft
                  </Button>
                  <Button size="sm" disabled={saving} onClick={() => void handleSave(true)} className="bg-[#FF7F50] hover:bg-[#FF7F50]/90 text-white">
                    <Send className="h-3.5 w-3.5 mr-1" /> Publish
                  </Button>
                </>
              )}
              <Button size="sm" variant="outline" onClick={() => void handleExport("excel")}>
                <Download className="h-3.5 w-3.5 mr-1" /> Excel
              </Button>
              <Button size="sm" variant="outline" onClick={() => void handleExport("pdf")}>
                <Download className="h-3.5 w-3.5 mr-1" /> PDF
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAuditOpen(true)}>
                <History className="h-3.5 w-3.5 mr-1" /> Audit
              </Button>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {isLoading ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : visibleRows.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                No assigned students found for the selected filters.
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>S.No</TableHead>
                    <TableHead>Reg. Number</TableHead>
                    <TableHead>Student Name</TableHead>
                    <TableHead>Sec</TableHead>
                    <TableHead>Group</TableHead>
                    <TableHead>{activeAssessment?.criteria1Name || "Criteria 1"} ({c1Max})</TableHead>
                    <TableHead>{activeAssessment?.criteria2Name || "Criteria 2"} ({c2Max})</TableHead>
                    <TableHead>{activeAssessment?.criteria3Name || "Criteria 3"} ({c3Max})</TableHead>
                    <TableHead>Total ({maxTotal})</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.map((r: any, idx: number) => {
                    const ed = edits[r.registrationNumber] || { criteria1: "", criteria2: "", criteria3: "" };
                    const hasAny = ed.criteria1 !== "" || ed.criteria2 !== "" || ed.criteria3 !== "";
                    const liveTotal = hasAny
                      ? Number(ed.criteria1 || 0) + Number(ed.criteria2 || 0) + Number(ed.criteria3 || 0)
                      : null;
                    return (
                      <TableRow key={r.registrationNumber}>
                        <TableCell className="text-xs">{idx + 1}</TableCell>
                        <TableCell className="font-mono text-xs font-semibold">{r.registrationNumber}</TableCell>
                        <TableCell className="text-xs">{r.studentName}</TableCell>
                        <TableCell className="text-xs">{r.section}</TableCell>
                        <TableCell className="text-xs">{r.group}</TableCell>
                        {(["criteria1", "criteria2", "criteria3"] as const).map((field, cIdx) => {
                          const maxVal = cIdx === 0 ? c1Max : cIdx === 1 ? c2Max : c3Max;
                          return (
                            <TableCell key={field}>
                              <Input
                                type="number"
                                min={0}
                                max={maxVal}
                                step="0.5"
                                disabled={isHod}
                                value={ed[field]}
                                onChange={(e) =>
                                  setEdits((prev) => ({
                                    ...prev,
                                    [r.registrationNumber]: {
                                      ...prev[r.registrationNumber],
                                      [field]: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="—"
                                className="h-7 w-20 text-xs font-mono"
                              />
                            </TableCell>
                          );
                        })}
                        <TableCell className="font-mono text-xs font-bold">
                          {liveTotal === null ? "Not Entered" : `${liveTotal} / ${maxTotal}`}
                        </TableCell>
                        <TableCell>
                          <Badge variant={r.status === "PUBLISHED" ? "success" : r.status === "DRAFT" ? "warning" : "secondary"}>
                            {r.status}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Edit Criteria Dialog */}
      <Dialog open={criteriaOpen} onOpenChange={setCriteriaOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Assessment &amp; Criteria</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div>
              <Label>Assessment Title</Label>
              <Input value={criteriaForm.title} onChange={(e) => setCriteriaForm((f) => ({ ...f, title: e.target.value }))} />
            </div>
            <div>
              <Label>Description</Label>
              <Input value={criteriaForm.description} onChange={(e) => setCriteriaForm((f) => ({ ...f, description: e.target.value }))} />
            </div>
            {[1, 2, 3].map((n) => (
              <div key={n} className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <Label>Criteria {n} Name</Label>
                  <Input
                    value={(criteriaForm as any)[`criteria${n}Name`]}
                    onChange={(e) => setCriteriaForm((f) => ({ ...f, [`criteria${n}Name`]: e.target.value }))}
                  />
                </div>
                <div>
                  <Label>Max Marks</Label>
                  <Input
                    type="number"
                    min={1}
                    value={(criteriaForm as any)[`criteria${n}Max`]}
                    onChange={(e) => setCriteriaForm((f) => ({ ...f, [`criteria${n}Max`]: e.target.value }))}
                  />
                </div>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCriteriaOpen(false)}>Cancel</Button>
            <Button onClick={() => void handleSaveCriteria()}>Save Criteria</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Update Published Reason Dialog */}
      <Dialog open={publishReasonOpen} onOpenChange={setPublishReasonOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reason Required for Updating Published Marks</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2 text-xs">
            <Label>Audit Reason</Label>
            <Input
              value={updateReason}
              onChange={(e) => setUpdateReason(e.target.value)}
              placeholder="e.g., Re-evaluated record / arithmetic correction"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishReasonOpen(false)}>Cancel</Button>
            <Button onClick={() => void handleSave(true, updateReason)}>Confirm Update</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Audit History Dialog */}
      <Dialog open={auditOpen} onOpenChange={setAuditOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Internal Marks Audit History</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-xs">
            {(data?.audits || []).length === 0 ? (
              <p className="text-muted-foreground py-6 text-center">No audit logs yet.</p>
            ) : (
              (data?.audits || []).map((a: any) => (
                <div key={a.id} className="rounded border p-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">{a.action} {a.registrationNumber ? `• ${a.registrationNumber}` : ""}</div>
                    {a.reason && <div className="text-muted-foreground">Reason: {a.reason}</div>}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {new Date(a.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
