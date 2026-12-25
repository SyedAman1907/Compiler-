"use client";

import { useCallback, useEffect, useState } from "react";
import Editor from "@monaco-editor/react";
import { ensureMonacoConfigured } from "@/features/student/compiler/monacoSetup";

ensureMonacoConfigured();
import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
  XCircle,
} from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { useAuthStore } from "@/stores/authStore";
import { useThemeStore } from "@/stores/themeStore";
import { getSocket } from "@/services/socket";
import { toMonacoLanguage } from "@/lib/compilerLanguages";

interface SummaryStats {
  totalSubmissions: number;
  pendingReviews: number;
  approvedSubmissions: number;
  rejectedSubmissions: number;
  decisionEditsUsed: number;
  studentsRequiringResubmission: number;
}

interface ReviewTarget {
  submission: any;
  action: "APPROVE" | "REJECT";
  isEdit: boolean;
}

function verdictBadgeVariant(status: string): "success" | "destructive" | "secondary" | "outline" {
  if (status === "ACCEPTED") return "success";
  if (status === "WRONG_ANSWER" || status === "QUEUED" || status === "PROCESSING") return "secondary";
  if (status === "COMPILATION_ERROR" || status === "RUNTIME_ERROR" || status === "TIME_LIMIT_EXCEEDED") {
    return "destructive";
  }
  return "outline";
}

function reviewBadgeVariant(status: string): "success" | "destructive" | "outline" {
  if (status === "APPROVED") return "success";
  if (status === "REJECTED") return "destructive";
  return "outline";
}

