import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getSocket } from "@/services/socket";
import { useAuthStore } from "@/stores/authStore";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FlaskConical,
  GitBranch,
  GraduationCap,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Student360Modal } from "@/components/academic/AcademicIntelligencePanels";
import { ErrorState } from "@/components/feedback/States";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const TABS = [
  { key: "overview", label: "Department Overview", icon: BarChart3 },
  { key: "faculty", label: "Faculty Analytics", icon: GraduationCap },
  { key: "subjects", label: "Subject Analytics", icon: FlaskConical },
  { key: "students", label: "Student Analytics", icon: Users },
  { key: "sections", label: "Section Comparison", icon: GitBranch },
  { key: "laboratories", label: "Laboratory Analytics", icon: Activity },
  { key: "alerts", label: "Support Alerts", icon: ShieldAlert },
] as const;

type TabKey = (typeof TABS)[number]["key"];

export function HodAcademicIntelligencePage() {
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { token } = useAuthStore();
  const activeTab: TabKey = TABS.some((t) => t.key === tab) ? (tab as TabKey) : "overview";
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});

  // Real-time Socket.IO cache invalidation for live HOD analytics
  useEffect(() => {
    if (!token) return;
    const sock = getSocket(token);
    const invalidateAll = () => {
      void queryClient.invalidateQueries({ queryKey: ["hod-academic-intelligence-v2"] });
      void queryClient.invalidateQueries({ queryKey: ["hod-ai-matrix"] });
      void queryClient.invalidateQueries({ queryKey: ["hod-ai-alerts"] });
    };
    sock.on("submission:reviewed", invalidateAll);
    sock.on("submission:accepted", invalidateAll);
    sock.on("lab-record:updated", invalidateAll);
    return () => {
      sock.off("submission:reviewed", invalidateAll);
      sock.off("submission:accepted", invalidateAll);
      sock.off("lab-record:updated", invalidateAll);
    };
  }, [token, queryClient]);

  const [academicYear, setAcademicYear] = useState("");
  const [yearSem, setYearSem] = useState("");
  const [subjectCode, setSubjectCode] = useState("");
  const [facultyId, setFacultyId] = useState("");
  const [section, setSection] = useState("");
  const [group, setGroup] = useState("");
  const [expandedFaculty, setExpandedFaculty] = useState<Record<string, boolean>>({});
  const [studentSearchInput, setStudentSearchInput] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [profileRegNo, setProfileRegNo] = useState<string | null>(null);
  const [completionThreshold, setCompletionThreshold] = useState(50);
  const [selectedCell, setSelectedCell] = useState<any | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setStudentSearch(studentSearchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [studentSearchInput]);

  const queryParams = new URLSearchParams();
  if (academicYear) queryParams.set("academicYear", academicYear);
  if (yearSem) {
    const [y, s] = yearSem.split("-");
    if (y) queryParams.set("year", y);
    if (s) queryParams.set("semester", s);
  }
  if (subjectCode) queryParams.set("subjectCode", subjectCode);
  if (facultyId) queryParams.set("facultyId", facultyId);
  if (section) queryParams.set("section", section);
  if (group) queryParams.set("group", group);
  const qs = queryParams.toString();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["hod-academic-intelligence-v2", qs],
    queryFn: async () => {
      const res = await api.get(`/portal/hod/academic-intelligence${qs ? `?${qs}` : ""}`);
      return res.data?.data;
    },
  });

  const { data: studentsData, isLoading: studentsLoading } = useQuery({
    queryKey: ["hod-ai-students", studentSearch, section, group],
    queryFn: async () => {
      const p = new URLSearchParams({ limit: "25", page: "1" });
      if (studentSearch) p.set("search", studentSearch);
      if (section) p.set("section", section);
      if (group) p.set("group", group);
      const res = await api.get(`/portal/hod/students?${p.toString()}`);
      return res.data?.data;
    },
    enabled: activeTab === "students",
  });

  const { data: matrixData, isLoading: matrixLoading } = useQuery({
    queryKey: ["hod-ai-matrix", subjectCode, section, group, facultyId],
    queryFn: async () => {
      const p = new URLSearchParams({ page: "1", limit: "25" });
      if (subjectCode) p.set("subjectCode", subjectCode);
      if (section) p.set("section", section);
      if (group) p.set("group", group);
      if (facultyId) p.set("facultyId", facultyId);
      const res = await api.get(`/portal/hod/academic-intelligence/matrix?${p.toString()}`);
      return res.data?.data;
    },
    enabled: activeTab === "laboratories",
  });

  const { data: schedulesData } = useQuery({
    queryKey: ["hod-ai-schedules"],
    queryFn: async () => {
      const res = await api.get("/portal/hod/lab-schedules");
      return res.data?.data;
    },
    enabled: activeTab === "laboratories",
  });

  const { data: alertsData, isLoading: alertsLoading } = useQuery({
    queryKey: ["hod-ai-alerts", completionThreshold, subjectCode, section],
    queryFn: async () => {
      const p = new URLSearchParams({ completionThreshold: String(completionThreshold) });
      if (subjectCode) p.set("subjectCode", subjectCode);
      if (section) p.set("section", section);
      const res = await api.get(`/portal/hod/academic-intelligence/alerts?${p.toString()}`);
      return res.data?.data;
    },
    enabled: activeTab === "alerts",
  });

  const alertActionMutation = useMutation({
    mutationFn: async (payload: { alertId: string; action: "ACKNOWLEDGE" | "FOLLOW_UP" | "RESOLVE"; note?: string }) => {
      const res = await api.post("/portal/hod/academic-intelligence/alerts/action", payload);
      return res.data?.data;
    },
    onSuccess: () => {
      toast.success("Alert status updated");
      void queryClient.invalidateQueries({ queryKey: ["hod-ai-alerts"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to update alert"),
  });

  const handleExport = async (format: "csv" | "xlsx" | "pdf") => {
    try {
      const p = new URLSearchParams(queryParams);
      p.set("format", format);
      const res = await api.get(`/portal/hod/academic-intelligence/export?${p.toString()}`, {
        responseType: "blob",
      });
      const blob = new Blob([res.data], { type: String(res.headers["content-type"] || "application/octet-stream") });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `RGMCSE_Academic_Intelligence.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${format.toUpperCase()} report`);
    } catch {
      toast.error(`Failed to export ${format.toUpperCase()} report`);
    }
  };

  if (isError) return <ErrorState onRetry={() => void refetch()} />;

  const overview = data?.overview;
  const facultySummaries = data?.facultySummaries || [];
  const subjectCharts = data?.charts?.subjectCompletion || [];
  const sectionCharts = data?.charts?.sectionPerformance || [];
  const groupCharts = data?.charts?.groupPerformance || [];
  const weeklySubs = data?.charts?.weeklySubmissions || [];
  const opts = data?.filterOptions;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 rounded-xl border border-[#2D493B]/15 bg-[#F3EADB]/60 p-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#2D493B]">
            Academic Intelligence
          </h1>
          <p className="text-xs text-[#2D493B]/75 mt-0.5">
            Real-time RGMCET CSE department analytics, subject-wise allocations, matrix &amp; support alerts
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => void handleExport("csv")}>
            <Download className="h-3.5 w-3.5 mr-1" /> CSV
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleExport("xlsx")}>
            <Download className="h-3.5 w-3.5 mr-1" /> Excel
          </Button>
          <Button size="sm" className="bg-[#2D493B] hover:bg-[#243b2f] text-white" onClick={() => void handleExport("pdf")}>
            <Download className="h-3.5 w-3.5 mr-1" /> PDF Report
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Section subtitle (navigation lives in the 8-group accordion sidebar) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground border-b border-border pb-2">
        <span className="font-semibold text-[#2D493B] uppercase tracking-wider">
          {TABS.find((t) => t.key === activeTab)?.label || "Department Overview"}
        </span>
        <div className="flex flex-wrap gap-1.5">
          {TABS.filter((t) => t.key === activeTab).map((t) => (
            <Badge key={t.key} variant="outline" className="text-[10px]">Live Database View</Badge>
          ))}
        </div>
      </div>

      {/* Global Filters */}
      <div className="flex flex-wrap gap-2 items-center text-xs">
        <select value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2.5">
          <option value="">All Academic Years</option>
          {(opts?.academicYears || ["2026-2027", "2025-2026"]).map((y: string) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>
        <select value={yearSem} onChange={(e) => setYearSem(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2.5">
          <option value="">All Years / Sem</option>
          <option value="3-2">III B.Tech — II Sem (3-2)</option>
          <option value="2-2">II B.Tech — II Sem (2-2)</option>
        </select>
        <select value={subjectCode} onChange={(e) => setSubjectCode(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2.5">
          <option value="">All Subjects</option>
          {(opts?.subjects || [{ code: "ML", name: "ML" }, { code: "CNS", name: "CNS" }]).map((s: any) => (
            <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
          ))}
        </select>
        <select value={facultyId} onChange={(e) => setFacultyId(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2.5">
          <option value="">All Faculty</option>
          {(opts?.faculty || []).map((f: any) => (
            <option key={f.id} value={f.id}>{f.name} ({f.employeeId})</option>
          ))}
        </select>
        <select value={section} onChange={(e) => setSection(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2.5">
          <option value="">All Sections</option>
          {["A1", "A2", "A3", "A4", "A5", "A6"].map((s) => (
            <option key={s} value={s}>Section {s}</option>
          ))}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2.5">
          <option value="">All Groups</option>
          <option value="A">Group A</option>
          <option value="B">Group B</option>
        </select>
        {(academicYear || yearSem || subjectCode || facultyId || section || group) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setAcademicYear("");
              setYearSem("");
              setSubjectCode("");
              setFacultyId("");
              setSection("");
              setGroup("");
            }}
          >
            Clear Filters
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16 text-xs text-muted-foreground gap-2">
          <Loader2 className="h-5 w-5 animate-spin text-[#2D493B]" /> Loading department intelligence...
        </div>
      ) : (
        <>
          {/* OVERVIEW */}
          {activeTab === "overview" && overview && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                {[
                  { label: "Unique Students", value: overview.totalStudents, href: "/admin/academic-intelligence/students", hint: `${data?.totals?.totalAllocations ?? 0} total subject allocations` },
                  { label: "Assigned Faculty", value: overview.assignedFacultyCount ?? overview.totalFaculty, href: "/admin/academic-intelligence/faculty", hint: `Active: ${overview.activeFacultyCount ?? overview.totalFaculty} • Registered: ${overview.registeredFacultyCount ?? overview.totalFaculty}` },
                  { label: "Active Labs", value: overview.activeLaboratories, href: "/admin/academic-intelligence/subjects", hint: `${data?.totals?.totalAllocations ?? 0} allocations` },
                  { label: "Problems Solved", value: overview.uniqueProblemsSolved, href: "/admin/submissions", hint: `${overview.totalSubmissionAttempts ?? 0} total attempts` },
                  { label: "Pending Approvals", value: overview.pendingApprovals, href: "/admin/submissions", hint: `Record approvals: ${overview.pendingRecordApprovals ?? 0}` },
                  { label: "Approved Records", value: overview.approvedRecords, href: "/admin/lab-records" },
                  { label: "Pending Violations", value: overview.pendingViolationReviews, href: "/admin/violations" },
                  { label: "Assigned Exp.", value: overview.assignedExperiments, href: "/admin/academic-intelligence/laboratories" },
                  { label: "Completed Exp.", value: overview.completedExperiments, href: "/admin/academic-intelligence/laboratories" },
                  { label: "Attendance %", value: `${overview.attendancePct}%`, href: "/admin/attendance" },
                  { label: "Avg Internal Marks", value: overview.avgInternalMarks ?? "Not Entered", href: "/admin/marks" },
                  { label: "Feedback Count", value: overview.feedbackCount, href: "/admin/feedback" },
                ].map((k) => (
                  <button
                    key={k.label}
                    type="button"
                    onClick={() => navigate(k.href)}
                    title={k.hint || k.label}
                    className="text-left rounded-xl border border-border bg-card p-3.5 hover:border-[#FF7F50] hover:shadow-sm transition-all"
                  >
                    <p className="text-[11px] text-muted-foreground">{k.label}</p>
                    <p className="text-lg font-bold text-[#2D493B] mt-1">{k.value}</p>
                    {k.hint && <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{k.hint}</p>}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-border bg-card p-4">
                  <h2 className="text-sm font-bold text-[#2D493B] mb-3">Subject Completion %</h2>
                  {subjectCharts.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-10 text-center">No active laboratory allocations yet.</p>
                  ) : (
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={subjectCharts}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="avgCompletionPct" fill="#2D493B" radius={[6, 6, 0, 0]} name="Completion %" />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>

                <div className="rounded-xl border border-border bg-card p-4">
                  <h2 className="text-sm font-bold text-[#2D493B] mb-3">Weekly Submissions (Last 7 Days)</h2>
                  {weeklySubs.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-10 text-center">No submissions in the last 7 days.</p>
                  ) : (
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={weeklySubs}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="total" fill="#2D493B" radius={[4, 4, 0, 0]} name="Total" />
                        <Bar dataKey="accepted" fill="#FF7F50" radius={[4, 4, 0, 0]} name="Accepted" />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* FACULTY ANALYTICS */}
          {activeTab === "faculty" && (
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8" />
                    <TableHead>Faculty</TableHead>
                    <TableHead>Subjects</TableHead>
                    <TableHead>Sections</TableHead>
                    <TableHead>Students</TableHead>
                    <TableHead>Completion %</TableHead>
                    <TableHead>Pending Approvals</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {facultySummaries.map((f: any) => {
                    const isOpen = Boolean(expandedFaculty[f.facultyId]);
                    return (
                      <>
                        <TableRow
                          key={f.facultyId}
                          className="cursor-pointer hover:bg-[#F3EADB]/30"
                          onClick={() =>
                            setExpandedFaculty((prev) => ({ ...prev, [f.facultyId]: !prev[f.facultyId] }))
                          }
                        >
                          <TableCell>
                            {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </TableCell>
                          <TableCell>
                            <div className="font-semibold text-xs">{f.facultyName}</div>
                            <div className="text-[11px] font-mono text-muted-foreground">{f.employeeId}</div>
                          </TableCell>
                          <TableCell className="text-xs">{f.subjects.join(", ") || "—"}</TableCell>
                          <TableCell className="text-xs">{f.assignedSections.join(", ") || "—"}</TableCell>
                          <TableCell className="font-mono text-xs">{f.totalStudents}</TableCell>
                          <TableCell className="font-mono text-xs">{f.avgCompletionPct}%</TableCell>
                          <TableCell className="font-mono text-xs">{f.pendingApprovals}</TableCell>
                        </TableRow>
                        {isOpen && (
                          <TableRow key={`${f.facultyId}-details`} className="bg-[#F3EADB]/20">
                            <TableCell colSpan={7} className="p-3">
                              {f.sections.length === 0 ? (
                                <p className="text-xs text-muted-foreground">No active student allocations assigned yet.</p>
                              ) : (
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                  {f.sections.map((s: any) => (
                                    <div key={`${s.subjectCode}-${s.section}-${s.group}`} className="rounded border border-border bg-card p-2.5 text-xs">
                                      <div className="font-semibold">{s.subjectCode} • Sec {s.section} • Grp {s.group}</div>
                                      <div className="text-muted-foreground mt-0.5">
                                        Students: {s.assignedStudents} • Completion: {s.avgCompletionPct}% • Approved: {s.recordEligibleCount}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        )}
                      </>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {/* SUBJECT ANALYTICS (Expandable ML & CNS cards) */}
          {activeTab === "subjects" && (
            <div className="space-y-4">
              {subjectCharts.length === 0 ? (
                <div className="rounded-xl border border-border bg-card p-8 text-center text-xs text-muted-foreground">
                  No active subject allocations found for the selected filters.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {subjectCharts.map((s: any) => {
                    const isOpen = expandedSubjects[s.label] !== false;
                    return (
                      <div key={s.label} className="rounded-xl border border-border bg-card p-4 space-y-3 text-xs">
                        <button
                          type="button"
                          onClick={() => setExpandedSubjects((prev) => ({ ...prev, [s.label]: !isOpen }))}
                          className="flex w-full items-center justify-between text-left"
                        >
                          <div className="flex items-center gap-2">
                            {isOpen ? <ChevronDown className="h-4 w-4 text-[#2D493B]" /> : <ChevronRight className="h-4 w-4 text-[#2D493B]" />}
                            <div>
                              <h3 className="text-sm font-bold text-[#2D493B]">{s.label} — {s.subjectName}</h3>
                              <p className="text-[11px] text-muted-foreground">
                                {s.uniqueStudents ?? s.allocations} unique students • {s.allocations} allocations
                              </p>
                            </div>
                          </div>
                          <Badge variant="secondary">
                            {s.avgCompletionPct === null || s.avgCompletionPct === undefined
                              ? "Not Available"
                              : `${s.avgCompletionPct}%`}
                          </Badge>
                        </button>
                        {isOpen && (
                          <div className="space-y-2.5 pt-2 border-t border-border">
                            <p className="text-muted-foreground"><strong>Faculty:</strong> {s.facultyNames?.join(", ") || "—"}</p>
                            <p className="text-muted-foreground"><strong>Sections:</strong> {s.sections?.join(", ") || "—"} • <strong>Groups:</strong> {s.groups?.join(", ") || "—"}</p>
                            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-center">
                              <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Assigned Exp</span><strong>{s.totalExperiments}</strong></div>
                              <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Attempted</span><strong>{s.attemptedExperiments ?? 0}</strong></div>
                              <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Accepted</span><strong>{s.acceptedExperiments ?? 0}</strong></div>
                              <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Pending Rev</span><strong className="text-[#FF7F50]">{s.pendingReviews ?? 0}</strong></div>
                              <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Approved</span><strong className="text-emerald-700">{s.approvedExperiments ?? 0}</strong></div>
                              <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Rejected</span><strong className="text-destructive">{s.rejectedExperiments ?? 0}</strong></div>
                              <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Avg Marks</span><strong>{s.averageMarks ?? "N/A"}</strong></div>
                              <div className="rounded border p-2"><span className="block text-[10px] text-muted-foreground">Attendance</span><strong>{s.attendancePct != null ? `${s.attendancePct}%` : "N/A"}</strong></div>
                            </div>
                            <div className="flex flex-wrap gap-2 pt-1">
                              <Button size="sm" variant="outline" onClick={() => { setSubjectCode(s.label); navigate("/admin/academic-intelligence/faculty"); }}>
                                Faculty Report
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => { setSubjectCode(s.label); navigate("/admin/academic-intelligence/sections"); }}>
                                Section Report
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => navigate("/admin/submissions")}>
                                Submissions
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* STUDENT ANALYTICS */}
          {activeTab === "students" && (
            <div className="space-y-3">
              <Input
                value={studentSearchInput}
                onChange={(e) => setStudentSearchInput(e.target.value)}
                placeholder="Search by exact registration number or full name..."
                className="max-w-md"
              />
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                {studentsLoading ? (
                  <div className="py-10 text-center text-xs text-muted-foreground">Loading students...</div>
                ) : (studentsData?.students || []).length === 0 ? (
                  <div className="py-10 text-center text-xs text-muted-foreground">No matching students found.</div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Reg. No</TableHead>
                        <TableHead>Name</TableHead>
                        <TableHead>Year/Sem</TableHead>
                        <TableHead>Sec / Grp</TableHead>
                        <TableHead>DOB</TableHead>
                        <TableHead className="text-right">Profile</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(studentsData?.students || []).map((s: any) => (
                        <TableRow key={s.id}>
                          <TableCell className="font-mono text-xs font-semibold">{s.registrationNumber}</TableCell>
                          <TableCell className="text-xs">{s.fullName}</TableCell>
                          <TableCell className="text-xs">{s.year}-{s.semester}</TableCell>
                          <TableCell className="text-xs">{s.section || "-"} / {s.group || "-"}</TableCell>
                          <TableCell className="text-xs">
                            <Badge variant={s.dobConfigured ? "success" : "secondary"}>
                              {s.dobConfigured ? "Configured" : "Pending"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button size="sm" variant="outline" onClick={() => setProfileRegNo(s.registrationNumber)}>
                              <Eye className="h-3.5 w-3.5 mr-1" /> View Profile
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </div>
          )}

          {/* SECTION COMPARISON */}
          {activeTab === "sections" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-border bg-card p-4">
                  <h2 className="text-[20px] font-bold font-['Quicksand'] text-[#2D493B] dark:text-[#F0F3EF] mb-3">
                    Section-wise Problems Solved
                  </h2>
                  {sectionCharts.length === 0 ? (
                    <p className="text-[15px] text-muted-foreground py-10 text-center">No section allocations available.</p>
                  ) : (
                    <ResponsiveContainer width="100%" height={260}>
                      <BarChart data={sectionCharts} margin={{ top: 24, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="label" tick={{ fontSize: 14, fill: "#2D493B" }} />
                        <YAxis allowDecimals={false} domain={[0, (dataMax: number) => Math.max(1, dataMax + 1)]} tick={{ fontSize: 13 }} />
                        <Tooltip
                          formatter={(val: any) => [val, "Problems Solved"]}
                          labelFormatter={(label) => `Subject: ${subjectCode || "All"} • Section ${label}`}
                        />
                        <Bar
                          dataKey="acceptedExperiments"
                          fill="#2D493B"
                          activeBar={{ fill: "#FF7F50" }}
                          radius={[6, 6, 0, 0]}
                          name="Problems Solved"
                        >
                          <LabelList dataKey="acceptedExperiments" position="top" style={{ fontSize: 13, fontWeight: 700, fill: "#2D493B" }} />
                          {sectionCharts.map((entry: any) => (
                            <Cell key={`sec-${entry.label}`} fill="#2D493B" />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
                <div className="rounded-xl border border-border bg-card p-4">
                  <h2 className="text-[20px] font-bold font-['Quicksand'] text-[#2D493B] dark:text-[#F0F3EF] mb-3">
                    Group-wise Problems Solved
                  </h2>
                  {groupCharts.length === 0 ? (
                    <p className="text-[15px] text-muted-foreground py-10 text-center">No group allocations available.</p>
                  ) : (
                    <ResponsiveContainer width="100%" height={260}>
                      <BarChart data={groupCharts} margin={{ top: 24, right: 16, left: 0, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="label" tickFormatter={(v) => `Group ${v}`} tick={{ fontSize: 14, fill: "#2D493B" }} />
                        <YAxis allowDecimals={false} domain={[0, (dataMax: number) => Math.max(1, dataMax + 1)]} tick={{ fontSize: 13 }} />
                        <Tooltip
                          formatter={(val: any) => [val, "Problems Solved"]}
                          labelFormatter={(label) => `Subject: ${subjectCode || "All"} • Group ${label}`}
                        />
                        <Bar
                          dataKey="acceptedExperiments"
                          fill="#2D493B"
                          activeBar={{ fill: "#FF7F50" }}
                          radius={[6, 6, 0, 0]}
                          name="Problems Solved"
                        >
                          <LabelList dataKey="acceptedExperiments" position="top" style={{ fontSize: 13, fontWeight: 700, fill: "#2D493B" }} />
                          {groupCharts.map((entry: any) => (
                            <Cell key={`grp-${entry.label}`} fill="#2D493B" />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Section</TableHead>
                      <TableHead className="text-right">Students</TableHead>
                      <TableHead className="text-right">Assigned Exp</TableHead>
                      <TableHead className="text-right">Attempted</TableHead>
                      <TableHead className="text-right">Accepted</TableHead>
                      <TableHead className="text-right">Approved</TableHead>
                      <TableHead className="text-right">Pending Rev</TableHead>
                      <TableHead className="text-right">Avg Marks</TableHead>
                      <TableHead className="text-right">Completion</TableHead>
                      <TableHead className="text-right">Attendance</TableHead>
                      <TableHead className="text-right">Internal</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sectionCharts.map((s: any) => (
                      <TableRow key={s.label}>
                        <TableCell className="font-semibold text-xs">Section {s.label}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{s.studentCount ?? s.allocations}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{s.assignedExperiments ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{s.attemptedExperiments ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{s.acceptedExperiments ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{s.approvedExperiments ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs text-[#FF7F50]">{s.pendingApprovals ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{s.averageMarks ?? "N/A"}</TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          {s.avgCompletionPct === null || s.avgCompletionPct === undefined ? "Not Available" : `${s.avgCompletionPct}%`}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">{s.attendancePct != null ? `${s.attendancePct}%` : "N/A"}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{s.avgInternalMarks ?? "N/A"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          {/* LABORATORY ANALYTICS: MATRIX + WEEKLY */}
          {activeTab === "laboratories" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <h2 className="text-sm font-bold text-[#2D493B]">Experiment Completion Matrix</h2>
                {matrixLoading ? (
                  <div className="py-8 text-center text-xs text-muted-foreground">Loading matrix...</div>
                ) : (matrixData?.rows || []).length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">
                    No student allocations available to build the matrix yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Student</TableHead>
                          <TableHead>Sec</TableHead>
                          {(matrixData?.experiments || []).map((e: any, i: number) => (
                            <TableHead key={e.experimentId} className="text-center text-[11px]">
                              Exp {i + 1} ({e.completionPct}%)
                            </TableHead>
                          ))}
                          <TableHead className="text-right">%</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(matrixData?.rows || []).map((r: any) => (
                          <TableRow key={r.allocationId}>
                            <TableCell className="text-xs">
                              <div className="font-mono font-semibold">{r.registrationNumber}</div>
                              <div className="text-[11px] text-muted-foreground">{r.studentName}</div>
                            </TableCell>
                            <TableCell className="text-xs">{r.section}</TableCell>
                            {r.cells.map((c: any) => (
                              <TableCell key={c.experimentId} className="text-center">
                                <button
                                  type="button"
                                  onClick={() => setSelectedCell({ student: r, cell: c })}
                                  className="rounded px-2 py-0.5 text-[10px] font-semibold border border-border hover:bg-[#F3EADB]"
                                >
                                  {c.status.replace(/_/g, " ")}
                                </button>
                              </TableCell>
                            ))}
                            <TableCell className="text-right font-mono text-xs">{r.completionPct}%</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>

              {selectedCell && (
                <div className="rounded-xl border border-[#2D493B]/30 bg-[#F3EADB]/40 p-4 text-xs flex justify-between items-start">
                  <div className="space-y-1">
                    <div className="font-bold text-[#2D493B]">
                      {selectedCell.student.registrationNumber} — {selectedCell.student.studentName}
                    </div>
                    <div>Status: <strong>{selectedCell.cell.status}</strong> • Marks: {selectedCell.cell.marksAwarded ?? "Not evaluated"} / {selectedCell.cell.maxMarks}</div>
                    <div>Remarks: {selectedCell.cell.facultyRemarks || "None"}</div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setSelectedCell(null)}>Close</Button>
                </div>
              )}

              <div className="rounded-xl border border-border bg-card p-4 space-y-2">
                <h2 className="text-sm font-bold text-[#2D493B]">Weekly Laboratory Sessions (IST)</h2>
                {(schedulesData?.schedules || schedulesData || []).length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4">No scheduled laboratory sessions found.</p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {(schedulesData?.schedules || schedulesData || []).slice(0, 10).map((s: any) => (
                      <div key={s.id} className="flex flex-wrap justify-between gap-2 rounded border p-2.5">
                        <span className="font-semibold">{s.title || s.subject?.code}</span>
                        <span className="text-muted-foreground">{s.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ACADEMIC SUPPORT ALERTS */}
          {activeTab === "alerts" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 text-xs">
                <AlertTriangle className="h-4 w-4 text-[#FF7F50]" />
                <span>Low Completion Threshold (%):</span>
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={completionThreshold}
                  onChange={(e) => setCompletionThreshold(Number(e.target.value) || 50)}
                  className="w-20 h-8"
                />
                <span className="text-muted-foreground ml-auto">
                  Open: <strong>{alertsData?.summary?.open ?? 0}</strong> •
                  Acknowledged: <strong>{alertsData?.summary?.acknowledged ?? 0}</strong> •
                  Resolved: <strong>{alertsData?.summary?.resolved ?? 0}</strong>
                </span>
              </div>

              {alertsLoading ? (
                <div className="py-10 text-center text-xs text-muted-foreground">Evaluating rule-based alerts...</div>
              ) : (alertsData?.alerts || []).length === 0 ? (
                <div className="rounded-xl border border-border bg-card p-8 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
                  <CheckCircle2 className="h-6 w-6 text-emerald-700" />
                  No active academic support alerts for the selected criteria.
                </div>
              ) : (
                <div className="space-y-2">
                  {(alertsData?.alerts || []).map((a: any) => (
                    <div key={a.id} className="rounded-xl border border-border bg-card p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <Badge variant={a.severity === "HIGH" ? "destructive" : "secondary"}>{a.type}</Badge>
                          <span className="font-mono font-semibold">{a.registrationNumber}</span>
                          <span>{a.studentName}</span>
                          <Badge variant="outline">{a.status}</Badge>
                        </div>
                        <p className="text-muted-foreground">{a.reason} • {a.subjectCode} Sec {a.section} ({a.facultyName})</p>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <Button size="sm" variant="outline" onClick={() => alertActionMutation.mutate({ alertId: a.id, action: "ACKNOWLEDGE" })}>
                          Acknowledge
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => alertActionMutation.mutate({ alertId: a.id, action: "FOLLOW_UP" })}>
                          Follow-up
                        </Button>
                        <Button size="sm" className="bg-[#2D493B] text-white" onClick={() => alertActionMutation.mutate({ alertId: a.id, action: "RESOLVE" })}>
                          Resolve
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {profileRegNo && (
        <Student360Modal
          registrationNumber={profileRegNo}
          onClose={() => setProfileRegNo(null)}
        />
      )}
    </div>
  );
}
