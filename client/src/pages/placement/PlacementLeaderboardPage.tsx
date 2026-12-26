import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Camera,
  Clock,
  Code2,
  Download,
  Eye,
  Flame,
  Minus,
  RefreshCw,
  Settings,
  TrendingUp,
  Trophy,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "@/services/api";
import { getSocket } from "@/services/socket";
import { useAuthStore } from "@/stores/authStore";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { StudentPlacementIntelligenceDrawer } from "./StudentPlacementIntelligenceDrawer";
import { PlacementConfigModal } from "./PlacementConfigModal";

type PlacementTab =
  | "combined"
  | "consistency"
  | "solving-time"
  | "frequency"
  | "skills"
  | "growth";

const TABS: Array<{ id: PlacementTab; label: string; icon: React.ElementType }> = [
  { id: "combined", label: "Relative & Absolute", icon: Trophy },
  { id: "consistency", label: "Consistency", icon: CalendarDays },
  { id: "solving-time", label: "Solving Time", icon: Clock },
  { id: "frequency", label: "Frequency", icon: Flame },
  { id: "skills", label: "Skill Intelligence", icon: Code2 },
  { id: "growth", label: "Performance Growth", icon: TrendingUp },
];

const WEEK_COLOR: Record<string, string> = {
  COMPLETED: "bg-[#2D493B]",
  PARTIAL: "bg-[#FF7F50]",
  MISSED: "bg-red-500/80",
  HOLIDAY: "bg-amber-300/70",
  CANCELLED: "bg-zinc-400/70",
  NO_EXPERIMENTS: "bg-zinc-200 dark:bg-zinc-700",
  UPCOMING: "bg-sky-200/70 dark:bg-sky-900/60",
  ONGOING: "bg-[#FF7F50]/40 border border-[#FF7F50]",
};

function fmtVal(v: number | null | undefined, suffix = "", fallback = "N/A") {
  if (v === null || v === undefined || !Number.isFinite(v)) return fallback;
  return `${v}${suffix}`;
}

