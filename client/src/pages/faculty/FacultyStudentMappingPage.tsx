"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Upload,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Database,
  Users,
  RotateCcw,
  Loader2,
} from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { useAuthStore } from "@/stores/authStore";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function FacultyStudentMappingPage() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const isHod = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const fileRef = useRef<HTMLInputElement>(null);

  const [academicYear, setAcademicYear] = useState("2026-2027");
  const [year, setYear] = useState(3);
  const [semester, setSemester] = useState(2);
  const [department, setDepartment] = useState("CSE");
  const [subjectCode, setSubjectCode] = useState("ML");
  const [section, setSection] = useState("A1");
  const [group, setGroup] = useState("A");
  const [facultyId, setFacultyId] = useState("");
  const [pastedText, setPastedText] = useState("");
  const [allowReassign, setAllowReassign] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [preview, setPreview] = useState<any | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [manualEdits, setManualEdits] = useState<Record<string, { fullName: string; dateOfBirth: string }>>({});
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [lastMode, setLastMode] = useState<"file" | "paste" | null>(null);
  const [uploading, setUploading] = useState(false);

  const { data: myOptions, refetch: refetchOptions } = useQuery({
    queryKey: ["faculty-authorized-options", facultyId],
    queryFn: async () => {
      const q = isHod && facultyId ? `?facultyId=${encodeURIComponent(facultyId)}` : "";
      const res = await api.get(`/portal/allocations/my-options${q}`);
      return res.data?.data;
    },
  });

  const authorizedSubjects: Array<{ code: string; name: string }> =
    myOptions?.authorizedSubjects || [
      { code: "ML", name: "Machine Learning Lab" },
      { code: "CNS", name: "Cryptography & Network Security Lab" },
    ];
  const authorizedSections: string[] =
    myOptions?.authorizedSectionsBySubject?.[subjectCode] || ["A1", "A2", "A3", "A4", "A5", "A6"];

  useEffect(() => {
    if (authorizedSubjects.length > 0 && !authorizedSubjects.some((s) => s.code === subjectCode)) {
      setSubjectCode(authorizedSubjects[0].code);
    }
  }, [authorizedSubjects, subjectCode]);

  useEffect(() => {
    if (authorizedSections.length > 0 && !authorizedSections.includes(section)) {
      const nextSec = authorizedSections[0];
      setSection(nextSec);
      const grp = myOptions?.authorizedGroupsBySection?.[nextSec];
      if (grp === "A" || grp === "B") setGroup(grp);
    }
  }, [authorizedSections, section, myOptions]);

  const {
    data: overview,
    isLoading: overviewLoading,
    isError: overviewIsError,
    error: overviewErrorObj,
    refetch: refetchOverview,
  } = useQuery({
    queryKey: ["consolidated-mapping-overview"],
    queryFn: async () => {
      const res = await api.get("/portal/allocations/consolidated");
      return res.data?.data;
    },
  });

  async function handleExportAllocated() {
    try {
      const p = new URLSearchParams();
      if (subjectCode) p.set("subjectCode", subjectCode);
      if (isHod && facultyId) p.set("facultyId", facultyId);
      const res = await api.get(`/portal/allocations/export?${p.toString()}`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `allocated-students-${subjectCode || "all"}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to export allocated students");
    }
  }

  const handleFilePreview = useCallback(
    async (f: File) => {
      if (uploading) return;
      const ext = f.name.toLowerCase();
      if (!ext.endsWith(".xlsx") && !ext.endsWith(".xls") && !ext.endsWith(".csv")) {
        const msg = "Only .xlsx, .xls, and .csv files are supported";
        setPreviewError(msg);
        toast.error(msg);
        return;
      }
      if (f.size === 0) {
        const msg = "The selected file is empty";
        setPreviewError(msg);
        toast.error(msg);
        return;
      }
      if (f.size > 10 * 1024 * 1024) {
        const msg = "File exceeds 10 MB limit";
        setPreviewError(msg);
        toast.error(msg);
        return;
      }
      setLastFile(f);
      setLastMode("file");
      setPreviewError(null);
      setUploading(true);
      try {
        const fd = new FormData();
        fd.append("file", f);
        fd.append("academicYear", academicYear);
        fd.append("year", String(year));
        fd.append("semester", String(semester));
        fd.append("department", department);
        fd.append("subjectCode", subjectCode);
        fd.append("section", section);
        fd.append("group", group);
        if (facultyId) fd.append("facultyId", facultyId);
        const res = await api.post("/portal/allocations/preview/file", fd, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        setPreview(res.data?.data);
      } catch (err: any) {
        const status = err?.response?.status;
        const msg =
          status && status < 500 && err?.response?.data?.error
            ? err.response.data.error
            : "Unable to parse uploaded spreadsheet right now. Please verify your file (.xlsx, .xls, or .csv) and try again.";
        setPreview(null);
        setPreviewError(msg);
        toast.error(msg);
      } finally {
        setUploading(false);
      }
    },
    [uploading, academicYear, year, semester, department, subjectCode, section, group, facultyId]
  );

  const handlePastePreview = async () => {
    if (uploading) return;
    if (!pastedText.trim()) {
      const msg = "Paste at least one registration number";
      setPreviewError(msg);
      toast.error(msg);
      return;
    }
    setLastMode("paste");
    setPreviewError(null);
    setUploading(true);
    try {
      const res = await api.post("/portal/allocations/preview/paste", {
        pastedText,
        academicYear,
        year,
        semester,
        department,
        subjectCode,
        section,
        group,
        facultyId: facultyId || undefined,
      });
      setPreview(res.data?.data);
    } catch (err: any) {
      const status = err?.response?.status;
      const msg =
        status && status < 500 && err?.response?.data?.error
          ? err.response.data.error
          : "Unable to validate pasted list right now. Please try again.";
      setPreview(null);
      setPreviewError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const handleRetryPreview = () => {
    if (lastMode === "file" && lastFile) {
      void handleFilePreview(lastFile);
    } else if (lastMode === "paste" && pastedText.trim()) {
      void handlePastePreview();
    } else {
      setPreviewError(null);
      void refetchOverview();
    }
  };

  const isValidManualEntry = (regNo: string) => {
    const entry = manualEdits[regNo];
    if (!entry?.fullName?.trim() || !entry?.dateOfBirth?.trim()) return false;
    return /^\d{2}\/\d{2}\/\d{4}$/.test(entry.dateOfBirth.trim());
  };

  const confirmMutation = useMutation({
    mutationFn: async () => {
      const validRegs = (preview?.rows || [])
        .filter(
          (r: any) =>
            r.status === "valid" || (allowReassign && isHod && r.status === "faculty_conflict")
        )
        .map((r: any) => r.registrationNumber);
      const newStudentsFromPreview = (preview?.rows || [])
        .filter((r: any) => r.status === "new_student")
        .map((r: any) => {
          const manual = manualEdits[r.registrationNumber];
          return {
            registrationNumber: r.registrationNumber,
            fullName: (manual?.fullName?.trim() || r.uploadedName || "").trim() || undefined,
            dateOfBirth: (manual?.dateOfBirth?.trim() || r.uploadedDob || "").trim() || undefined,
            email: r.uploadedEmail || undefined,
            mobileNumber: r.uploadedMobile || undefined,
          };
        });
      const manualNewStudents = (preview?.rows || [])
        .filter((r: any) => r.status === "missing_credentials" && isValidManualEntry(r.registrationNumber))
        .map((r: any) => ({
          registrationNumber: r.registrationNumber,
          fullName: manualEdits[r.registrationNumber].fullName.trim(),
          dateOfBirth: manualEdits[r.registrationNumber].dateOfBirth.trim(),
        }));
      const res = await api.post("/portal/allocations/confirm", {
        registrationNumbers: validRegs,
        newStudents: [...newStudentsFromPreview, ...manualNewStudents],
        academicYear,
        year,
        semester,
        subjectCode,
        section,
        group,
        facultyId: facultyId || preview?.faculty?.id || undefined,
        allowReassign: allowReassign && isHod,
      });
      return res.data?.data;
    },
    onSuccess: (d: any) => {
      toast.success(`Allocated ${d?.created ?? 0} student(s) (Reassigned: ${d?.reassigned ?? 0})`);
      setPreview(null);
      setPastedText("");
      void Promise.all([
        refetchOverview(),
        refetchOptions(),
        queryClient.invalidateQueries({ queryKey: ["faculty-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["faculty-students"] }),
        queryClient.invalidateQueries({ queryKey: ["hod-allocations-faculty-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["hod-allocations-student-wise"] }),
        queryClient.invalidateQueries({ queryKey: ["student-dashboard"] }),
      ]);
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Allocation failed"),
  });

  const rollbackMutation = useMutation({
    mutationFn: async (batchId: string) => {
      const res = await api.post(`/portal/allocations/rollback/${batchId}`);
      return res.data?.data;
    },
    onSuccess: (d: any) => {
      toast.success(`Rolled back ${d?.removed ?? 0} allocation(s)`);
      void refetchOverview();
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Rollback failed"),
  });

  function downloadTemplate() {
    const csv =
      "Registration Number,Student Name,Date of Birth (DD/MM/YYYY),Email,Mobile Number\n" +
      "24091A0514,SYED AMAN MIRZANULLAH,15/08/2005,24091a0514@rgmcet.edu.in,\n" +
      "24091A05C6,BUDATALA MAHAMMAD RAFI,20/06/2005,,\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "faculty-student-allocation-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadRejected() {
    const rejected = (preview?.rows || []).filter((r: any) => r.status !== "valid");
    if (rejected.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv =
      "Row,Registration Number,Uploaded Name,Official Name,Status,Reason\n" +
      rejected
        .map((r: any) =>
          [r.rowNumber, r.registrationNumber, r.uploadedName, r.officialName, r.status, r.reason]
            .map(esc)
            .join(",")
        )
        .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rejected-allocations.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const health = overview?.masterHealth;

  return (
    <PageShell
      title="Faculty–Student Laboratory Mapping"
      subtitle="Upload registration numbers, validate against the Student Master Database, and manage allocations"
    >
      {health && (
        <div className="mb-5 rounded-xl border border-border bg-card px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-[#064E3B]" />
            <span className="font-semibold">Student Master DB:</span>
            <Badge variant={health.connected ? "success" : "destructive"}>{health.mode}</Badge>
            <span className="text-muted-foreground">{health.message}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono font-semibold">
              {isHod
                ? `${overview?.totalAllocations ?? 0} active allocations • ${overview?.unallocatedStudents?.length ?? 0} unallocated`
                : `My Allocated Students: ${myOptions?.allocatedCount ?? 0}`}
            </span>
            <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => void handleExportAllocated()}>
              <Download className="h-3 w-3 mr-1" /> Export Allocated
            </Button>
          </div>
        </div>
      )}
      {!isHod && (myOptions?.allocatedCount ?? 0) === 0 && (
        <div className="mb-5 rounded-xl border border-dashed border-[#2D493B]/40 bg-[#FAF7F2] px-4 py-3 text-xs text-[#2D493B]">
          <strong>My Allocated Students: 0</strong> — No students allocated yet. Upload your student list to begin. Academic section and group columns in uploaded files are ignored; your selected laboratory section and group apply.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-sm font-semibold">Allocation Parameters &amp; Upload</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="text-[11px]">Academic Year</Label>
                <Input value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} />
              </div>
              <div>
                <Label className="text-[11px]">Department</Label>
                <Input value={department} onChange={(e) => setDepartment(e.target.value)} />
              </div>
              <div>
                <Label className="text-[11px]">B.Tech Year (1-4)</Label>
                <Input type="number" min={1} max={4} value={year} onChange={(e) => setYear(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">Semester (1-2)</Label>
                <Input type="number" min={1} max={2} value={semester} onChange={(e) => setSemester(Number(e.target.value))} />
              </div>
              <div>
                <Label className="text-[11px]">Laboratory Subject</Label>
                <select
                  value={subjectCode}
                  onChange={(e) => setSubjectCode(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-2 py-2 text-xs"
                >
                  {authorizedSubjects.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <Label className="text-[11px]">Lab Section</Label>
                  <select
                    value={section}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSection(next);
                      const grp = myOptions?.authorizedGroupsBySection?.[next];
                      if (grp === "A" || grp === "B") setGroup(grp);
                    }}
                    className="w-full rounded-md border border-input bg-background px-2 py-2 text-xs"
                  >
                    {authorizedSections.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label className="text-[11px]">Group</Label>
                  <select
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-2 py-2 text-xs"
                  >
                    <option value="A">A</option>
                    <option value="B">B</option>
                  </select>
                </div>
              </div>
            </div>

            {isHod && (
              <div>
                <Label className="text-[11px]">Assign Faculty</Label>
                <select
                  value={facultyId}
                  onChange={(e) => setFacultyId(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-2.5 py-2 text-xs"
                >
                  <option value="">-- Select Faculty --</option>
                  {(overview?.facultyWorkload || []).map((f: any) => (
                    <option key={f.id} value={f.id}>
                      {f.fullName} ({f.employeeId}) — {f.assignedCount} assigned
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div
              role="button"
              tabIndex={0}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFilePreview(f);
              }}
              className={`cursor-pointer border-2 border-dashed rounded-lg p-6 text-center transition-colors ${
                dragActive ? "border-[#F58220] bg-orange-50/40" : "border-border hover:border-[#064E3B]"
              }`}
            >
              {uploading ? (
                <Loader2 className="h-6 w-6 animate-spin mx-auto mb-1.5 text-[#064E3B]" />
              ) : (
                <Upload className="h-6 w-6 mx-auto mb-1.5 text-muted-foreground" />
              )}
              <p className="font-medium">Click to upload or drag &amp; drop (.xlsx, .xls, .csv)</p>
              <p className="text-[11px] text-muted-foreground">Required: Registration Number • Optional: Student Name</p>
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                accept=".csv,.xlsx,.xls"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFilePreview(f);
                  e.target.value = "";
                }}
              />
            </div>

            <Button variant="outline" size="sm" className="w-full" onClick={downloadTemplate}>
              <Download className="h-3.5 w-3.5 mr-1.5" /> Download Allocation Template
            </Button>

            <div className="space-y-1.5 pt-2 border-t">
              <Label className="text-[11px]">Or Paste Registration Numbers (one per line)</Label>
              <textarea
                rows={3}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={"24091A0514\n24091A05C6, BUDATALA MAHAMMAD RAFI"}
                className="w-full rounded-md border border-input bg-background px-2.5 py-2 text-xs font-mono"
              />
              <div className="flex gap-2">
                <Button size="sm" variant="orange" className="flex-1" disabled={uploading} onClick={() => void handlePastePreview()}>
                  Validate &amp; Preview Pasted List
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={uploading}
                  onClick={() => {
                    setPastedText("");
                    setPreview(null);
                    setPreviewError(null);
                    setLastFile(null);
                    setLastMode(null);
                  }}
                >
                  Clear
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-semibold">
              {preview ? `Validation Preview (${preview.summary.totalRows} rows)` : "Consolidated Mapping Overview"}
            </CardTitle>
            <Button size="sm" variant="ghost" onClick={() => void refetchOverview()}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {uploading ? (
              <div className="flex flex-col items-center justify-center py-12 text-xs text-muted-foreground gap-2">
                <Loader2 className="h-6 w-6 animate-spin text-[#064E3B]" />
                <span>Validating registration numbers against Student Master DB...</span>
              </div>
            ) : previewError ? (
              <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 space-y-3 text-xs">
                <div className="flex items-start gap-2 text-red-800">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Preview could not be loaded</p>
                    <p className="text-red-700 mt-0.5">{previewError}</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={handleRetryPreview}>
                    <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Retry
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPreviewError(null)}>
                    Dismiss
                  </Button>
                </div>
              </div>
            ) : preview ? (
              <>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-xs">
                  <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Ready</span><strong>{preview.summary.readyForAllocationCount ?? (preview.summary.validCount + (preview.summary.newStudentCount ?? 0))}</strong></div>
                  <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">New Students</span><strong>{preview.summary.newStudentCount ?? 0}</strong></div>
                  <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Existing</span><strong>{preview.summary.existingStudentCount ?? 0}</strong></div>
                  <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Allocated</span><strong>{preview.summary.alreadyAllocatedCount}</strong></div>
                  <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Creds Pending</span><strong>{preview.summary.credentialsPendingCount ?? 0}</strong></div>
                  <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Conflicts / Dup</span><strong>{(preview.summary.conflictCount ?? 0) + (preview.summary.academicMismatchCount ?? 0) + (preview.summary.duplicateCount ?? 0) + (preview.summary.invalidCount ?? 0)}</strong></div>
                </div>

                {isHod && preview.summary.conflictCount > 0 && (
                  <label className="flex items-center gap-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded p-2.5">
                    <input type="checkbox" checked={allowReassign} onChange={(e) => setAllowReassign(e.target.checked)} />
                    HOD Override: Reassign {preview.summary.conflictCount} conflicting allocation(s) to selected faculty
                  </label>
                )}

                <div className="max-h-72 overflow-auto rounded border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Reg. No</TableHead>
                        <TableHead>Official Name</TableHead>
                        <TableHead>Sec / Grp</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Notes</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {preview.rows.map((r: any) => {
                        const manual = manualEdits[r.registrationNumber] || {
                          fullName: r.uploadedName || "",
                          dateOfBirth: r.uploadedDob || "",
                        };
                        const manualReady = r.status === "missing_credentials" && isValidManualEntry(r.registrationNumber);
                        return (
                        <TableRow key={`${r.rowNumber}-${r.registrationNumber}`}>
                          <TableCell className="font-mono text-xs">{r.registrationNumber}</TableCell>
                          <TableCell className="text-xs">
                            {r.status === "missing_credentials" && isHod ? (
                              <div className="space-y-1">
                                <Input
                                  value={manual.fullName}
                                  onChange={(e) =>
                                    setManualEdits((prev) => ({
                                      ...prev,
                                      [r.registrationNumber]: { ...manual, fullName: e.target.value },
                                    }))
                                  }
                                  placeholder="Full Name"
                                  className="h-7 text-xs"
                                />
                                <Input
                                  value={manual.dateOfBirth}
                                  onChange={(e) =>
                                    setManualEdits((prev) => ({
                                      ...prev,
                                      [r.registrationNumber]: { ...manual, dateOfBirth: e.target.value },
                                    }))
                                  }
                                  placeholder="DD/MM/YYYY"
                                  className="h-7 text-xs font-mono"
                                />
                              </div>
                            ) : (
                              r.officialName || r.uploadedName || "—"
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-mono">
                            {r.officialSection ? `${r.officialSection} / ${r.officialGroup || "-"}` : "—"}
                          </TableCell>
                          <TableCell>
                            <Badge variant={r.status === "valid" || r.status === "new_student" || manualReady ? "success" : "destructive"} className="text-[10px]">
                              {manualReady ? "new_student" : r.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">{manualReady ? "Ready to create & allocate" : (r.reason || "Ready")}</TableCell>
                        </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                <div className="flex flex-wrap justify-between gap-2">
                  <Button variant="outline" size="sm" onClick={downloadRejected}>
                    <Download className="h-3.5 w-3.5 mr-1.5" /> Download Rejected
                  </Button>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setPreview(null)}>Cancel</Button>
                    <Button
                      size="sm"
                      variant="orange"
                      disabled={
                        confirmMutation.isPending ||
                        ((preview.summary.validCount + (preview.summary.newStudentCount ?? 0) + (preview.rows || []).filter((r: any) => r.status === "missing_credentials" && isValidManualEntry(r.registrationNumber)).length) === 0 && !(allowReassign && isHod && preview.summary.conflictCount > 0))
                      }
                      onClick={() => confirmMutation.mutate()}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" /> Confirm Mapping
                    </Button>
                  </div>
                </div>
              </>
            ) : overviewLoading ? (
              <div className="flex items-center justify-center py-10 text-xs text-muted-foreground gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading mapping overview...
              </div>
            ) : overviewIsError ? (
              <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 space-y-2 text-xs">
                <p className="font-semibold text-red-800">Failed to load consolidated mapping overview</p>
                <p className="text-red-700">
                  {(overviewErrorObj as any)?.response?.data?.error || "Please check your connection and retry."}
                </p>
                <Button size="sm" variant="outline" onClick={() => void refetchOverview()}>
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Retry
                </Button>
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                {(!overview?.bySubject || overview.bySubject.length === 0) && (
                  <p className="text-muted-foreground py-4 text-center">
                    No active laboratory allocations found yet. Upload or paste registration numbers to preview.
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(overview?.bySubject || []).map((s: any) => (
                    <div key={s.subjectCode} className="rounded-lg border p-3 flex items-center justify-between">
                      <div>
                        <p className="font-semibold">{s.subjectName}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">{s.subjectCode}</p>
                      </div>
                      <Badge variant="secondary">{s.count} students</Badge>
                    </div>
                  ))}
                </div>

                {isHod && Array.isArray(overview?.recentBatches) && overview.recentBatches.length > 0 && (
                  <div className="space-y-2 pt-2 border-t">
                    <p className="font-semibold flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" /> Recent Allocation Batches (Rollback Capable)
                    </p>
                    {overview.recentBatches.slice(0, 5).map((b: any) => (
                      <div key={b.id} className="flex items-center justify-between rounded border px-3 py-2">
                        <div>
                          <span className="font-mono font-semibold">{b.resourceId}</span>
                          <span className="text-muted-foreground ml-2">
                            {b.details?.subjectCode} • {b.details?.facultyName} ({b.details?.created ?? 0} created)
                          </span>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[11px]"
                          disabled={rollbackMutation.isPending}
                          onClick={() => rollbackMutation.mutate(b.resourceId)}
                        >
                          <RotateCcw className="h-3 w-3 mr-1" /> Rollback
                        </Button>
                      </div>
                    ))}
                  </div>
                )}

                {Array.isArray(overview?.unallocatedStudents) && overview.unallocatedStudents.length > 0 && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50/40 p-3 space-y-1">
                    <p className="font-semibold flex items-center gap-1.5 text-amber-900">
                      <AlertTriangle className="h-3.5 w-3.5" /> Unallocated Students Detected ({overview.unallocatedStudents.length}+)
                    </p>
                    <p className="text-[11px] text-amber-800">
                      {overview.unallocatedStudents.slice(0, 6).map((u: any) => u.registrationNumber).join(", ")}
                    </p>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
