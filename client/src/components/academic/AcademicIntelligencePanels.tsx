import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CheckCircle2,
  Code2,
  Eye,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  X,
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { toast } from "@/components/ui/sonner";

export function Student360Modal({
  registrationNumber,
  onClose,
}: {
  registrationNumber: string | null;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"Overview" | "Academics" | "Coding" | "Competitions" | "Activity" | "Attendance">("Overview");
  const { data, isLoading, isError } = useQuery({
    queryKey: ["student-360", registrationNumber],
    queryFn: async () => {
      const res = await api.get(`/portal/students/${registrationNumber}/360`);
      return res.data?.data;
    },
    enabled: Boolean(registrationNumber),
  });

  if (!registrationNumber) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-xl space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-border pb-3">
          <div>
            <h2 className="text-lg font-bold">
              Student 360° Academic Profile — {registrationNumber}
            </h2>
            {data?.academic && (
              <div className="text-xs text-muted-foreground mt-0.5 space-y-0.5">
                <p>
                  {data.academic.fullName} • {data.academic.department} • Year{" "}
                  {data.academic.year} Sem {data.academic.semester} • Sec{" "}
                  {data.academic.section} • Group {data.academic.group}
                </p>
                <p>
                  {data.academic.institutionalEmail || `${registrationNumber.toLowerCase()}@rgmcet.edu.in`}
                  {data.academic.mobileNumber ? ` • Mobile: ${data.academic.mobileNumber}` : ""}
                  {` • Status: ${data.academic.accountStatus || "ACTIVE"}`}
                </p>
              </div>
            )}
          </div>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {isLoading ? (
          <div className="py-10 text-center text-sm text-muted-foreground">
            Loading 360° academic profile...
          </div>
        ) : isError || !data ? (
          <div className="py-8 text-center text-sm text-destructive">
            Unable to load student 360° profile.
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-1.5 border-b border-border pb-2">
              {(["Overview", "Academics", "Coding", "Competitions", "Activity", "Attendance"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    tab === t ? "bg-[#064E3B] text-white" : "bg-muted/60 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {tab === "Overview" && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-border p-3">
                  <div className="text-[11px] text-muted-foreground">Unique Solved</div>
                  <div className="text-xl font-bold">{data.coding.uniqueSolvedProblems}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {data.coding.acceptedSubmissions}/{data.coding.totalSubmissions} accepted ({data.coding.acceptanceRate ?? 0}%)
                  </div>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <div className="text-[11px] text-muted-foreground">LeetCode Solved</div>
                  <div className="text-xl font-bold">{data.leetcode.totalSolved}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {data.leetcode.linked ? `@${data.leetcode.username}` : "Unlinked"}
                  </div>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <div className="text-[11px] text-muted-foreground">Attendance</div>
                  <div className="text-xl font-bold">
                    {data.attendance.attendancePct === null
                      ? "Not Recorded"
                      : `${data.attendance.attendancePct}%`}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {data.attendance.presentSessions}/{data.attendance.recordedSessions} sessions
                  </div>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <div className="text-[11px] text-muted-foreground">Competitions</div>
                  <div className="text-xl font-bold">
                    {data.competitions.battlesParticipated} Battles
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {data.competitions.wins}W / {data.competitions.losses}L / {data.competitions.draws ?? 0}D •{" "}
                    {data.competitions.contestsParticipated} Contests
                  </div>
                </div>
              </div>
            )}

            {(tab === "Overview" || tab === "Academics") && (
              <div className="rounded-lg border border-border p-4 space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Assigned Laboratories &amp; Records
                </h3>
                {data.academic.assignedSubjects.map((s: any) => {
                  const rec = data.laboratories.find(
                    (l: any) => l.subjectCode === s.subjectCode
                  );
                  return (
                    <div
                      key={s.subjectCode}
                      className="flex items-center justify-between text-xs border-b border-border/50 pb-1.5"
                    >
                      <div>
                        <div className="font-semibold">
                          {s.subjectCode} — {s.subjectName}
                        </div>
                        <div className="text-muted-foreground">
                          Faculty: {s.facultyName} • Sec {s.section} • Group {s.group}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-semibold">
                          {rec
                            ? `${rec.completedExperiments}/${rec.assignedExperiments} (${rec.completionPct}%)`
                            : "0/0"}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {rec?.pdfStatus || "NOT_ELIGIBLE"}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {(tab === "Overview" || tab === "Coding" || tab === "Competitions") && (
              <div className="rounded-lg border border-border p-4 space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  LeetCode, Preferred Language &amp; Coding Activity
                </h3>
                <div className="text-xs space-y-1">
                  <div>
                    Preferred Language:{" "}
                    <span className="font-semibold">{data.coding.preferredLanguage || "—"}</span> • Acceptance Rate:{" "}
                    <span className="font-semibold">{data.coding.acceptanceRate ?? 0}%</span>
                  </div>
                  <div>
                    LeetCode:{" "}
                    <span className="font-semibold">{data.leetcode.lastSyncStatus}</span> • Easy:{" "}
                    <span className="font-semibold">{data.leetcode.easySolved}</span> • Medium:{" "}
                    <span className="font-semibold">{data.leetcode.mediumSolved}</span> • Hard:{" "}
                    <span className="font-semibold">{data.leetcode.hardSolved}</span>
                  </div>
                  <div>
                    Languages:{" "}
                    <span className="font-semibold">
                      {data.coding.languagesUsed.join(", ") || "None"}
                    </span>
                  </div>
                  <div>
                    Streak:{" "}
                    <span className="font-semibold">
                      {data.coding.currentStreak}d current / {data.coding.longestStreak}d best
                    </span>
                  </div>
                  <div>
                    Community Contributions:{" "}
                    <span className="font-semibold">{data.competitions.communityContributions ?? 0}</span>
                  </div>
                </div>
              </div>
            )}

            {tab === "Attendance" && (
              <div className="rounded-lg border border-border p-4 space-y-2 text-xs">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Weekly Attendance Summary
                </h3>
                <div>
                  Present Sessions: <strong>{data.attendance.presentSessions}</strong> /{" "}
                  <strong>{data.attendance.recordedSessions}</strong> (
                  {data.attendance.attendancePct === null ? "Not Recorded" : `${data.attendance.attendancePct}%`})
                </div>
              </div>
            )}

            {(tab === "Overview" || tab === "Activity") && (
              <div className="rounded-lg border border-border p-4 space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Recent Academic Timeline
                </h3>
                {data.timeline.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No academic activity recorded yet.</p>
                ) : (
                  <div className="max-h-48 overflow-y-auto divide-y divide-border text-xs">
                    {data.timeline.map((item: any) => (
                      <div key={item.id} className="py-1.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-medium">{item.title}</span>{" "}
                          <span className="text-muted-foreground">({item.language})</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge
                            label={item.status}
                            variant={item.status === "ACCEPTED" ? "success" : "warning"}
                          />
                          <span className="text-[11px] text-muted-foreground">
                            {new Date(item.timestamp).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function FacultyAnalyticsPanel() {
  const queryClient = useQueryClient();
  const [subjectCode, setSubjectCode] = useState("");
  const [section, setSection] = useState("");
  const [group, setGroup] = useState("");
  const [studentFilter, setStudentFilter] = useState<"ALL" | "COMPLETED_ALL" | "PENDING" | "NOT_ATTEMPTED" | "ELIGIBLE" | "LEETCODE" | "ATTENTION">("ALL");
  const [selectedExpId, setSelectedExpId] = useState<string | null>(null);
  const [expStatusFilter, setExpStatusFilter] = useState("");
  const [viewingCode, setViewingCode] = useState<{ student: string; code: string; language: string } | null>(null);
  const [student360Reg, setStudent360Reg] = useState<string | null>(null);

  // Reminder modal state
  const [reminderOpen, setReminderOpen] = useState(false);
  const [remTarget, setRemTarget] = useState<"PENDING_EXPERIMENTS" | "INCOMPLETE_RECORDS" | "GROUP" | "PENDING_FEEDBACK">("PENDING_EXPERIMENTS");
  const [remTitle, setRemTitle] = useState("Laboratory Experiment Reminder");
  const [remMessage, setRemMessage] = useState("Please complete your pending laboratory experiments before the upcoming review.");
  const [remPreview, setRemPreview] = useState<{ recipientCount: number; recipients: any[] } | null>(null);

  // Support note state
  const [noteTargetReg, setNoteTargetReg] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["faculty-analytics-overview", subjectCode, section, group],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (subjectCode) params.set("subjectCode", subjectCode);
      if (section) params.set("section", section);
      if (group) params.set("group", group);
      const res = await api.get(`/portal/faculty/analytics?${params.toString()}`);
      return res.data?.data;
    },
  });

  const { data: expDrilldown } = useQuery({
    queryKey: ["faculty-exp-students", selectedExpId, subjectCode, section, group, expStatusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (subjectCode) params.set("subjectCode", subjectCode);
      if (section) params.set("section", section);
      if (group) params.set("group", group);
      if (expStatusFilter) params.set("status", expStatusFilter);
      const res = await api.get(`/portal/faculty/experiments/${selectedExpId}/students?${params.toString()}`);
      return res.data?.data;
    },
    enabled: Boolean(selectedExpId),
  });

  const noteMutation = useMutation({
    mutationFn: async (payload: { registrationNumber: string; actionTaken: string; note: string }) => {
      await api.post("/portal/faculty/support-note", payload);
    },
    onSuccess: () => {
      toast.success("Academic support note saved");
      setNoteTargetReg(null);
      setNoteText("");
      queryClient.invalidateQueries({ queryKey: ["faculty-analytics-overview"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to save note"),
  });

  if (isLoading || !data) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
        Loading live faculty academic analytics...
      </div>
    );
  }

  const s = data.summary;
  const displayedStudents = (data.students || []).filter((st: any) => {
    if (studentFilter === "COMPLETED_ALL") return st.assignedExperiments > 0 && st.pendingExperiments === 0;
    if (studentFilter === "PENDING") return st.pendingExperiments > 0;
    if (studentFilter === "NOT_ATTEMPTED") return st.assignedExperiments > 0 && st.totalSubmissions === 0;
    if (studentFilter === "ELIGIBLE") return st.eligibleForPdf;
    if (studentFilter === "LEETCODE") return st.leetcodeLinked;
    if (studentFilter === "ATTENTION") {
      return (data.attentionStudents || []).some((a: any) => a.registrationNumber === st.registrationNumber);
    }
    return true;
  });

  async function handlePreviewReminder() {
    try {
      const res = await api.post("/portal/faculty/reminders", {
        targetType: remTarget,
        subjectCode: subjectCode || undefined,
        group: group || undefined,
        title: remTitle,
        message: remMessage,
        dryRun: true,
      });
      setRemPreview(res.data?.data);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to preview recipients");
    }
  }

  async function handleSendReminder() {
    try {
      const res = await api.post("/portal/faculty/reminders", {
        targetType: remTarget,
        subjectCode: subjectCode || undefined,
        group: group || undefined,
        title: remTitle,
        message: remMessage,
        dryRun: false,
      });
      const d = res.data?.data;
      toast.success(`Sent ${d.sentCount} reminders (${d.skippedDuplicates} duplicates skipped)`);
      setReminderOpen(false);
      setRemPreview(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to send reminders");
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              Academic Intelligence & Experiment Analytics
            </h2>
            <p className="text-xs text-muted-foreground">
              Click any metric card to filter assigned students, or click any experiment to inspect per-student submissions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter subject"
              className="h-9 rounded-md border border-border bg-background px-2.5 text-xs"
              value={subjectCode}
              onChange={(e) => setSubjectCode(e.target.value)}
            >
              <option value="">All Assigned Subjects</option>
              {(data.filters.subjects || []).map((c: string) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select
              aria-label="Filter section"
              className="h-9 rounded-md border border-border bg-background px-2.5 text-xs"
              value={section}
              onChange={(e) => setSection(e.target.value)}
            >
              <option value="">All Sections</option>
              {(data.filters.sections || []).map((sec: string) => (
                <option key={sec} value={sec}>Sec {sec}</option>
              ))}
            </select>
            <select
              aria-label="Filter group"
              className="h-9 rounded-md border border-border bg-background px-2.5 text-xs"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            >
              <option value="">All Groups</option>
              {(data.filters.groups || []).map((g: string) => (
                <option key={g} value={g}>Group {g}</option>
              ))}
            </select>
            <Button type="button" size="sm" variant="orange" onClick={() => setReminderOpen(true)}>
              <Bell className="h-3.5 w-3.5 mr-1.5" />
              Send Reminder
            </Button>
          </div>
        </div>

        {/* Clickable KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
          {[
            { label: "Assigned Students", value: s.totalAssignedStudents, filter: "ALL" as const },
            { label: "Published Experiments", value: s.totalPublishedExperiments, filter: "ALL" as const },
            { label: "Completed All", value: s.studentsCompletedAll, filter: "COMPLETED_ALL" as const },
            { label: "Pending Students", value: s.studentsWithPending, filter: "PENDING" as const },
            { label: "Not Attempted", value: s.studentsNotAttempted, filter: "NOT_ATTEMPTED" as const },
            { label: "Accepted / Total Subs", value: `${s.acceptedSubmissions}/${s.totalSubmissions}`, filter: "ALL" as const },
            { label: "Avg Completion", value: `${s.averageCompletionPct}%`, filter: "ALL" as const },
            { label: "Avg Lab Marks", value: s.averageLabMarks === null ? "Not Graded" : s.averageLabMarks, filter: "ALL" as const },
            { label: "Attendance", value: s.attendancePct === null ? "Not Recorded" : `${s.attendancePct}%`, filter: "ALL" as const },
            { label: "Record Eligible (Approved)", value: s.eligibleForRecordDownload, filter: "ELIGIBLE" as const },
            { label: "LeetCode Linked", value: s.linkedLeetCodeCount, filter: "LEETCODE" as const },
            { label: "Need Attention", value: (data.attentionStudents || []).length, filter: "ATTENTION" as const },
          ].map((card) => (
            <button
              key={card.label}
              type="button"
              onClick={() => setStudentFilter(card.filter)}
              className={`rounded-lg border p-3 text-left transition ${
                studentFilter === card.filter && card.filter !== "ALL"
                  ? "border-primary bg-primary/5"
                  : "border-border bg-background hover:bg-muted/40"
              }`}
            >
              <div className="text-[11px] text-muted-foreground">{card.label}</div>
              <div className="text-lg font-bold mt-0.5">{card.value}</div>
            </button>
          ))}
        </div>

        {/* Experiment-Wise Performance Table */}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Experiment-Wise Performance</h3>
          {data.experiments.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
              No published faculty experiments found for the selected filter.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="p-2.5">#</th>
                    <th className="p-2.5">Experiment</th>
                    <th className="p-2.5">Subject</th>
                    <th className="p-2.5">Completed</th>
                    <th className="p-2.5">Pending</th>
                    <th className="p-2.5">1st-Try Acc</th>
                    <th className="p-2.5">Avg Attempts</th>
                    <th className="p-2.5">Avg Marks</th>
                    <th className="p-2.5">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.experiments.map((exp: any) => (
                    <tr key={exp.experimentId} className="hover:bg-muted/30">
                      <td className="p-2.5 font-semibold">#{exp.experimentNumber}</td>
                      <td className="p-2.5 font-medium">{exp.title}</td>
                      <td className="p-2.5">{exp.subjectCode}</td>
                      <td className="p-2.5">
                        {exp.uniqueCompleted}/{exp.assignedStudents} ({exp.completionPct}%)
                      </td>
                      <td className="p-2.5">{exp.pendingStudents}</td>
                      <td className="p-2.5">{exp.firstAttemptAcceptanceRate}%</td>
                      <td className="p-2.5">{exp.avgAttemptsBeforeAcceptance ?? "-"}</td>
                      <td className="p-2.5">
                        {exp.avgAwardedMarks !== null ? `${exp.avgAwardedMarks}/${exp.maxMarks}` : "-"}
                      </td>
                      <td className="p-2.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedExpId(exp.experimentId)}
                        >
                          <Eye className="h-3 w-3 mr-1" />
                          Inspect Students
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Filtered Assigned Students Table */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              Assigned Students ({displayedStudents.length}) — Filter: {studentFilter}
            </h3>
            {studentFilter !== "ALL" && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setStudentFilter("ALL")}>
                Reset Filter
              </Button>
            )}
          </div>
          <div className="overflow-x-auto rounded-lg border border-border max-h-96 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 text-left sticky top-0">
                <tr>
                  <th className="p-2.5">Reg. No</th>
                  <th className="p-2.5">Student Name</th>
                  <th className="p-2.5">Sec / Grp</th>
                  <th className="p-2.5">Completed</th>
                  <th className="p-2.5">Marks</th>
                  <th className="p-2.5">LeetCode</th>
                  <th className="p-2.5">Record</th>
                  <th className="p-2.5">Support / 360°</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {displayedStudents.slice(0, 100).map((st: any) => (
                  <tr key={st.registrationNumber} className="hover:bg-muted/30">
                    <td className="p-2.5 font-mono font-semibold">{st.registrationNumber}</td>
                    <td className="p-2.5">{st.studentName}</td>
                    <td className="p-2.5">{st.section} / {st.group}</td>
                    <td className="p-2.5">
                      {st.completedExperiments}/{st.assignedExperiments} ({st.completionPct}%)
                    </td>
                    <td className="p-2.5">
                      {st.awardedMarks !== null ? `${st.awardedMarks}/${st.maxMarks}` : "-"}
                    </td>
                    <td className="p-2.5">
                      {st.leetcodeLinked ? `${st.leetcodeUsername} (${st.leetcodeSolved})` : "Unlinked"}
                    </td>
                    <td className="p-2.5">
                      <StatusBadge
                        label={st.eligibleForPdf ? "Approved" : "Pending"}
                        variant={st.eligibleForPdf ? "success" : "neutral"}
                      />
                    </td>
                    <td className="p-2.5 flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setStudent360Reg(st.registrationNumber)}
                      >
                        360° Profile
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setNoteTargetReg(st.registrationNumber)}
                      >
                        Note
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Experiment Drilldown Modal */}
      {selectedExpId && expDrilldown && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-bold">
                  {expDrilldown.experiment.title} ({expDrilldown.experiment.subjectCode})
                </h3>
                <p className="text-xs text-muted-foreground">
                  Max Marks: {expDrilldown.experiment.maxMarks}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                  value={expStatusFilter}
                  onChange={(e) => setExpStatusFilter(e.target.value)}
                >
                  <option value="">All Statuses</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="PENDING">Pending</option>
                  <option value="NOT_ATTEMPTED">Not Attempted</option>
                  <option value="UNDER_EVALUATION">Under Evaluation</option>
                  <option value="FAILED_LATEST">Failed Latest Attempt</option>
                </select>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedExpId(null)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="p-2">S.No</th>
                    <th className="p-2">Reg. No</th>
                    <th className="p-2">Name</th>
                    <th className="p-2">Sec/Grp</th>
                    <th className="p-2">Attempts</th>
                    <th className="p-2">Latest Verdict</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Marks</th>
                    <th className="p-2">Submitted</th>
                    <th className="p-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {expDrilldown.students.map((r: any) => (
                    <tr key={r.registrationNumber}>
                      <td className="p-2">{r.sNo}</td>
                      <td className="p-2 font-mono">{r.registrationNumber}</td>
                      <td className="p-2">{r.studentName}</td>
                      <td className="p-2">{r.section}/{r.group}</td>
                      <td className="p-2">{r.attemptCount}</td>
                      <td className="p-2">{r.latestVerdict}</td>
                      <td className="p-2">
                        <StatusBadge
                          label={r.completionStatus}
                          variant={r.completionStatus === "COMPLETED" ? "success" : "warning"}
                        />
                      </td>
                      <td className="p-2">
                        {r.awardedMarks !== null ? `${r.awardedMarks}/${r.maxMarks}` : "-"}
                      </td>
                      <td className="p-2">
                        {r.lastSubmissionDate ? new Date(r.lastSubmissionDate).toLocaleDateString() : "-"}
                      </td>
                      <td className="p-2">
                        {r.latestCode ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setViewingCode({
                                student: `${r.registrationNumber} (${r.studentName})`,
                                code: r.latestCode,
                                language: r.latestLanguage || "CODE",
                              })
                            }
                          >
                            <Code2 className="h-3 w-3 mr-1" />
                            View
                          </Button>
                        ) : (
                          "-"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Submission Code Viewer */}
      {viewingCode && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold">
                {viewingCode.student} — {viewingCode.language}
              </h4>
              <Button type="button" size="sm" variant="ghost" onClick={() => setViewingCode(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <pre className="max-h-96 overflow-auto rounded-lg bg-muted p-3 text-xs font-mono">
              {viewingCode.code}
            </pre>
          </div>
        </div>
      )}

      {/* Support Note Modal */}
      {noteTargetReg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold">Academic Support Note — {noteTargetReg}</h4>
              <Button type="button" size="sm" variant="ghost" onClick={() => setNoteTargetReg(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <Input
              placeholder="Follow-up action or academic guidance note..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="orange"
                disabled={!noteText.trim() || noteMutation.isPending}
                onClick={() =>
                  noteMutation.mutate({
                    registrationNumber: noteTargetReg,
                    actionTaken: "Faculty Follow-up",
                    note: noteText,
                  })
                }
              >
                Save Note
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Reminder Modal */}
      {reminderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-border bg-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold">Send Academic Reminder</h4>
              <Button type="button" size="sm" variant="ghost" onClick={() => setReminderOpen(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <select
              className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs"
              value={remTarget}
              onChange={(e) => setRemTarget(e.target.value as any)}
            >
              <option value="PENDING_EXPERIMENTS">Students with Pending Experiments</option>
              <option value="INCOMPLETE_RECORDS">Students with Incomplete Lab Records</option>
              <option value="GROUP">All Assigned Students in Selected Group</option>
              <option value="PENDING_FEEDBACK">Students with Pending Feedback</option>
            </select>
            <Input value={remTitle} onChange={(e) => setRemTitle(e.target.value)} placeholder="Title" />
            <Input value={remMessage} onChange={(e) => setRemMessage(e.target.value)} placeholder="Message" />
            {remPreview && (
              <div className="rounded-md bg-muted p-2.5 text-xs">
                Preview: <strong>{remPreview.recipientCount}</strong> activated assigned students will receive this reminder.
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handlePreviewReminder}>
                Preview Recipients
              </Button>
              <Button type="button" size="sm" variant="orange" onClick={handleSendReminder}>
                Send Reminder
              </Button>
            </div>
          </div>
        </div>
      )}

      <Student360Modal registrationNumber={student360Reg} onClose={() => setStudent360Reg(null)} />
    </div>
  );
}

export function HodAcademicIntelligencePanel() {
  const queryClient = useQueryClient();
  const [subjectCode, setSubjectCode] = useState("");
  const [section, setSection] = useState("");
  const [group, setGroup] = useState("");

  const { data: intel, isLoading } = useQuery({
    queryKey: ["hod-academic-intelligence", subjectCode, section, group],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (subjectCode) params.set("subjectCode", subjectCode);
      if (section) params.set("section", section);
      if (group) params.set("group", group);
      const res = await api.get(`/portal/hod/academic-intelligence?${params.toString()}`);
      return res.data?.data;
    },
  });

  const { data: integrity } = useQuery({
    queryKey: ["hod-data-integrity"],
    queryFn: async () => {
      const res = await api.get("/portal/hod/data-integrity");
      return res.data?.data;
    },
  });

  const repairMutation = useMutation({
    mutationFn: async (action: "RETRY_FAILED_PDFS" | "UNPUBLISH_UNAUTHORIZED_DEFAULTS" | "SYNC_UNSYNCED_LEETCODE") => {
      const res = await api.post("/portal/hod/data-integrity/repair", { action });
      return res.data?.data;
    },
    onSuccess: (d) => {
      toast.success(`Repair completed (${d.action}: ${d.affected} updated)`);
      queryClient.invalidateQueries({ queryKey: ["hod-data-integrity"] });
      queryClient.invalidateQueries({ queryKey: ["hod-academic-intelligence"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Repair failed"),
  });

  if (isLoading || !intel) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
        Loading department academic intelligence...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Deduplicated Department Overview & Faculty-Wise Drilldown */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              Department Analytics & Faculty-Wise Performance
            </h2>
            <p className="text-xs text-muted-foreground">
              Unique students: {intel.totals.deduplicatedStudents} • Total ML/CNS allocations:{" "}
              {intel.totals.totalAllocations} • Published experiments: {intel.totals.publishedExperiments}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              className="h-9 rounded-md border border-border bg-background px-2.5 text-xs"
              value={subjectCode}
              onChange={(e) => setSubjectCode(e.target.value)}
            >
              <option value="">All Subjects</option>
              <option value="ML">ML</option>
              <option value="CNS">CNS</option>
            </select>
            <select
              className="h-9 rounded-md border border-border bg-background px-2.5 text-xs"
              value={section}
              onChange={(e) => setSection(e.target.value)}
            >
              <option value="">All Sections</option>
              <option value="A">Section A</option>
              <option value="B">Section B</option>
              <option value="C">Section C</option>
            </select>
            <select
              className="h-9 rounded-md border border-border bg-background px-2.5 text-xs"
              value={group}
              onChange={(e) => setGroup(e.target.value)}
            >
              <option value="">All Groups</option>
              <option value="A1">A1</option>
              <option value="A2">A2</option>
              <option value="B1">B1</option>
              <option value="B2">B2</option>
              <option value="C1">C1</option>
              <option value="C2">C2</option>
            </select>
          </div>
        </div>

        {/* Interactive PostgreSQL Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-border p-4 space-y-2">
            <h3 className="text-xs font-semibold uppercase text-muted-foreground">
              Subject & Section Completion (%)
            </h3>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={intel.charts.sectionPerformance}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="avgCompletionPct" name="Avg Completion %" fill="#245747" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-border p-4 space-y-2">
            <h3 className="text-xs font-semibold uppercase text-muted-foreground">
              Weekly Submission Activity (Last 7 Days)
            </h3>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={intel.charts.weeklySubmissions}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="total" name="Total" fill="#68736C" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="accepted" name="Accepted" fill="#E87932" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Faculty-Wise Table */}
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="p-2.5">Faculty</th>
                <th className="p-2.5">Subject</th>
                <th className="p-2.5">Sec / Grp</th>
                <th className="p-2.5">Students</th>
                <th className="p-2.5">Experiments</th>
                <th className="p-2.5">Avg Completion</th>
                <th className="p-2.5">Record Eligible</th>
                <th className="p-2.5">LeetCode Linked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {intel.facultyPerformance.map((f: any, idx: number) => (
                <tr key={`${f.facultyId}-${f.subjectCode}-${f.section}-${f.group}-${idx}`}>
                  <td className="p-2.5 font-medium">{f.facultyName}</td>
                  <td className="p-2.5">{f.subjectCode}</td>
                  <td className="p-2.5">{f.section} / {f.group}</td>
                  <td className="p-2.5">{f.assignedStudents}</td>
                  <td className="p-2.5">{f.publishedExperiments}</td>
                  <td className="p-2.5">{f.avgCompletionPct}%</td>
                  <td className="p-2.5">{f.recordEligibleCount}</td>
                  <td className="p-2.5">{f.linkedLeetCodeCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Data Integrity Monitor */}
      {integrity && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-bold flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-primary" />
                Data Integrity Monitor
              </h2>
              <p className="text-xs text-muted-foreground">
                Detects missing allocations, failed PDFs, unsynced LeetCode links, and unauthorized default questions.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={repairMutation.isPending}
                onClick={() => repairMutation.mutate("RETRY_FAILED_PDFS")}
              >
                <RefreshCw className="h-3.5 w-3.5 mr-1" />
                Retry Failed PDFs ({integrity.checks.failedPdfJobs})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={repairMutation.isPending}
                onClick={() => repairMutation.mutate("UNPUBLISH_UNAUTHORIZED_DEFAULTS")}
              >
                <AlertTriangle className="h-3.5 w-3.5 mr-1" />
                Unpublish Default Questions ({integrity.checks.unauthorizedDefaultQuestions})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={repairMutation.isPending}
                onClick={() => repairMutation.mutate("SYNC_UNSYNCED_LEETCODE")}
              >
                <Sparkles className="h-3.5 w-3.5 mr-1" />
                Sync Unsynced LeetCode ({integrity.checks.unsyncedLeetCodeAccounts})
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            {[
              { label: "Missing Allocations", val: integrity.checks.studentsMissingAllocations },
              { label: "Duplicate Allocations", val: integrity.checks.duplicateAllocations },
              { label: "Failed PDF Jobs", val: integrity.checks.failedPdfJobs },
              { label: "Unsynced LeetCode", val: integrity.checks.unsyncedLeetCodeAccounts },
              { label: "Unauthorized Defaults", val: integrity.checks.unauthorizedDefaultQuestions },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-border p-3">
                <div className="text-muted-foreground">{item.label}</div>
                <div className="text-lg font-bold mt-0.5 flex items-center gap-1.5">
                  {item.val === 0 ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <UserCheck className="h-4 w-4 text-amber-600" />
                  )}
                  {item.val}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