export function PlacementLeaderboardPage() {
  const user = useAuthStore((s) => s.user);
  const role = String(user?.role || "STUDENT").toUpperCase();
  const isHod = role === "ADMIN" || role === "SUPER_ADMIN";
  const isStudent = role === "STUDENT";
  const isStaff = !isStudent;

  const queryClient = useQueryClient();
  const [tab, setTab] = useState<PlacementTab>("combined");
  const [labView, setLabView] = useState<"ALL" | "ML" | "CNS">("ALL");
  const [speedView, setSpeedView] = useState<"overall" | "fastest">("overall");

  // Filters
  const [academicYear, setAcademicYear] = useState("ALL");
  const [department, setDepartment] = useState("ALL");
  const [yearSem, setYearSem] = useState("ALL");
  const [subjectCode, setSubjectCode] = useState("ALL");
  const [facultyId, setFacultyId] = useState("ALL");
  const [section, setSection] = useState("ALL");
  const [group, setGroup] = useState("ALL");
  const [range, setRange] = useState<"today" | "week" | "month" | "semester" | "custom">("semester");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);

  const [selectedReg, setSelectedReg] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);

  const effectiveTab = tab === "combined" && labView !== "ALL" ? "lab" : tab;
  const effectiveSubject = tab === "combined" && labView !== "ALL" ? labView : subjectCode;

  const queryParams: Record<string, string> = {
    page: String(page),
    limit: "25",
    range,
  };
  if (academicYear !== "ALL") queryParams.academicYear = academicYear;
  if (department !== "ALL") queryParams.department = department;
  if (yearSem !== "ALL") {
    const [y, s] = yearSem.split("-");
    if (y) queryParams.year = y;
    if (s) queryParams.semester = s;
  }
  if (effectiveSubject !== "ALL") queryParams.subjectCode = effectiveSubject;
  if (facultyId !== "ALL") queryParams.facultyId = facultyId;
  if (section !== "ALL") queryParams.section = section;
  if (group !== "ALL") queryParams.group = group;
  if (range === "custom") {
    if (startDate) queryParams.startDate = startDate;
    if (endDate) queryParams.endDate = endDate;
  }
  if (search.trim()) queryParams.search = search.trim();
  if (sortBy) {
    queryParams.sortBy = sortBy;
    queryParams.sortDir = sortDir;
  }

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["placement-leaderboard", effectiveTab, queryParams],
    queryFn: async () => {
      const qs = new URLSearchParams(queryParams).toString();
      const res = await api.get(`/placement-leaderboard/tab/${effectiveTab}?${qs}`);
      return res.data?.data;
    },
  });

  // Live Socket.IO refresh
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: ["placement-leaderboard"] });
    };
    socket.on("placement:updated", onUpdated);
    return () => {
      socket.off("placement:updated", onUpdated);
    };
  }, [queryClient]);

  const snapshotMut = useMutation({
    mutationFn: async () =>
      (await api.post("/placement-leaderboard/snapshots", { periodType: "WEEKLY" })).data?.data,
    onSuccess: (res: any) => {
      toast.success(`Weekly snapshot captured for ${res?.saved ?? 0} students`);
      void refetch();
    },
    onError: (e: any) => toast.error(e?.response?.data?.error || "Snapshot failed"),
  });

  async function handleExport(format: "csv" | "xlsx" | "pdf") {
    try {
      setExporting(format);
      const qs = new URLSearchParams({ ...queryParams, type: tab, format }).toString();
      const res = await api.get(`/placement-leaderboard/export?${qs}`, { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement("a");
      a.href = url;
      a.download = `RGMCSE_Placement_${tab}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      toast.error(e?.response?.data?.error || "Export failed");
    } finally {
      setExporting(null);
    }
  }

  const summary = data?.summary;
  const filters = data?.filterOptions;
  const rows: any[] = data?.rows || [];
  const pagination = data?.pagination;
  const policy = data?.policy;

  const resetPage = () => setPage(1);

  const toggleSort = (field: string) => {
    if (sortBy === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir(field === "absoluteRank" || field === "relativeRank" ? "asc" : "desc");
    }
    setPage(1);
  };

  return (
    <div className="space-y-4 font-['Nunito',sans-serif] text-[#2D493B] dark:text-[#F3EADB]">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="font-['Quicksand',sans-serif] text-2xl font-bold tracking-tight flex items-center gap-2 dark:!text-[#F3EADB]">
            <Trophy className="h-6 w-6 text-[#FF7F50]" />
            Placement Leaderboard
          </h1>
          <p className="text-xs opacity-75 mt-0.5">
            {isStudent
              ? "Your official relative, absolute, consistency, solving efficiency, and frequency ranks"
              : "University-level coding performance, laboratory equity, skill intelligence & placement readiness"}
            {policy?.version ? ` • Policy v${policy.version}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void refetch()}
            className="h-9 text-xs border-[#2D493B]/30"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {isHod && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={snapshotMut.isPending}
                onClick={() => snapshotMut.mutate()}
                className="h-9 text-xs border-[#2D493B]/30"
              >
                <Camera className="h-3.5 w-3.5 mr-1.5" />
                Snapshot
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfigOpen(true)}
                className="h-9 text-xs border-[#2D493B]/30"
              >
                <Settings className="h-3.5 w-3.5 mr-1.5" />
                Ranking Config
              </Button>
            </>
          )}
          {isStaff && (
            <div className="flex items-center gap-1">
              {(["csv", "xlsx", "pdf"] as const).map((fmt) => (
                <Button
                  key={fmt}
                  size="sm"
                  disabled={Boolean(exporting)}
                  onClick={() => void handleExport(fmt)}
                  className="h-9 bg-[#2D493B] text-[#F3EADB] hover:bg-[#2D493B]/90 text-xs uppercase px-2.5"
                >
                  <Download className="h-3 w-3 mr-1" />
                  {exporting === fmt ? "..." : fmt}
                </Button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Real-Time Summary Cards (dynamic PostgreSQL cohort — zero hardcoded counts!) */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2.5">
          <SummaryCard label="Eligible Students" value={String(summary.totalEligibleStudents)} icon={<Users className="h-3.5 w-3.5" />} />
          <SummaryCard label="Ranked / Active" value={`${summary.rankedAbsoluteStudents ?? summary.activeCodingStudents}`} accent />
          <SummaryCard label="Problems Solved" value={String(summary.totalUniqueProblemsSolved)} />
          <SummaryCard label="Avg Lab Completion" value={fmtVal(summary.avgLabCompletion, "%")} />
          <SummaryCard label="Avg Efficiency" value={fmtVal(summary.avgSolvingEfficiency, "%")} />
          <SummaryCard label="Avg Consistency" value={fmtVal(summary.avgConsistency, "%")} />
          <SummaryCard label="Need Training" value={String(summary.studentsRequiringTraining)} tone="amber" />
          <SummaryCard label="Provisional Data" value={String(summary.insufficientDataStudents)} tone="muted" />
        </div>
      )}

      {/* Student Portal Personal Summary Card */}
      {isStudent && data?.currentStudent && (
        <div className="rounded-xl border border-[#2D493B]/20 bg-[#2D493B] text-[#F3EADB] p-4 grid grid-cols-2 sm:grid-cols-6 gap-3 text-center">
          <SelfRank label="Absolute Rank" value={data.currentStudent.absoluteRank ? `#${data.currentStudent.absoluteRank}` : "Unranked"} />
          <SelfRank label="ML Relative" value={data.currentStudent.ml?.relativeRank ? `${data.currentStudent.ml.relativeRank}/${data.currentStudent.ml.cohortSize}` : "—"} />
          <SelfRank label="CNS Relative" value={data.currentStudent.cns?.relativeRank ? `${data.currentStudent.cns.relativeRank}/${data.currentStudent.cns.cohortSize}` : "—"} />
          <SelfRank label="Consistency" value={data.currentStudent.consistencyRank ? `#${data.currentStudent.consistencyRank}` : "—"} />
          <SelfRank label="Solving Time" value={data.currentStudent.efficiencyRank ? `#${data.currentStudent.efficiencyRank}` : "—"} />
          <SelfRank label="Frequency" value={data.currentStudent.frequencyRank ? `#${data.currentStudent.frequencyRank}` : "—"} />
        </div>
      )}

      {/* 6 Internal Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#2D493B]/15 pb-2" role="tablist">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.id);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                active
                  ? "bg-[#2D493B] text-[#F3EADB] shadow-sm"
                  : "bg-[#F3EADB]/80 dark:bg-zinc-800 text-[#2D493B]/85 dark:text-[#F3EADB]/80 hover:bg-[#F3EADB]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Filters (Staff only; students see Top 5 + personal card) */}
      {isStaff && (
        <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-3 flex flex-wrap gap-2 items-center text-xs">
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
            placeholder="Search name or reg no..."
            className="h-8 w-48 text-xs"
          />
          <FilterSelect label="AY" value={academicYear} onChange={(v) => { setAcademicYear(v); resetPage(); }} options={(filters?.academicYears || []).map((x: string) => ({ value: x, label: x }))} />
          <FilterSelect label="Dept" value={department} onChange={(v) => { setDepartment(v); resetPage(); }} options={(filters?.departments || []).map((x: string) => ({ value: x, label: x }))} />
          <FilterSelect label="Year/Sem" value={yearSem} onChange={(v) => { setYearSem(v); resetPage(); }} options={(filters?.yearSemesters || []).map((x: string) => ({ value: x, label: x }))} />
          <FilterSelect label="Subject" value={subjectCode} onChange={(v) => { setSubjectCode(v); resetPage(); }} options={(filters?.subjects || []).map((x: any) => ({ value: x.code, label: x.code }))} />
          <FilterSelect label="Faculty" value={facultyId} onChange={(v) => { setFacultyId(v); resetPage(); }} options={(filters?.faculties || []).map((x: any) => ({ value: x.id, label: x.name }))} />
          <FilterSelect label="Section" value={section} onChange={(v) => { setSection(v); resetPage(); }} options={(filters?.sections || []).map((x: string) => ({ value: x, label: x }))} />
          <FilterSelect label="Group" value={group} onChange={(v) => { setGroup(v); resetPage(); }} options={["A", "B"].map((x) => ({ value: x, label: `Grp ${x}` }))} />
          <select
            value={range}
            onChange={(e) => {
              setRange(e.target.value as any);
              resetPage();
            }}
            className="h-8 rounded-md border border-input bg-background pl-2.5 pr-7 text-xs appearance-auto"
            aria-label="Date range"
          >
            <option value="today">Today</option>
            <option value="week">This Week</option>
            <option value="month">This Month</option>
            <option value="semester">Entire Semester</option>
            <option value="custom">Custom Range</option>
          </select>
          {range === "custom" && (
            <>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-8 w-36 text-xs" />
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-8 w-36 text-xs" />
            </>
          )}
        </div>
      )}

      {/* TAB CONTENT */}
      {isLoading ? (
        <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-12 text-center text-sm opacity-70">
          Loading placement leaderboard metrics...
        </div>
      ) : isError ? (
        <div className="rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/30 p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-red-700 dark:text-red-300">Failed to load placement leaderboard.</p>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      ) : (
        <>
          {/* TAB 1: COMBINED RELATIVE & ABSOLUTE (+ ML / CNS Lab sub-views) */}
          {tab === "combined" && (
            <div className="space-y-3">
              {isStaff && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1.5 text-xs">
                    {(["ALL", "ML", "CNS"] as const).map((lv) => (
                      <button
                        key={lv}
                        type="button"
                        onClick={() => {
                          setLabView(lv);
                          setPage(1);
                        }}
                        className={`rounded-md px-3 py-1 font-semibold border ${
                          labView === lv
                            ? "bg-[#FF7F50] text-white border-[#FF7F50]"
                            : "bg-white dark:bg-zinc-900 border-[#2D493B]/20"
                        }`}
                      >
                        {lv === "ALL" ? "Combined Relative & Absolute" : `${lv} Laboratory`}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] opacity-75">
                    <span>
                      Relative: C {policy?.relativeWeights?.completion}% · M {policy?.relativeWeights?.marks}% · T {policy?.relativeWeights?.efficiency}% · S {policy?.relativeWeights?.consistency}% · F {policy?.relativeWeights?.frequency}%
                    </span>
                  </div>
                </div>
              )}

              {labView !== "ALL" && isStaff ? (
                <div className="overflow-x-auto rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 shadow-sm">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-[#2D493B] text-[#F3EADB]">
                      <tr>
                        <Th>Lab Rank</Th>
                        <Th>Reg No.</Th>
                        <Th>Student</Th>
                        <Th>Section</Th>
                        <Th>Faculty</Th>
                        <Th right>Solved</Th>
                        <Th right>Approved</Th>
                        <Th right>Pending</Th>
                        <Th right>Marks</Th>
                        <Th right>Completion</Th>
                        <Th right>Efficiency</Th>
                        <Th right>Consistency</Th>
                        <Th right>Rel Score</Th>
                        <Th center>View</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r: any) => {
                        const l = r.lab;
                        return (
                          <tr key={r.registrationNumber} className="border-b border-[#2D493B]/10 hover:bg-[#F3EADB]/30 dark:hover:bg-zinc-800/60">
                            <Td className="font-mono font-bold">{l?.relativeRank ? `${l.relativeRank}/${l.cohortSize}` : "—"}</Td>
                            <Td className="font-mono">{r.registrationNumber}</Td>
                            <Td className="font-semibold">{r.fullName}</Td>
                            <Td>{l?.section || "—"}</Td>
                            <Td className="truncate max-w-[140px]">{l?.facultyName || "—"}</Td>
                            <Td right className="font-mono">{l?.acceptedExperiments ?? 0}/{l?.assignedExperiments ?? 0}</Td>
                            <Td right className="font-mono">{l?.approvedExperiments ?? 0}</Td>
                            <Td right className="font-mono">{l?.pendingReviews ?? 0}</Td>
                            <Td right className="font-mono">{l?.reviewedMarksObtained !== null && l?.reviewedMarksObtained !== undefined ? `${l.reviewedMarksObtained}/${l.maxEvaluatedMarks}` : "Pending"}</Td>
                            <Td right className="font-mono">{fmtVal(l?.completionScore, "%")}</Td>
                            <Td right className="font-mono">{fmtVal(l?.efficiencyScore, "%")}</Td>
                            <Td right className="font-mono">{fmtVal(l?.consistencyScore, "%")}</Td>
                            <Td right className="font-mono font-bold">{fmtVal(l?.relativeScore)}</Td>
                            <Td center>
                              <button type="button" onClick={() => setSelectedReg(r.registrationNumber)} className="text-[#2D493B] dark:text-[#FF7F50] hover:underline inline-flex items-center gap-1">
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                            </Td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 shadow-sm">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-[#2D493B] text-[#F3EADB]">
                      <tr>
                        <Th onClick={() => toggleSort("absoluteRank")} clickable>Abs Rank</Th>
                        <Th>Reg No.</Th>
                        <Th>Student Name</Th>
                        <Th>ML Sec</Th>
                        <Th right>ML Rank</Th>
                        <Th>CNS Sec</Th>
                        <Th right>CNS Rank</Th>
                        <Th onClick={() => toggleSort("problemsSolved")} clickable right>Solved</Th>
                        <Th onClick={() => toggleSort("relativeScore")} clickable right>Rel Score</Th>
                        <Th onClick={() => toggleSort("absoluteScore")} clickable right>Abs Score</Th>
                        <Th onClick={() => toggleSort("rankMovement")} clickable center>Move</Th>
                        <Th center>View</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.length === 0 ? (
                        <tr><td colSpan={12} className="py-10 text-center opacity-65">No students match the selected filters.</td></tr>
                      ) : rows.map((r: any) => (
                        <tr key={r.registrationNumber} className="border-b border-[#2D493B]/10 hover:bg-[#F3EADB]/30 dark:hover:bg-zinc-800/60">
                          <Td className="font-mono font-bold">
                            {r.absoluteRank ? `#${r.absoluteRank}` : <span className="text-[10px] opacity-55">UNRANKED</span>}
                            {r.absoluteRank && r.isProvisional && <span className="ml-1 text-[9px] text-amber-600" title="Provisional ranking">P</span>}
                          </Td>
                          <Td className="font-mono">{r.registrationNumber}</Td>
                          <Td className="font-semibold">
                            <button type="button" onClick={() => setSelectedReg(r.registrationNumber)} className="text-left hover:text-[#FF7F50] hover:underline">
                              {r.fullName}
                            </button>
                          </Td>
                          <Td>{r.ml?.section ?? r.mlSection ?? "—"}</Td>
                          <Td right className="font-mono">
                            {r.ml?.relativeRank ? `${r.ml.relativeRank}/${r.ml.cohortSize}` : r.mlRelativeRank ? `${r.mlRelativeRank}/${r.mlCohortSize}` : "—"}
                          </Td>
                          <Td>{r.cns?.section ?? r.cnsSection ?? "—"}</Td>
                          <Td right className="font-mono">
                            {r.cns?.relativeRank ? `${r.cns.relativeRank}/${r.cns.cohortSize}` : r.cnsRelativeRank ? `${r.cnsRelativeRank}/${r.cnsCohortSize}` : "—"}
                          </Td>
                          <Td right className="font-mono font-bold">{r.uniqueProblemsSolved ?? 0}</Td>
                          <Td right className="font-mono">{fmtVal(r.relativeScoreAvg)}</Td>
                          <Td right className="font-mono font-bold">{fmtVal(r.absoluteScore)}</Td>
                          <Td center><MovementBadge delta={r.rankMovement} /></Td>
                          <Td center>
                            <button type="button" onClick={() => setSelectedReg(r.registrationNumber)} className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold bg-[#F3EADB] dark:bg-zinc-800 text-[#2D493B] dark:text-[#F3EADB] hover:bg-[#FF7F50] hover:text-white transition-colors">
                              <Eye className="h-3 w-3" /> View
                            </button>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CONSISTENCY */}
          {tab === "consistency" && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3 text-[11px] opacity-80">
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#2D493B]" /> Completed</span>
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#FF7F50]" /> Partial</span>
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-red-500/80" /> Missed</span>
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-amber-300/70" /> Holiday</span>
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-zinc-400/70" /> Cancelled</span>
                <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-zinc-200 dark:bg-zinc-700" /> No Experiments</span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-[#2D493B] text-[#F3EADB]">
                    <tr>
                      <Th>Rank</Th>
                      <Th>Student</Th>
                      <Th right>Cur Streak</Th>
                      <Th right>Best Streak</Th>
                      <Th right>Score</Th>
                      <Th>ML Weekly Heatmap</Th>
                      <Th>CNS Weekly Heatmap</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r: any) => (
                      <tr key={r.registrationNumber} className="border-b border-[#2D493B]/10">
                        <Td className="font-mono font-bold">{r.consistencyRank ? `#${r.consistencyRank}` : "—"}</Td>
                        <Td><div className="font-semibold">{r.fullName}</div><div className="font-mono text-[10px] opacity-60">{r.registrationNumber}</div></Td>
                        <Td right className="font-mono">{r.consistencyCurrentStreak ?? 0}w</Td>
                        <Td right className="font-mono">{r.consistencyLongestStreak ?? 0}w</Td>
                        <Td right className="font-mono font-bold">{fmtVal(r.consistencyScore, "%")}</Td>
                        <Td><WeeklyBar weeks={r.ml?.weeklyStreaks?.heatmap || []} /></Td>
                        <Td><WeeklyBar weeks={r.cns?.weeklyStreaks?.heatmap || []} /></Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 3: SOLVING TIME */}
          {tab === "solving-time" && (
            <div className="space-y-3">
              <div className="flex gap-1.5 text-xs">
                <button type="button" onClick={() => setSpeedView("overall")} className={`rounded-md px-3 py-1.5 font-semibold border ${speedView === "overall" ? "bg-[#2D493B] text-[#F3EADB]" : "bg-white dark:bg-zinc-900 border-[#2D493B]/20"}`}>
                  Overall Normalized Efficiency
                </button>
                <button type="button" onClick={() => setSpeedView("fastest")} className={`rounded-md px-3 py-1.5 font-semibold border ${speedView === "fastest" ? "bg-[#2D493B] text-[#F3EADB]" : "bg-white dark:bg-zinc-900 border-[#2D493B]/20"}`}>
                  Problem-Wise Fastest Correct Solutions
                </button>
              </div>
              {speedView === "fastest" ? (
                <div className="overflow-x-auto rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-[#2D493B] text-[#F3EADB]">
                      <tr>
                        <Th>Rank</Th><Th>Student</Th><Th>Problem</Th><Th>Difficulty</Th><Th right>Benchmark</Th><Th right>Active Time</Th><Th right>Attempts</Th><Th right>Efficiency</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data?.fastestSolutions || []).length === 0 ? (
                        <tr><td colSpan={8} className="py-10 text-center opacity-65">No validated active solving time sessions recorded yet. Compiler execution time is excluded from solving time.</td></tr>
                      ) : (data?.fastestSolutions || []).map((f: any) => (
                        <tr key={`${f.registrationNumber}-${f.problemId}`} className="border-b border-[#2D493B]/10">
                          <Td className="font-mono font-bold">#{f.rank}</Td>
                          <Td><div className="font-semibold">{f.studentName}</div><div className="font-mono text-[10px] opacity-60">{f.registrationNumber}</div></Td>
                          <Td>{f.problemTitle}</Td>
                          <Td><Badge variant="outline" className="text-[10px]">{f.difficulty}</Badge></Td>
                          <Td right className="font-mono">{f.benchmarkMinutes}m</Td>
                          <Td right className="font-mono">{f.activeMinutes}m</Td>
                          <Td right className="font-mono">{f.attempts}</Td>
                          <Td right className="font-mono font-bold">{f.efficiency}%</Td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-[#2D493B] text-[#F3EADB]">
                      <tr>
                        <Th>Speed Rank</Th><Th>Student</Th><Th right>Solved</Th><Th right>Avg Active Time</Th><Th right>Efficiency Score</Th><Th right>First Attempt Acc.</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r: any) => (
                        <tr key={r.registrationNumber} className="border-b border-[#2D493B]/10">
                          <Td className="font-mono font-bold">{r.efficiencyRank ? `#${r.efficiencyRank}` : "—"}</Td>
                          <Td><div className="font-semibold">{r.fullName}</div><div className="font-mono text-[10px] opacity-60">{r.registrationNumber}</div></Td>
                          <Td right className="font-mono">{r.uniqueProblemsSolved ?? 0}</Td>
                          <Td right className="font-mono">{fmtVal(r.avgActiveSolvingMinutes, " min", "Not Available")}</Td>
                          <Td right className="font-mono font-bold">{fmtVal(r.efficiencyScore, "%", "Not Available")}</Td>
                          <Td right className="font-mono">{fmtVal(r.firstAttemptAccuracy, "%")}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: FREQUENCY */}
          {tab === "frequency" && (
            <div className="overflow-x-auto rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[#2D493B] text-[#F3EADB]">
                  <tr>
                    <Th>Rank</Th><Th>Student</Th><Th right>Active Days</Th><Th right>Weekly / Monthly</Th><Th right>Cur / Best Streak</Th><Th right>Score</Th><Th>Activity Heatmap (IST, 16 Weeks)</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r: any) => (
                    <tr key={r.registrationNumber} className="border-b border-[#2D493B]/10">
                      <Td className="font-mono font-bold">{r.frequencyRank ? `#${r.frequencyRank}` : "—"}</Td>
                      <Td><div className="font-semibold">{r.fullName}</div><div className="font-mono text-[10px] opacity-60">{r.registrationNumber}</div></Td>
                      <Td right className="font-mono font-bold">{r.activeCodingDays ?? 0}</Td>
                      <Td right className="font-mono">{r.weeklyActiveDays ?? 0}d / {r.monthlyActiveDays ?? 0}d</Td>
                      <Td right className="font-mono">{r.dailyStreakCurrent ?? 0}d / {r.dailyStreakLongest ?? 0}d</Td>
                      <Td right className="font-mono font-bold">{fmtVal(r.frequencyScore, "%")}</Td>
                      <Td><ContributionGrid cells={r.activityHeatmap || []} /></Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 5: SKILL INTELLIGENCE */}
          {tab === "skills" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-4">
                  <h3 className="font-['Quicksand',sans-serif] text-sm font-bold mb-2">Language Mastery (Cohort)</h3>
                  {(data?.languageAggregate || []).length === 0 ? (
                    <p className="text-xs opacity-65 py-10 text-center">No language submissions recorded yet.</p>
                  ) : (
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={data.languageAggregate}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                        <XAxis dataKey="language" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="uniqueSolved" fill="#2D493B" radius={[4, 4, 0, 0]} name="Problems Solved" />
                        <Bar dataKey="submissions" fill="#FF7F50" radius={[4, 4, 0, 0]} name="Submissions" />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>

                <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-4">
                  <h3 className="font-['Quicksand',sans-serif] text-sm font-bold mb-2">Topic Mastery (Actual Tags)</h3>
                  {(data?.topicAggregate || []).length === 0 ? (
                    <p className="text-xs opacity-65 py-10 text-center">No tagged problem evaluations available yet.</p>
                  ) : (
                    <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                      {data.topicAggregate.map((t: any) => (
                        <div key={t.topic} className="flex items-center justify-between gap-2 border-b border-[#2D493B]/10 pb-1.5">
                          <span className="font-semibold">{t.topic}</span>
                          <span className="font-mono text-[11px]">
                            {t.uniqueSolved}/{t.attempted} solved ({fmtVal(t.accuracy, "%")})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {data?.difficultySummary && (
                <div className="grid grid-cols-3 gap-3">
                  <SummaryCard label="Easy Solved" value={String(data.difficultySummary.easy)} />
                  <SummaryCard label="Medium Solved" value={String(data.difficultySummary.medium)} accent />
                  <SummaryCard label="Hard Solved" value={String(data.difficultySummary.hard)} />
                </div>
              )}

              {(data?.trainingQueue || []).length > 0 && (
                <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-4 space-y-2">
                  <h3 className="font-['Quicksand',sans-serif] text-sm font-bold">Automatic Training Recommendations</h3>
                  <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                    {data.trainingQueue.map((tq: any) => (
                      <div key={tq.registrationNumber} className="rounded-lg border border-[#2D493B]/10 bg-[#FAF7F2] dark:bg-zinc-800 p-2.5 flex items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold">{tq.fullName} <span className="font-mono opacity-60">({tq.registrationNumber})</span></div>
                          <ul className="list-disc pl-4 mt-1 opacity-80">
                            {tq.recommendations.map((rec: string, i: number) => <li key={i}>{rec}</li>)}
                          </ul>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => setSelectedReg(tq.registrationNumber)} className="h-7 text-[11px] shrink-0">
                          Open
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: PERFORMANCE GROWTH */}
          {tab === "growth" && (
            <div className="overflow-x-auto rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[#2D493B] text-[#F3EADB]">
                  <tr>
                    <Th>Abs Rank</Th><Th>Student</Th><Th right>Previous Score</Th><Th right>Current Score</Th><Th right>Growth Delta</Th><Th center>Rank Movement</Th><Th right>Readiness</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r: any) => (
                    <tr key={r.registrationNumber} className="border-b border-[#2D493B]/10">
                      <Td className="font-mono font-bold">{r.absoluteRank ? `#${r.absoluteRank}` : "—"}</Td>
                      <Td>
                        <button type="button" onClick={() => setSelectedReg(r.registrationNumber)} className="text-left hover:text-[#FF7F50] hover:underline">
                          <div className="font-semibold">{r.fullName}</div>
                          <div className="font-mono text-[10px] opacity-60">{r.registrationNumber}</div>
                        </button>
                      </Td>
                      <Td right className="font-mono">{fmtVal(r.previousAbsoluteScore, "", "No Snapshot")}</Td>
                      <Td right className="font-mono font-bold">{fmtVal(r.absoluteScore)}</Td>
                      <Td right className="font-mono font-bold">
                        {r.growthDelta !== null && r.growthDelta !== undefined ? (
                          <span className={r.growthDelta > 0 ? "text-emerald-700" : r.growthDelta < 0 ? "text-red-600" : ""}>
                            {r.growthDelta > 0 ? `+${r.growthDelta}` : r.growthDelta}
                          </span>
                        ) : "—"}
                      </Td>
                      <Td center><MovementBadge delta={r.rankMovement} /></Td>
                      <Td right className="text-[11px]">{r.readinessCategory}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {isStaff && pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs pt-1">
              <span className="opacity-70">
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} unique students)
              </span>
              <div className="flex gap-1.5">
                <Button size="sm" variant="outline" disabled={pagination.page <= 1} onClick={() => setPage((p) => p - 1)} className="h-8 text-xs">
                  Previous
                </Button>
                <Button size="sm" variant="outline" disabled={pagination.page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)} className="h-8 text-xs">
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <StudentPlacementIntelligenceDrawer
        registrationNumber={selectedReg}
        isHod={isHod}
        onClose={() => setSelectedReg(null)}
      />

      {isHod && (
        <PlacementConfigModal
          open={configOpen}
          onClose={() => setConfigOpen(false)}
          onSaved={() => void queryClient.invalidateQueries({ queryKey: ["placement-leaderboard"] })}
        />
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon,
  accent,
  tone,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
  accent?: boolean;
  tone?: "amber" | "muted";
}) {
  return (
    <div className={`rounded-xl border p-3 shadow-sm ${
      accent
        ? "border-[#FF7F50]/40 bg-[#FF7F50]/10"
        : tone === "amber"
        ? "border-amber-300 bg-amber-50 dark:bg-amber-950/30"
        : "border-[#2D493B]/15 bg-white dark:bg-zinc-900"
    }`}>
      <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider opacity-70 font-semibold truncate">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className="font-['Quicksand',sans-serif] text-lg font-bold mt-0.5 truncate">{value}</div>
    </div>
  );
}

function SelfRank({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-[#F3EADB]/70">{label}</div>
      <div className="font-['Quicksand',sans-serif] text-lg font-bold text-[#F3EADB]">{value}</div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="h-8 rounded-md border border-input bg-background pl-2.5 pr-7 text-xs"
    >
      <option value="ALL">All {label}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

function MovementBadge({ delta }: { delta: number | null | undefined }) {
  if (delta === null || delta === undefined) {
    return <span className="inline-flex items-center text-[11px] opacity-50"><Minus className="h-3 w-3" /></span>;
  }
  if (delta > 0) {
    return <span className="inline-flex items-center text-emerald-700 font-mono font-bold text-[11px]"><ArrowUpRight className="h-3.5 w-3.5" />+{delta}</span>;
  }
  if (delta < 0) {
    return <span className="inline-flex items-center text-red-600 font-mono font-bold text-[11px]"><ArrowDownRight className="h-3.5 w-3.5" />{delta}</span>;
  }
  return <span className="inline-flex items-center text-[11px] opacity-60"><Minus className="h-3 w-3" />0</span>;
}

function WeeklyBar({ weeks }: { weeks: Array<{ weekKey: string; status: string }> }) {
  if (!weeks.length) return <span className="opacity-50 text-[10px]">Not Assigned</span>;
  return (
    <div className="flex items-center gap-1">
      {weeks.map((w) => (
        <span
          key={w.weekKey}
          title={`${w.weekKey}: ${w.status}`}
          className={`h-3.5 w-3.5 rounded-sm ${WEEK_COLOR[w.status] || "bg-zinc-200"}`}
        />
      ))}
    </div>
  );
}

function ContributionGrid({ cells }: { cells: Array<{ date: string; count: number; level: number }> }) {
  const palette = ["bg-zinc-200 dark:bg-zinc-800", "bg-emerald-200", "bg-emerald-400", "bg-[#2D493B]", "bg-[#FF7F50]"];
  const cols: Array<typeof cells> = [];
  for (let i = 0; i < cells.length; i += 7) cols.push(cells.slice(i, i + 7));
  return (
    <div className="flex gap-[2px] py-0.5">
      {cols.map((col, ci) => (
        <div key={ci} className="flex flex-col gap-[2px]">
          {col.map((c) => (
            <span
              key={c.date}
              title={`${c.date} (IST): ${c.count} meaningful events`}
              className={`h-2.5 w-2.5 rounded-[2px] ${palette[Math.min(4, c.level)]}`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function Th({
  children,
  right,
  center,
  clickable,
  onClick,
}: {
  children: React.ReactNode;
  right?: boolean;
  center?: boolean;
  clickable?: boolean;
  onClick?: () => void;
}) {
  return (
    <th
      onClick={onClick}
      className={`px-2 py-2.5 text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${
        right ? "text-right" : center ? "text-center" : "text-left"
      } ${clickable ? "cursor-pointer hover:text-[#FF7F50]" : ""}`}
    >
      {children}
    </th>
  );
}

function Td({
  children,
  right,
  center,
  className = "",
}: {
  children: React.ReactNode;
  right?: boolean;
  center?: boolean;
  className?: string;
}) {
  return (
    <td
      className={`px-2 py-2 whitespace-nowrap text-[11px] ${
        right ? "text-right" : center ? "text-center" : "text-left"
      } ${className}`}
    >
      {children}
    </td>
  );
}