export function FacultySubmissions() {
  const { user, token } = useAuthStore();
  const { theme } = useThemeStore();
  const isHod = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);
  const [summary, setSummary] = useState<SummaryStats>({
    totalSubmissions: 0,
    pendingReviews: 0,
    approvedSubmissions: 0,
    rejectedSubmissions: 0,
    decisionEditsUsed: 0,
    studentsRequiringResubmission: 0,
  });
  const [filterOptions, setFilterOptions] = useState<any>({
    academicYears: [],
    subjects: [],
    sections: [],
    groups: [],
    experiments: [],
    languages: [],
  });
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });

  // Filters
  const [view, setView] = useState<"submissions" | "students" | "experiments">("submissions");
  const [search, setSearch] = useState("");
  const [academicYear, setAcademicYear] = useState("ALL");
  const [year, setYear] = useState("ALL");
  const [semester, setSemester] = useState("ALL");
  const [subjectCode, setSubjectCode] = useState("ALL");
  const [section, setSection] = useState("ALL");
  const [group, setGroup] = useState("ALL");
  const [experimentId, setExperimentId] = useState("ALL");
  const [language, setLanguage] = useState("ALL");
  const [verdict, setVerdict] = useState("ALL");
  const [reviewStatus, setReviewStatus] = useState("ALL");
  const [page, setPage] = useState(1);

  // Detail Drawer
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<any | null>(null);
  const [codeUseFallback, setCodeUseFallback] = useState(false);
  const [codeMounted, setCodeMounted] = useState(false);

  // Review Decision Modal
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null);
  const [remarks, setRemarks] = useState("");
  const [facultyMarksInput, setFacultyMarksInput] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [exporting, setExporting] = useState<"csv" | "xlsx" | null>(null);

  useEffect(() => {
    if (!detailOpen || !detail || codeMounted || codeUseFallback) return;
    const t = window.setTimeout(() => setCodeUseFallback(true), 2500);
    return () => window.clearTimeout(t);
  }, [detailOpen, detail, codeMounted, codeUseFallback]);

  const buildParams = useCallback(() => {
    const params: Record<string, any> = { page, limit: 25, view };
    if (search.trim()) params.search = search.trim();
    if (academicYear !== "ALL") params.academicYear = academicYear;
    if (year !== "ALL") params.year = year;
    if (semester !== "ALL") params.semester = semester;
    if (subjectCode !== "ALL") params.subjectCode = subjectCode;
    if (section !== "ALL") params.section = section;
    if (group !== "ALL") params.group = group;
    if (experimentId !== "ALL") params.experimentId = experimentId;
    if (language !== "ALL") params.language = language;
    if (verdict !== "ALL") params.status = verdict;
    if (reviewStatus !== "ALL") params.facultyReviewStatus = reviewStatus;
    return params;
  }, [page, view, search, academicYear, year, semester, subjectCode, section, group, experimentId, language, verdict, reviewStatus]);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/faculty/submissions", { params: buildParams() });
      const d = res.data?.data;
      setRows(d?.rows || []);
      if (d?.summary) setSummary(d.summary);
      if (d?.filters) setFilterOptions(d.filters);
      if (d?.pagination) setPagination(d.pagination);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to load submissions");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [buildParams]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadList(), 150);
    return () => window.clearTimeout(t);
  }, [loadList]);

  // Real-time Socket.IO sync
  useEffect(() => {
    if (!token) return;
    const sock = getSocket(token);
    const onRefresh = () => {
      void loadList();
    };
    sock.on("submission:reviewed", onRefresh);
    sock.on("submission:accepted", onRefresh);
    sock.on("submission:result", onRefresh);
    return () => {
      sock.off("submission:reviewed", onRefresh);
      sock.off("submission:accepted", onRefresh);
      sock.off("submission:result", onRefresh);
    };
  }, [token, loadList]);

  async function openDetail(id: string) {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetail(null);
    setCodeMounted(false);
    setCodeUseFallback(false);
    try {
      const res = await api.get(`/faculty/submissions/${id}`);
      setDetail(res.data?.data || null);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to load submission details");
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  function startReview(sub: any, action: "APPROVE" | "REJECT", isEdit: boolean) {
    setRemarks("");
    const autoMarks = sub.obtainedMarks ?? sub.marksObtained ?? 0;
    const currentFacMarks = sub.facultyAwardedMarks;
    setFacultyMarksInput(
      action === "APPROVE"
        ? String(currentFacMarks != null ? currentFacMarks : autoMarks)
        : currentFacMarks != null
        ? String(currentFacMarks)
        : ""
    );
    setReviewTarget({ submission: sub, action, isEdit });
  }

  async function submitReview() {
    if (!reviewTarget) return;
    const { submission, action, isEdit } = reviewTarget;
    if ((action === "REJECT" || isEdit) && !remarks.trim()) {
      toast.error(
        isEdit
          ? "A mandatory reason is required to edit a faculty decision."
          : "A rejection reason is required."
      );
      return;
    }
    const maxM = Number(submission.maxMarks ?? 0);
    let parsedMarks: number | undefined;
    if (action === "APPROVE" || facultyMarksInput.trim() !== "") {
      if (facultyMarksInput.trim() !== "") {
        const n = Number(facultyMarksInput);
        if (!Number.isFinite(n) || n < 0 || (maxM > 0 && n > maxM)) {
          toast.error(maxM > 0 ? `Enter marks between 0 and ${maxM}.` : "Marks must be a non-negative number.");
          return;
        }
        parsedMarks = n;
      }
    }
    setSubmitting(true);
    try {
      await api.post(`/faculty/submissions/${submission.id}/review`, {
        action,
        remarks: remarks.trim() || undefined,
        facultyMarks: parsedMarks,
      });
      toast.success(
        isEdit
          ? `Decision & marks updated (0/1 edits remaining — Final Decision Locked)`
          : action === "APPROVE"
          ? "Approved & faculty marks saved to laboratory record."
          : "Submission rejected. Student notified to resubmit."
      );
      setReviewTarget(null);
      setRemarks("");
      setFacultyMarksInput("");
      await loadList();
      if (detailOpen && detail?.id === submission.id) {
        await openDetail(submission.id);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.message || "Failed to save faculty decision";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleExport(format: "csv" | "xlsx") {
    setExporting(format);
    try {
      const res = await api.get("/faculty/submissions/export", {
        params: { ...buildParams(), format },
        responseType: "blob",
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `RGMCSE_Submissions_Report.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${format.toUpperCase()} report`);
    } catch {
      toast.error("Failed to export submissions");
    } finally {
      setExporting(null);
    }
  }

  function resetFilters() {
    setSearch("");
    setAcademicYear("ALL");
    setYear("ALL");
    setSemester("ALL");
    setSubjectCode("ALL");
    setSection("ALL");
    setGroup("ALL");
    setExperimentId("ALL");
    setLanguage("ALL");
    setVerdict("ALL");
    setReviewStatus("ALL");
    setPage(1);
  }

  return (
    <PageShell
      title={isHod ? "Student Submissions Monitor (HOD Read-Only)" : "Student Submissions & Faculty Approval"}
      subtitle={
        isHod
          ? "Monitor all laboratory submissions, source code, and decision audit history. Approval actions are restricted to assigned faculty."
          : "Independent compiler verdict and digital faculty approval with strict one-time decision edit enforcement."
      }
    >
      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-5">
        {[
          { label: "Total Submissions", value: summary.totalSubmissions, accent: "#2D493B" },
          { label: "Pending Reviews", value: summary.pendingReviews, accent: "#FF7F50" },
          { label: "Approved", value: summary.approvedSubmissions, accent: "#087F5B" },
          { label: "Rejected", value: summary.rejectedSubmissions, accent: "#DC2626" },
          { label: "Decision Edits Used", value: summary.decisionEditsUsed, accent: "#6B7280" },
          { label: "Need Resubmission", value: summary.studentsRequiringResubmission, accent: "#B45309" },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-border bg-card p-3.5 shadow-sm"
            style={{ borderTop: `3px solid ${card.accent}` }}
          >
            <div className="text-[11px] font-medium text-muted-foreground">{card.label}</div>
            <div className="mt-1 text-2xl font-bold font-heading">{card.value}</div>
          </div>
        ))}
      </div>

      {/* View Switcher & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "submissions", label: "Submissions" },
              { id: "students", label: "Student-wise" },
              { id: "experiments", label: "Experiment-wise" },
            ] as const
          ).map((tab) => (
            <Button
              key={tab.id}
              size="sm"
              variant={view === tab.id ? "default" : "outline"}
              className={view === tab.id ? "bg-[#2D493B] hover:bg-[#243B30] text-white" : ""}
              onClick={() => {
                setView(tab.id);
                setPage(1);
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={resetFilters}>
            Reset Filters
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={exporting !== null}
            onClick={() => void handleExport("csv")}
          >
            {exporting === "csv" ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1" />}
            CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={exporting !== null}
            onClick={() => void handleExport("xlsx")}
          >
            {exporting === "xlsx" ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5 mr-1" />}
            Excel
          </Button>
          <Button size="sm" variant="outline" onClick={() => void loadList()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1" /> Refresh
          </Button>
        </div>
      </div>

      {/* Filters Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 mb-4 p-3 rounded-xl border border-border bg-card">
        <div className="relative lg:col-span-2">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search Reg. No, student, or experiment..."
            className="pl-9 h-9 text-xs"
          />
        </div>
        <select
          aria-label="Academic Year"
          value={academicYear}
          onChange={(e) => { setAcademicYear(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="ALL">All Academic Years</option>
          {(filterOptions.academicYears || []).map((ay: string) => (
            <option key={ay} value={ay}>{ay}</option>
          ))}
        </select>
        <select
          aria-label="Subject"
          value={subjectCode}
          onChange={(e) => { setSubjectCode(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="ALL">All Subjects</option>
          {(filterOptions.subjects || []).map((s: any) => (
            <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
          ))}
        </select>
        <select
          aria-label="Section"
          value={section}
          onChange={(e) => { setSection(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="ALL">All Sections</option>
          {(filterOptions.sections || []).map((sec: string) => (
            <option key={sec} value={sec}>{sec}</option>
          ))}
        </select>
        <select
          aria-label="Group"
          value={group}
          onChange={(e) => { setGroup(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="ALL">All Groups</option>
          {(filterOptions.groups || []).map((g: string) => (
            <option key={g} value={g}>Group {g}</option>
          ))}
        </select>
        <select
          aria-label="Year"
          value={year}
          onChange={(e) => { setYear(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="ALL">All Years</option>
          {[1, 2, 3, 4].map((y) => <option key={y} value={String(y)}>Year {y}</option>)}
        </select>
        <select
          aria-label="Semester"
          value={semester}
          onChange={(e) => { setSemester(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="ALL">All Semesters</option>
          <option value="1">Sem I</option>
          <option value="2">Sem II</option>
        </select>
        <select
          aria-label="Experiment"
          value={experimentId}
          onChange={(e) => { setExperimentId(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="ALL">All Experiments</option>
          {(filterOptions.experiments || []).map((exp: any) => (
            <option key={exp.id} value={exp.id}>{exp.title}</option>
          ))}
        </select>
        <select
          aria-label="Language"
          value={language}
          onChange={(e) => { setLanguage(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="ALL">All Languages</option>
          {["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"].map((l) => (
            <option key={l} value={l}>{l}</option>
          ))}
        </select>
        <select
          aria-label="Compiler Verdict"
          value={verdict}
          onChange={(e) => { setVerdict(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="ALL">All Verdicts</option>
          {["ACCEPTED", "WRONG_ANSWER", "COMPILATION_ERROR", "RUNTIME_ERROR", "TIME_LIMIT_EXCEEDED"].map((v) => (
            <option key={v} value={v}>{v}</option>
          ))}
        </select>
        <select
          aria-label="Faculty Review Status"
          value={reviewStatus}
          onChange={(e) => { setReviewStatus(e.target.value); setPage(1); }}
          className="h-9 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="ALL">All Review Statuses</option>
          <option value="PENDING_REVIEW">PENDING_REVIEW</option>
          <option value="APPROVED">APPROVED</option>
          <option value="REJECTED">REJECTED</option>
        </select>
      </div>

      {/* Main Data Table */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-[#2D493B]" />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-16 text-center text-sm text-muted-foreground">
          No submissions match the selected filters.
        </div>
      ) : view === "students" ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Year-Sem / Sec / Grp</TableHead>
                <TableHead className="text-right">Total Subs</TableHead>
                <TableHead className="text-right">Pending</TableHead>
                <TableHead className="text-right">Approved</TableHead>
                <TableHead className="text-right">Rejected</TableHead>
                <TableHead className="text-right">Unique Approved Exps</TableHead>
                <TableHead>Latest Submission (IST)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.registrationNumber}>
                  <TableCell>
                    <div className="font-semibold text-sm">{r.studentName}</div>
                    <div className="font-mono text-xs text-muted-foreground">{r.registrationNumber}</div>
                  </TableCell>
                  <TableCell className="text-xs">
                    {r.year && r.semester ? `${r.year}-${r.semester}` : "—"} / {r.section || "—"} / {r.group || "—"}
                  </TableCell>
                  <TableCell className="text-right font-mono">{r.totalSubmissions}</TableCell>
                  <TableCell className="text-right font-mono text-[#FF7F50]">{r.pending}</TableCell>
                  <TableCell className="text-right font-mono text-emerald-700">{r.approved}</TableCell>
                  <TableCell className="text-right font-mono text-destructive">{r.rejected}</TableCell>
                  <TableCell className="text-right font-mono font-semibold">{r.uniqueApproved}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.latestSubmittedAtIst}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : view === "experiments" ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Subject</TableHead>
                <TableHead>Experiment</TableHead>
                <TableHead className="text-right">Unique Students</TableHead>
                <TableHead className="text-right">Total Subs</TableHead>
                <TableHead className="text-right">Pending</TableHead>
                <TableHead className="text-right">Approved</TableHead>
                <TableHead className="text-right">Rejected</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={`${r.subjectCode}-${r.experimentId || i}`}>
                  <TableCell>
                    <Badge variant="outline">{r.subjectCode}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="font-semibold text-sm">
                      {r.experimentNo ? `Exp ${r.experimentNo}: ` : ""}{r.experimentTitle}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-mono">{r.uniqueStudents}</TableCell>
                  <TableCell className="text-right font-mono">{r.totalSubmissions}</TableCell>
                  <TableCell className="text-right font-mono text-[#FF7F50]">{r.pending}</TableCell>
                  <TableCell className="text-right font-mono text-emerald-700">{r.approved}</TableCell>
                  <TableCell className="text-right font-mono text-destructive">{r.rejected}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Academic</TableHead>
                <TableHead>Subject &amp; Experiment</TableHead>
                <TableHead>Lang / Ver</TableHead>
                <TableHead>Submitted (IST)</TableHead>
                <TableHead>Compiler Verdict</TableHead>
                <TableHead className="text-right">Tests / Marks</TableHead>
                <TableHead>Faculty Review</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <div className="font-semibold text-xs">{s.studentName}</div>
                    <div className="font-mono text-[11px] text-muted-foreground">{s.registrationNumber}</div>
                  </TableCell>
                  <TableCell className="text-[11px] text-muted-foreground whitespace-nowrap">
                    <div>{s.academicYear || "—"} • {s.year && s.semester ? `${s.year}-${s.semester}` : "—"}</div>
                    <div>Sec {s.section || "—"} • Grp {s.group || "—"}</div>
                  </TableCell>
                  <TableCell className="max-w-[220px]">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px]">{s.subjectCode}</Badge>
                      {s.experimentNo && (
                        <span className="text-[10px] font-mono text-muted-foreground">Exp {s.experimentNo}</span>
                      )}
                    </div>
                    <div className="text-xs font-medium truncate mt-0.5">{s.experimentTitle}</div>
                  </TableCell>
                  <TableCell className="text-xs font-mono whitespace-nowrap">
                    <div>{s.language}</div>
                    <div className="text-[10px] text-muted-foreground">v{s.version || 1}</div>
                  </TableCell>
                  <TableCell className="text-[11px] text-muted-foreground whitespace-nowrap">
                    {s.submittedAtIst}
                  </TableCell>
                  <TableCell>
                    <Badge variant={verdictBadgeVariant(s.status)} className="text-[10px]">
                      {s.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs whitespace-nowrap">
                    <div>{s.passedTestCases}/{s.totalTestCases} TC</div>
                    <div className="font-semibold">Auto: {s.obtainedMarks}/{s.maxMarks}</div>
                    {s.facultyAwardedMarks != null && (
                      <div className="text-[10px] text-[#087F5B] font-semibold">
                        Fac: {s.facultyAwardedMarks}/{s.maxMarks}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="space-y-1">
                      <Badge variant={reviewBadgeVariant(s.facultyReviewStatus)} className="text-[10px]">
                        {s.facultyReviewStatus}
                      </Badge>
                      <div className="text-[10px] text-muted-foreground whitespace-nowrap flex items-center gap-1">
                        {s.isFinalLocked ? (
                          <>
                            <Lock className="h-3 w-3" /> Final Decision Locked (0/1)
                          </>
                        ) : (
                          <span>Edits left: {s.decisionEditsRemaining}/1</span>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        onClick={() => void openDetail(s.id)}
                      >
                        <Eye className="h-3.5 w-3.5 mr-1" /> View
                      </Button>
                      {s.canInitialReview && (
                        <>
                          <Button
                            size="sm"
                            className="h-7 px-2 text-xs bg-[#087F5B] hover:bg-[#06684A] text-white"
                            onClick={() => startReview(s, "APPROVE", false)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve &amp; Save Marks
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            className="h-7 px-2 text-xs"
                            onClick={() => startReview(s, "REJECT", false)}
                          >
                            <XCircle className="h-3.5 w-3.5 mr-1" /> Reject
                          </Button>
                        </>
                      )}
                      {s.canEditDecision && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs border-[#FF7F50] text-[#FF7F50] hover:bg-[#FF7F50]/10"
                          onClick={() =>
                            startReview(
                              s,
                              s.facultyReviewStatus === "APPROVED" ? "REJECT" : "APPROVE",
                              true
                            )
                          }
                        >
                          <Edit3 className="h-3.5 w-3.5 mr-1" /> Edit Decision &amp; Marks
                        </Button>
                      )}
                      {!isHod && s.isFinalLocked && (
                        <Button size="sm" variant="ghost" disabled className="h-7 px-2 text-xs">
                          <Lock className="h-3.5 w-3.5 mr-1" /> Locked
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Pagination */}
      <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
        <span>
          Page {pagination.page} of {pagination.totalPages} ({pagination.total} records)
        </span>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={pagination.page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
          >
            Next
          </Button>
        </div>
      </div>

      {/* View Submission Slide-Over Drawer */}
      {detailOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
          onClick={() => setDetailOpen(false)}
        >
          <div
            className="h-full w-full max-w-4xl overflow-y-auto bg-background border-l border-border p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div>
                <h2 className="text-lg font-bold font-heading">
                  {detail?.experiment?.experimentNo ? `Exp ${detail.experiment.experimentNo}: ` : ""}
                  {detail?.experiment?.title || "Submission Details"}
                </h2>
                {detail && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {detail.student?.fullName} ({detail.student?.registrationNumber}) •{" "}
                    {detail.subject?.code} • Sec {detail.student?.section || "—"} • Grp{" "}
                    {detail.student?.group || "—"} • v{detail.version} • {detail.submittedAtIst}
                  </p>
                )}
              </div>
              <Button variant="ghost" size="icon" onClick={() => setDetailOpen(false)} aria-label="Close drawer">
                <X className="h-4 w-4" />
              </Button>
            </div>

            {detailLoading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : detail ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      <div className="text-[10px] text-muted-foreground">Compiler Verdict</div>
                      <Badge variant={verdictBadgeVariant(detail.status)}>{detail.status}</Badge>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">Tests / Marks</div>
                      <div className="font-mono font-bold">
                        {detail.passedTestCases}/{detail.totalTestCases} TC • {detail.obtainedMarks}/{detail.maxMarks} marks
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">Faculty Review</div>
                      <Badge variant={reviewBadgeVariant(detail.facultyReviewStatus)}>
                        {detail.facultyReviewStatus}
                      </Badge>
                    </div>
                    <div>
                      <div className="text-[10px] text-muted-foreground">Decision Edits</div>
                      <div className="font-mono font-semibold">
                        {detail.isFinalLocked
                          ? "0/1 (Final Decision Locked)"
                          : `${detail.decisionEditsRemaining}/1 remaining`}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {detail.canInitialReview && (
                      <>
                        <Button
                          size="sm"
                          className="bg-[#087F5B] hover:bg-[#06684A] text-white"
                          onClick={() => startReview(detail, "APPROVE", false)}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => startReview(detail, "REJECT", false)}
                        >
                          Reject
                        </Button>
                      </>
                    )}
                    {detail.canEditDecision && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-[#FF7F50] text-[#FF7F50]"
                        onClick={() =>
                          startReview(
                            detail,
                            detail.facultyReviewStatus === "APPROVED" ? "REJECT" : "APPROVE",
                            true
                          )
                        }
                      >
                        <Edit3 className="h-3.5 w-3.5 mr-1" /> Edit Decision (1/1)
                      </Button>
                    )}
                    {detail.isHodReadOnly && (
                      <Badge variant="secondary">HOD Read-Only Monitor</Badge>
                    )}
                  </div>
                </div>

                {/* Read-only Monaco Code Viewer with instant fallback */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>Submitted Source Code ({detail.language}) • Version v{detail.version}</span>
                    {detail.executionTimeMs != null && (
                      <span className="font-mono text-muted-foreground">{detail.executionTimeMs} ms</span>
                    )}
                  </div>
                  <div className="h-80 rounded-lg border border-border overflow-auto bg-[#0F172A] text-slate-100">
                    {codeUseFallback ? (
                      <pre className="p-4 font-mono text-xs leading-6 whitespace-pre overflow-x-auto">
                        <code>{detail.code || "// No source code recorded for this submission."}</code>
                      </pre>
                    ) : (
                      <Editor
                        height="100%"
                        language={toMonacoLanguage(detail.language)}
                        value={detail.code || ""}
                        theme={theme === "dark" ? "cynex-dark" : "cynex-light"}
                        onMount={() => setCodeMounted(true)}
                        loading={
                          <pre className="p-4 font-mono text-xs leading-6 whitespace-pre overflow-x-auto">
                            <code>{detail.code || "// Loading source code..."}</code>
                          </pre>
                        }
                        options={{
                          readOnly: true,
                          domReadOnly: true,
                          minimap: { enabled: false },
                          scrollBeyondLastLine: false,
                          fontSize: 13,
                          automaticLayout: true,
                        }}
                      />
                    )}
                  </div>
                </div>

                {/* Test Case Results */}
                <div className="space-y-2">
                  <h3 className="text-sm font-bold font-heading">Test Case Evaluation</h3>
                  {(detail.testResults || []).length === 0 ? (
                    <p className="text-xs text-muted-foreground">No test case records available.</p>
                  ) : (
                    <div className="space-y-2">
                      {detail.testResults.map((tr: any) => (
                        <div
                          key={tr.index}
                          className="rounded-lg border border-border bg-card p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              Case #{tr.index} {tr.isHidden ? "(Hidden)" : "(Sample)"} • {tr.marks} marks
                            </span>
                            <Badge variant={tr.passed ? "success" : "destructive"}>{tr.status}</Badge>
                          </div>
                          {tr.output && (
                            <pre className="rounded bg-muted p-2 font-mono text-[11px] overflow-x-auto">
                              Output: {tr.output}
                            </pre>
                          )}
                          {tr.error && (
                            <pre className="rounded bg-destructive/10 text-destructive p-2 font-mono text-[11px] overflow-x-auto">
                              Error: {tr.error}
                            </pre>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Review Audit History */}
                <div className="space-y-2">
                  <h3 className="text-sm font-bold font-heading">Faculty Decision Audit History</h3>
                  {(detail.reviewAudits || []).length === 0 ? (
                    <p className="text-xs text-muted-foreground">No faculty decisions recorded yet (PENDING_REVIEW).</p>
                  ) : (
                    <div className="space-y-2">
                      {detail.reviewAudits.map((a: any) => (
                        <div key={a.id} className="rounded-lg border border-border bg-card p-3 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              {a.action} ({a.previousStatus || "—"} → {a.newStatus})
                            </span>
                            <span className="text-muted-foreground">{a.createdAtIst}</span>
                          </div>
                          <div className="text-muted-foreground mt-0.5">
                            By {a.actorName} • {a.editNumber === 0 ? "Initial Decision" : "One-Time Edit (1/1 Used)"}
                          </div>
                          {a.reason && <div className="mt-1">Reason: {a.reason}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Submission Version History */}
                <div className="space-y-2">
                  <h3 className="text-sm font-bold font-heading">Submission Version History</h3>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Ver</TableHead>
                          <TableHead>Language</TableHead>
                          <TableHead>Verdict</TableHead>
                          <TableHead>Marks</TableHead>
                          <TableHead>Faculty Review</TableHead>
                          <TableHead>Submitted (IST)</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(detail.submissionHistory || []).map((h: any) => (
                          <TableRow key={h.id} className={h.id === detail.id ? "bg-[#F3EADB]/40 dark:bg-muted/40" : ""}>
                            <TableCell className="font-mono">v{h.version}</TableCell>
                            <TableCell className="font-mono text-xs">{h.language}</TableCell>
                            <TableCell><Badge variant={verdictBadgeVariant(h.status)} className="text-[10px]">{h.status}</Badge></TableCell>
                            <TableCell className="font-mono text-xs">{h.obtainedMarks}</TableCell>
                            <TableCell><Badge variant={reviewBadgeVariant(h.facultyReviewStatus)} className="text-[10px]">{h.facultyReviewStatus}</Badge></TableCell>
                            <TableCell className="text-[11px] text-muted-foreground">{h.submittedAtIst}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                {/* Related Violations */}
                {(detail.violations || []).length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-sm font-bold font-heading flex items-center gap-1.5 text-destructive">
                      <ShieldAlert className="h-4 w-4" /> Related Anti-Cheating Violations
                    </h3>
                    <div className="space-y-1.5">
                      {detail.violations.map((v: any) => (
                        <div key={v.id} className="rounded border border-destructive/30 bg-destructive/5 p-2.5 text-xs">
                          <strong>{v.type}</strong> • {v.reviewStatus} • {v.timestampIst}
                          {v.description && <div className="text-muted-foreground">{v.description}</div>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* Approve / Reject / One-Time Edit Modal */}
      <Dialog
        open={Boolean(reviewTarget)}
        onOpenChange={(o) => {
          if (!o && !submitting) setReviewTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-heading">
              {reviewTarget?.isEdit
                ? `Edit Decision → ${reviewTarget.action === "APPROVE" ? "APPROVED" : "REJECTED"}`
                : reviewTarget?.action === "APPROVE"
                ? "Approve Submission"
                : "Reject Submission"}
            </DialogTitle>
          </DialogHeader>
          {reviewTarget && (
            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-border bg-muted/40 p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>{reviewTarget.submission.studentName || reviewTarget.submission.student?.fullName}</strong>{" "}
                  ({reviewTarget.submission.registrationNumber || reviewTarget.submission.student?.registrationNumber}) •{" "}
                  Current: <strong>{reviewTarget.submission.facultyReviewStatus}</strong>
                </div>
                <span className="font-mono text-[11px] font-semibold">
                  Automated: {reviewTarget.submission.obtainedMarks ?? 0}/{reviewTarget.submission.maxMarks ?? 0}
                </span>
              </div>
              {reviewTarget.isEdit && (
                <div className="rounded-lg border border-[#FF7F50]/50 bg-[#FF7F50]/10 p-2.5 text-[#9A3412] dark:text-[#FDBA74] font-medium">
                  One-time decision &amp; marks edit (1/1 remaining). After saving, this submission will be permanently locked (0/1). Even HOD cannot reset this limit.
                </div>
              )}
              {reviewTarget.action === "APPROVE" && (
                <div className="space-y-1.5">
                  <Label htmlFor="faculty-marks-input">
                    Faculty Marks (0 – {reviewTarget.submission.maxMarks || "max"})
                  </Label>
                  <Input
                    id="faculty-marks-input"
                    type="number"
                    min={0}
                    max={reviewTarget.submission.maxMarks > 0 ? reviewTarget.submission.maxMarks : undefined}
                    step="0.5"
                    value={facultyMarksInput}
                    onChange={(e) => setFacultyMarksInput(e.target.value)}
                    placeholder={`Prepopulated with automated marks (${reviewTarget.submission.obtainedMarks ?? 0})`}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label>
                  {reviewTarget.action === "APPROVE" && !reviewTarget.isEdit
                    ? "Remarks (Optional)"
                    : "Mandatory Reason"}
                </Label>
                <Textarea
                  rows={3}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder={
                    reviewTarget.isEdit
                      ? "Explain why the previous decision is being changed..."
                      : reviewTarget.action === "REJECT"
                      ? "Explain what needs to be corrected before resubmission..."
                      : "Optional feedback for the student..."
                  }
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={submitting} onClick={() => setReviewTarget(null)}>
              Cancel
            </Button>
            <Button
              variant={reviewTarget?.action === "REJECT" ? "destructive" : "default"}
              className={reviewTarget?.action === "APPROVE" ? "bg-[#087F5B] hover:bg-[#06684A] text-white" : ""}
              disabled={
                submitting ||
                ((reviewTarget?.action === "REJECT" || reviewTarget?.isEdit) && !remarks.trim())
              }
              onClick={() => void submitReview()}
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
              {reviewTarget?.isEdit
                ? "Confirm Final Edit (0/1)"
                : reviewTarget?.action === "APPROVE"
                ? "Confirm Approval"
                : "Confirm Rejection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
