"use client";

import { useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertTriangle,
  CalendarClock,
  CalendarOff,
  CalendarPlus,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  Plus,
  Repeat,
  StopCircle,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { getSocket } from "@/services/socket";
import { toast } from "sonner";
import { SessionLabQuestionsPanel } from "@/pages/faculty/SessionLabQuestionsPanel";

function computeDefaultFeedbackOpen(endTime: string): string {
  if (!endTime || !endTime.includes(":")) return "";
  const [h, m] = endTime.split(":").map(Number);
  const total = h * 60 + m - 5;
  const nh = Math.max(0, Math.floor(total / 60)) % 24;
  const nm = ((total % 60) + 60) % 60;
  return `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
}

const WEEKDAYS = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 0, label: "Sunday" },
];

const CANCELLATION_REASONS = [
  "Public Holiday",
  "College Holiday",
  "Faculty Leave",
  "Examination Schedule",
  "College Event",
  "Workshop or Seminar",
  "Laboratory Maintenance",
  "Internet Failure",
  "Power Failure",
  "Academic Schedule Change",
  "HOD Instructions",
  "Emergency",
  "Other Reason",
];

const HOLIDAY_TYPES = [
  { value: "PUBLIC_HOLIDAY", label: "Public Holiday" },
  { value: "COLLEGE_HOLIDAY", label: "College Holiday" },
  { value: "EXAMINATION", label: "Examination Period" },
  { value: "DEPARTMENT_EVENT", label: "Department Event" },
  { value: "ACADEMIC_BREAK", label: "Academic Break" },
];

function statusBadgeVariant(status: string): "success" | "warning" | "destructive" | "secondary" | "outline" {
  if (status === "COMPLETED") return "success";
  if (status === "ONGOING" || status === "ACTIVE") return "success";
  if (status === "FEEDBACK_OPEN" || status === "PAUSED") return "warning";
  if (status === "ENDED" || status === "CANCELLED" || status === "MISSED") return "destructive";
  if (status === "RESCHEDULED") return "outline";
  return "secondary";
}

export function AdminLiveLabs() {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const role = String(user?.role || "FACULTY").toUpperCase();
  const isHod = role === "ADMIN" || role === "SUPER_ADMIN";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [recurringList, setRecurringList] = useState<any[]>([]);
  const [monitoring, setMonitoring] = useState<any>(null);
  const [holidays, setHolidays] = useState<any[]>([]);
  const [options, setOptions] = useState<any>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"schedules" | "questions" | "timeline" | "holidays" | "analytics">("schedules");

  const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const defaultSemEnd = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 4);
    return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  }, []);

  // Create form state
  const [mode, setMode] = useState<"RECURRING" | "SINGLE">(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("create") === "1"
      ? "SINGLE"
      : "RECURRING"
  );
  const [endTarget, setEndTarget] = useState<any | null>(null);
  const [sessionActionBusy, setSessionActionBusy] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [facultyId, setFacultyId] = useState("");
  const [groupName, setGroupName] = useState("A");
  const [weekday, setWeekday] = useState<number>(1);
  const [labDate, setLabDate] = useState(todayIst);
  const [semesterStartDate, setSemesterStartDate] = useState(todayIst);
  const [semesterEndDate, setSemesterEndDate] = useState(defaultSemEnd);
  const [holidayDatesRaw, setHolidayDatesRaw] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("11:50");
  const [attendancePolicy, setAttendancePolicy] = useState("CHECKIN_AND_CONFIRM");
  const [autoGenerate, setAutoGenerate] = useState(true);
  const [autoStart, setAutoStart] = useState(true);
  const [autoClose, setAutoClose] = useState(true);
  const [excludeHolidays, setExcludeHolidays] = useState(true);

  // Cancel modal state
  const [cancelTarget, setCancelTarget] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelRemarks, setCancelRemarks] = useState("");
  const [cancelScope, setCancelScope] = useState<"SINGLE" | "FUTURE" | "SERIES">("SINGLE");
  const [cancelConfirmedSeries, setCancelConfirmedSeries] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<any | null>(null);
  const [reschedDate, setReschedDate] = useState(todayIst);
  const [reschedStart, setReschedStart] = useState("09:00");
  const [reschedEnd, setReschedEnd] = useState("11:50");
  const [reschedReason, setReschedReason] = useState("");
  const [rescheduling, setRescheduling] = useState(false);

  // Holiday form state (HOD)
  const [holTitle, setHolTitle] = useState("");
  const [holType, setHolType] = useState("PUBLIC_HOLIDAY");
  const [holStart, setHolStart] = useState(todayIst);
  const [holEnd, setHolEnd] = useState(todayIst);
  const [holScope, setHolScope] = useState<"DEPARTMENT" | "YEAR">("DEPARTMENT");
  const [holTargetYear, setHolTargetYear] = useState<number>(3);
  const [holSaving, setHolSaving] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setOptionsError(null);
    try {
      const [optRes, schedRes, recRes, monRes, holRes] = await Promise.all([
        api.get("/portal/hod/lab-schedules/options"),
        api.get("/portal/hod/lab-schedules").catch(() => ({ data: { data: [] } })),
        api.get("/portal/hod/lab-schedules/recurring").catch(() => ({ data: { data: [] } })),
        api.get("/portal/hod/lab-schedules/monitoring").catch(() => ({ data: { data: null } })),
        api.get("/portal/hod/lab-holidays").catch(() => ({ data: { data: [] } })),
      ]);
      setSchedules(schedRes.data?.data || []);
      setRecurringList(recRes.data?.data || []);
      setMonitoring(monRes.data?.data || null);
      setHolidays(holRes.data?.data || []);
      const opts = optRes.data?.data;
      setOptions(opts);
      if (opts) {
        if (!academicYearId && opts.academicYears?.[0]) setAcademicYearId(opts.academicYears[0].id);
        if (!semesterId && opts.semesters?.[0]) setSemesterId(opts.semesters[0].id);
        if (!subjectId && opts.subjects?.[0]) setSubjectId(opts.subjects[0].id);
        if (!sectionId && opts.sections?.[0]) setSectionId(opts.sections[0].id);
        if (opts.lockedFacultyId) {
          setFacultyId(opts.lockedFacultyId);
        } else if (!facultyId && opts.faculty?.[0]) {
          setFacultyId(opts.faculty[0].id);
        }
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.response?.data?.error || "Failed to load laboratory schedules";
      setOptionsError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    if (!token) return;
    const sock = getSocket(token);
    const onSessionUpdated = () => {
      void loadAll();
    };
    sock.on("lab:session:updated", onSessionUpdated);
    return () => {
      sock.off("lab:session:updated", onSessionUpdated);
    };
  }, [token]);

  const selectedSem = useMemo(
    () => (options?.semesters || []).find((s: any) => s.id === semesterId),
    [options, semesterId]
  );
  const selectedSec = useMemo(
    () => (options?.sections || []).find((s: any) => s.id === sectionId),
    [options, sectionId]
  );

  const eligibleStudentCount = useMemo(() => {
    if (!options?.studentCounts || !selectedSec) return 0;
    const semCode = selectedSem?.code || "3-2";
    const secCode = String(selectedSec.code || "").toUpperCase();
    const grpKey = groupName === "All" ? "ALL" : groupName.replace(/^(Group|Batch)\s*/i, "").toUpperCase();
    return options.studentCounts[`${semCode}:${secCode}:${grpKey}`] ?? 0;
  }, [options, selectedSem, selectedSec, groupName]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalTitle =
      title.trim() ||
      `${(options?.subjects || []).find((s: any) => s.id === subjectId)?.code || "Lab"} (${selectedSec?.code || ""} ${groupName})`;
    setSaving(true);
    try {
      if (mode === "RECURRING") {
        const holidayList = holidayDatesRaw
          .split(/[\s,]+/)
          .map((d) => d.trim())
          .filter(Boolean);
        const res = await api.post("/portal/hod/lab-schedules/recurring", {
          title: finalTitle,
          academicYearId,
          semesterId,
          subjectId,
          sectionId,
          facultyId,
          groupName,
          weekday,
          startTime,
          endTime,
          semesterStartDate,
          semesterEndDate,
          holidayDates: holidayList,
          attendancePolicy,
          autoGenerate,
          autoStart,
          autoClose,
          excludeHolidays,
        });
        const gen = res.data?.data?.generatedCount || 0;
        const skipped = res.data?.data?.skippedHolidayCount || 0;
        toast.success(`Recurring lab scheduled (${gen} weeks generated${skipped ? `, ${skipped} holiday skipped` : ""})`);
      } else {
        await api.post("/portal/hod/lab-schedules", {
          title: finalTitle,
          academicYearId,
          semesterId,
          subjectId,
          sectionId,
          facultyId,
          groupName,
          labDate,
          startTime,
          endTime,
          attendancePolicy,
        });
        toast.success("Laboratory session scheduled (feedback opens 5 min before end)");
      }
      setTitle("");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || "Failed to create schedule");
    } finally {
      setSaving(false);
    }
  };

  const openCancelModal = (session: any) => {
    setCancelTarget(session);
    setCancelReason("");
    setCancelRemarks("");
    setCancelScope("SINGLE");
    setCancelConfirmedSeries(false);
  };

  const submitCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (!cancelReason) {
      toast.error("Please select a cancellation reason");
      return;
    }
    if (cancelReason === "Other Reason" && !cancelRemarks.trim()) {
      toast.error("Additional remarks are mandatory when 'Other Reason' is selected");
      return;
    }
    if ((cancelScope === "FUTURE" || cancelScope === "SERIES") && !cancelConfirmedSeries) {
      toast.error("Please confirm series-wide cancellation");
      return;
    }
    setCancelling(true);
    try {
      const res = await api.post(`/portal/hod/lab-schedules/${cancelTarget.id}/cancel`, {
        reason: cancelReason,
        remarks: cancelRemarks.trim() || undefined,
        scope: cancelScope,
      });
      toast.success(`Cancelled ${res.data?.data?.cancelledCount || 1} session(s) — academic metrics protected`);
      setCancelTarget(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to cancel session");
    } finally {
      setCancelling(false);
    }
  };

  const openRescheduleModal = (session: any) => {
    setRescheduleTarget(session);
    setReschedDate(todayIst);
    setReschedStart("09:00");
    setReschedEnd("11:50");
    setReschedReason("");
  };

  const submitReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    if (!reschedReason.trim()) {
      toast.error("Reschedule reason is required");
      return;
    }
    setRescheduling(true);
    try {
      await api.post(`/portal/hod/lab-schedules/${rescheduleTarget.id}/reschedule`, {
        newDate: reschedDate,
        newStartTime: reschedStart,
        newEndTime: reschedEnd,
        reason: reschedReason.trim(),
      });
      toast.success("Laboratory session rescheduled (original excluded from double-counting)");
      setRescheduleTarget(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to reschedule session");
    } finally {
      setRescheduling(false);
    }
  };

  const handleVerifyDelivery = async (id: string, conducted: boolean) => {
    try {
      await api.post(`/portal/hod/lab-schedules/${id}/verify-delivery`, { conducted });
      toast.success(conducted ? "Session delivery verified (COMPLETED)" : "Session marked as MISSED");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to verify delivery");
    }
  };

  const handleSessionLifecycle = async (id: string, action: "start" | "pause" | "resume" | "end") => {
    if (sessionActionBusy) return;
    setSessionActionBusy(`${id}:${action}`);
    try {
      const res = await api.post(`/portal/hod/lab-schedules/${id}/${action}`);
      const alreadyEnded = res.data?.data?.alreadyEnded;
      if (action === "end") {
        toast.success(
          alreadyEnded
            ? "Session already ended — programs remain locked"
            : "Session ended — assigned laboratory programs are now locked"
        );
        setEndTarget(null);
      } else if (action === "pause") {
        toast.success("Session paused — lab executions temporarily locked");
      } else if (action === "resume") {
        toast.success("Session resumed — eligible programs unlocked");
      } else {
        toast.success("Session started — eligible programs unlocked");
      }
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.response?.data?.message || `Failed to ${action} session`);
    } finally {
      setSessionActionBusy(null);
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    try {
      await api.patch(`/portal/hod/lab-schedules/${id}/status`, { status });
      toast.success(`Schedule updated to ${status}`);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update status");
    }
  };

  const handleRecurringAction = async (recurrenceId: string, action: "PAUSE" | "RESUME" | "END") => {
    try {
      await api.patch(`/portal/hod/lab-schedules/recurring/${recurrenceId}`, { action });
      toast.success(`Recurring schedule updated (${action})`);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update recurring schedule");
    }
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holTitle.trim()) {
      toast.error("Holiday title is required");
      return;
    }
    setHolSaving(true);
    try {
      const res = await api.post("/portal/hod/lab-holidays", {
        title: holTitle.trim(),
        holidayType: holType,
        startDate: holStart,
        endDate: holEnd || holStart,
        scope: holScope,
        targetYear: holScope === "YEAR" ? holTargetYear : null,
      });
      toast.success(`Holiday added (${res.data?.data?.skippedCount || 0} scheduled lab(s) skipped)`);
      setHolTitle("");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to add holiday");
    } finally {
      setHolSaving(false);
    }
  };

  const handleDeleteHoliday = async (holidayId: string) => {
    try {
      await api.delete(`/portal/hod/lab-holidays/${holidayId}`);
      toast.success("Holiday removed");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to remove holiday");
    }
  };

  const monSum = monitoring?.summary;

  return (
    <PageShell
      title="Laboratory Scheduling & Live Labs"
      subtitle="Automatic weekly scheduling, fair cancellation/rescheduling, holiday calendar & verified delivery (Asia/Kolkata IST)"
    >
      <div className="space-y-5">
        {/* HOD / Faculty Monitoring Summary Strip */}
        {monSum && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
            {[
              { label: "Total", value: monSum.totalScheduled },
              { label: "Upcoming", value: monSum.upcomingSessions },
              { label: "Active", value: monSum.activeSessions, cls: "text-emerald-700 dark:text-emerald-400" },
              { label: "Completed", value: monSum.completedSessions, cls: "text-[#2D493B] dark:text-emerald-300" },
              { label: "Missed", value: monSum.missedSessions, cls: "text-red-600 dark:text-red-400" },
              { label: "Cancelled", value: monSum.cancelledSessions, cls: "text-amber-700 dark:text-amber-400" },
              { label: "Rescheduled", value: monSum.rescheduledSessions },
              { label: "Fair Rate", value: monSum.completionRateLabel, cls: "text-[#FF7F50]" },
            ].map((k) => (
              <div
                key={k.label}
                className="rounded-lg border border-[#2D493B]/15 bg-[#F3EADB]/30 dark:bg-zinc-900/60 px-3 py-2"
              >
                <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {k.label}
                </div>
                <div className={`text-base font-bold leading-tight ${k.cls || ""}`}>{k.value}</div>
              </div>
            ))}
          </div>
        )}

        {/* Section Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b pb-2">
          {[
            { id: "schedules", label: "Scheduling & Sessions" },
            { id: "questions", label: "Lab Questions" },
            { id: "timeline", label: "Week-Wise Timeline" },
            { id: "holidays", label: `Academic Holidays (${holidays.length})` },
            { id: "analytics", label: "Fair Performance" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id as any)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                activeTab === t.id
                  ? "bg-[#2D493B] text-white"
                  : "text-muted-foreground hover:bg-muted"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: SCHEDULING & SESSIONS */}
        {activeTab === "schedules" && (
          <div className="space-y-5">
            <Card>
              <CardHeader className="pb-3 flex flex-row flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-[#FF7F50]" />
                  {mode === "RECURRING" ? "Schedule Weekly Recurring Laboratory" : "Schedule Single Laboratory Session"}
                </CardTitle>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="gap-1 text-xs">
                    <Users className="h-3 w-3" /> Eligible Students: {eligibleStudentCount}
                  </Badge>
                  <div className="inline-flex rounded-md border bg-muted p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setMode("RECURRING")}
                      className={`px-2.5 py-1 rounded ${mode === "RECURRING" ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"}`}
                    >
                      Weekly Recurring
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("SINGLE")}
                      className={`px-2.5 py-1 rounded ${mode === "SINGLE" ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"}`}
                    >
                      Single Session
                    </button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {optionsError && (
                  <div className="mb-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {optionsError}
                  </div>
                )}
                <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1">Laboratory Title</label>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g., ML Laboratory (auto-numbered Week 1, Week 2...)"
                      className="w-full rounded-md border bg-background px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Academic Year</label>
                    <select value={academicYearId} onChange={(e) => setAcademicYearId(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5">
                      {(options?.academicYears || []).length === 0 ? <option value="">No academic years</option> : options.academicYears.map((y: any) => <option key={y.id} value={y.id}>{y.name || y.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Year &amp; Semester</label>
                    <select value={semesterId} onChange={(e) => setSemesterId(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5">
                      {(options?.semesters || []).length === 0 ? <option value="">No semesters</option> : options.semesters.map((s: any) => <option key={s.id} value={s.id}>{s.label || s.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Laboratory Subject</label>
                    <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5">
                      {(options?.subjects || []).length === 0 ? <option value="">No subjects</option> : options.subjects.map((sub: any) => <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Section</label>
                    <select value={sectionId} onChange={(e) => setSectionId(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5">
                      {(options?.sections || []).length === 0 ? <option value="">No sections</option> : options.sections.map((sec: any) => <option key={sec.id} value={sec.id}>{sec.name} ({sec.code})</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Group</label>
                    <select value={groupName} onChange={(e) => setGroupName(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5">
                      <option value="A">Group A</option>
                      <option value="B">Group B</option>
                      <option value="All">All Students</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Assigned Faculty</label>
                    <select value={facultyId} onChange={(e) => setFacultyId(e.target.value)} disabled={Boolean(options?.lockedFacultyId)} className="w-full rounded-md border bg-background px-2.5 py-1.5 disabled:opacity-70">
                      {(options?.faculty || []).length === 0 ? <option value="">No active faculty</option> : options.faculty.map((f: any) => <option key={f.id} value={f.id}>{f.user?.fullName} ({f.employeeId})</option>)}
                    </select>
                  </div>

                  {mode === "RECURRING" ? (
                    <>
                      <div>
                        <label className="block font-medium mb-1">Weekly Day</label>
                        <select value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} className="w-full rounded-md border bg-background px-2.5 py-1.5">
                          {WEEKDAYS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block font-medium mb-1">Recurrence Start (IST)</label>
                        <input type="date" value={semesterStartDate} onChange={(e) => setSemesterStartDate(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                      </div>
                      <div>
                        <label className="block font-medium mb-1">Recurrence End (IST)</label>
                        <input type="date" value={semesterEndDate} onChange={(e) => setSemesterEndDate(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                      </div>
                      <div>
                        <label className="block font-medium mb-1">Extra Holidays (YYYY-MM-DD)</label>
                        <input value={holidayDatesRaw} onChange={(e) => setHolidayDatesRaw(e.target.value)} placeholder="2026-08-15, 2026-10-02" className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                      </div>
                    </>
                  ) : (
                    <div>
                      <label className="block font-medium mb-1">Date (IST)</label>
                      <input type="date" value={labDate} onChange={(e) => setLabDate(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                    </div>
                  )}

                  <div>
                    <label className="block font-medium mb-1">Start Time (IST)</label>
                    <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">End Time (IST)</label>
                    <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1">Attendance &amp; Feedback Policy</label>
                    <select value={attendancePolicy} onChange={(e) => setAttendancePolicy(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5">
                      <option value="CHECKIN_AND_CONFIRM">Check-in + Faculty Confirmation (Feedback Opens {computeDefaultFeedbackOpen(endTime)} IST)</option>
                      <option value="MANUAL">Manual Faculty Attendance (Feedback Opens {computeDefaultFeedbackOpen(endTime)} IST)</option>
                    </select>
                  </div>

                  {mode === "RECURRING" && (
                    <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-4 rounded-md border bg-muted/30 px-3 py-2">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={autoGenerate} onChange={(e) => setAutoGenerate(e.target.checked)} />
                        <span>Auto-generate weekly sessions</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={autoStart} onChange={(e) => setAutoStart(e.target.checked)} />
                        <span>Auto-start at scheduled time</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={autoClose} onChange={(e) => setAutoClose(e.target.checked)} />
                        <span>Auto-close at end time</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={excludeHolidays} onChange={(e) => setExcludeHolidays(e.target.checked)} />
                        <span>Exclude institutional holidays</span>
                      </label>
                    </div>
                  )}

                  <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                    <Button type="submit" size="sm" disabled={saving || !academicYearId || !semesterId || !subjectId || !sectionId || !facultyId} className="gap-1.5 bg-[#2D493B] hover:bg-[#233b2f] text-white">
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : mode === "RECURRING" ? <Repeat className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      {mode === "RECURRING" ? "Generate Weekly Sessions" : "Schedule Single Session"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            {recurringList.length > 0 && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Recurring Weekly Series ({recurringList.length})</CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Series Title</TableHead>
                        <TableHead>Subject / Section</TableHead>
                        <TableHead>Day &amp; Time (IST)</TableHead>
                        <TableHead>Weeks</TableHead>
                        <TableHead>State</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {recurringList.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="text-xs font-medium">{r.title}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {r.subject?.code} • {r.section?.code} {r.groupName ? `(Group ${r.groupName})` : ""}
                          </TableCell>
                          <TableCell className="text-xs">
                            {WEEKDAYS.find((w) => w.value === r.weekday)?.label} • {r.startTime}–{r.endTime}
                          </TableCell>
                          <TableCell className="text-xs">{r._count?.sessions ?? 0}</TableCell>
                          <TableCell>
                            <Badge variant={r.isEnded ? "destructive" : r.isPaused ? "warning" : "success"}>
                              {r.isEnded ? "ENDED" : r.isPaused ? "PAUSED" : "ACTIVE"}
                            </Badge>
                          </TableCell>
                          <TableCell className="space-x-1">
                            {!r.isEnded && (
                              <>
                                <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void handleRecurringAction(r.id, r.isPaused ? "RESUME" : "PAUSE")}>
                                  {r.isPaused ? <Play className="h-3 w-3 mr-1" /> : <Pause className="h-3 w-3 mr-1" />}
                                  {r.isPaused ? "Resume" : "Pause"}
                                </Button>
                                <Button size="sm" variant="destructive" className="h-7 text-[11px]" onClick={() => void handleRecurringAction(r.id, "END")}>
                                  <StopCircle className="h-3 w-3 mr-1" /> End
                                </Button>
                              </>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Scheduled &amp; Active Laboratories ({schedules.length})</CardTitle>
              </CardHeader>
              <CardContent>
                {loading ? (
                  <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : schedules.length === 0 ? (
                  <div className="py-12 text-center text-sm text-muted-foreground">No scheduled laboratory sessions yet.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Title</TableHead>
                          <TableHead>Subject / Section</TableHead>
                          <TableHead>Faculty</TableHead>
                          <TableHead>Timing (IST)</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Responses</TableHead>
                          <TableHead>Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {schedules.map((s) => (
                          <TableRow key={s.id}>
                            <TableCell className="font-medium text-xs">
                              {s.title}
                              {s.cancellationReason && (
                                <div className="text-[10px] text-amber-700 dark:text-amber-400">
                                  Reason: {s.cancellationReason}{s.cancellationRemarks ? ` — ${s.cancellationRemarks}` : ""}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {s.subject?.code} • {s.section?.name} {s.groupName ? `(${s.groupName})` : ""}
                            </TableCell>
                            <TableCell className="text-xs">{s.faculty?.user?.fullName}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {new Date(s.scheduledStartAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" })}
                              {" → "}
                              {new Date(s.scheduledEndAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", timeStyle: "short" })}
                            </TableCell>
                            <TableCell>
                              <Badge variant={statusBadgeVariant(s.status)}>{s.status}</Badge>
                            </TableCell>
                            <TableCell className="text-xs">
                              {s.feedbackForms?.[0]?._count?.responses ?? 0} / {s._count?.labParticipants ?? 0}
                            </TableCell>
                            <TableCell className="space-x-1 whitespace-nowrap">
                              {s.status === "SCHEDULED" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-[11px]"
                                  disabled={sessionActionBusy !== null}
                                  onClick={() => void handleSessionLifecycle(s.id, "start")}
                                >
                                  <Play className="h-3 w-3 mr-1" /> Start
                                </Button>
                              )}
                              {(s.status === "ACTIVE" || s.status === "ONGOING" || s.status === "FEEDBACK_OPEN") && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-[11px]"
                                  disabled={sessionActionBusy !== null}
                                  onClick={() => void handleSessionLifecycle(s.id, "pause")}
                                >
                                  <Pause className="h-3 w-3 mr-1" /> Pause
                                </Button>
                              )}
                              {s.status === "PAUSED" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-[11px]"
                                  disabled={sessionActionBusy !== null}
                                  onClick={() => void handleSessionLifecycle(s.id, "resume")}
                                >
                                  <Play className="h-3 w-3 mr-1" /> Resume
                                </Button>
                              )}
                              {s.status !== "ENDED" && s.status !== "COMPLETED" && s.status !== "CANCELLED" && s.status !== "RESCHEDULED" && s.status !== "MISSED" && (
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  className="h-7 text-[11px]"
                                  disabled={sessionActionBusy !== null}
                                  onClick={() => setEndTarget(s)}
                                >
                                  <StopCircle className="h-3 w-3 mr-1" /> End
                                </Button>
                              )}
                              {s.status !== "FEEDBACK_OPEN" && s.status !== "ENDED" && s.status !== "COMPLETED" && s.status !== "CANCELLED" && s.status !== "RESCHEDULED" && s.status !== "MISSED" && s.status !== "PAUSED" && (
                                <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void handleStatusChange(s.id, "FEEDBACK_OPEN")}>
                                  Open Feedback
                                </Button>
                              )}
                              {s.status === "MISSED" && (
                                <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => void handleVerifyDelivery(s.id, true)}>
                                  <CheckCircle2 className="h-3 w-3 mr-1" /> Verify Conducted
                                </Button>
                              )}
                              {s.status !== "ENDED" && s.status !== "COMPLETED" && s.status !== "CANCELLED" && s.status !== "RESCHEDULED" && (
                                <>
                                  <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => openRescheduleModal(s)}>
                                    Reschedule
                                  </Button>
                                  <Button size="sm" variant="outline" className="h-7 text-[11px] text-destructive border-destructive/40" onClick={() => openCancelModal(s)}>
                                    Cancel
                                  </Button>
                                </>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* TAB: FACULTY-SPECIFIC WEEK-WISE LAB QUESTIONS */}
        {activeTab === "questions" && (
          <SessionLabQuestionsPanel isHod={isHod} />
        )}

        {/* TAB 2: WEEK-WISE TIMELINE */}
        {activeTab === "timeline" && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Week-Wise Laboratory Timeline</CardTitle>
              <p className="text-xs text-muted-foreground">
                Original academic week numbers are preserved. Cancelling Week 3 never renames Week 4.
              </p>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {(monitoring?.weeklyTimeline || []).length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">No laboratory occurrences recorded yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Week</TableHead>
                      <TableHead>Date (IST)</TableHead>
                      <TableHead>Subject / Section</TableHead>
                      <TableHead>Faculty</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Attendance</TableHead>
                      <TableHead>Reason / Replacement</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {monitoring.weeklyTimeline.map((row: any) => (
                      <TableRow key={row.id} className={row.status === "CANCELLED" ? "bg-amber-50/40 dark:bg-amber-950/15" : ""}>
                        <TableCell className="text-xs font-bold whitespace-nowrap">
                          {row.weekNumber ? `Week ${row.weekNumber}` : "Makeup"}
                        </TableCell>
                        <TableCell className="text-xs whitespace-nowrap">{row.dateIst}</TableCell>
                        <TableCell className="text-xs">
                          {row.subjectCode} • {row.sectionCode} ({row.groupName})
                        </TableCell>
                        <TableCell className="text-xs">{row.facultyName}</TableCell>
                        <TableCell><Badge variant={statusBadgeVariant(row.status)}>{row.status}</Badge></TableCell>
                        <TableCell className="text-xs">
                          {row.status === "CANCELLED" ? "Neutral" : `${row.present}P / ${row.absent}A`}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {row.cancellationReason && (
                            <span>{row.cancellationReason}{row.cancellationRemarks ? ` — ${row.cancellationRemarks}` : ""}</span>
                          )}
                          {row.rescheduledToDate && (
                            <span>Moved to {new Date(row.rescheduledToDate).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
                          )}
                          {!row.cancellationReason && !row.rescheduledToDate && "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        )}

        {/* TAB 3: INSTITUTIONAL ACADEMIC HOLIDAY CALENDAR */}
        {activeTab === "holidays" && (
          <div className="space-y-4">
            {isHod && (
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    <CalendarPlus className="h-4 w-4 text-[#FF7F50]" /> Add Academic Holiday
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleAddHoliday} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
                    <div className="lg:col-span-2">
                      <label className="block font-medium mb-1">Holiday Title</label>
                      <input value={holTitle} onChange={(e) => setHolTitle(e.target.value)} placeholder="e.g., Independence Day" className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Type</label>
                      <select value={holType} onChange={(e) => setHolType(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5">
                        {HOLIDAY_TYPES.map((ht) => <option key={ht.value} value={ht.value}>{ht.label}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Start Date</label>
                      <input type="date" value={holStart} onChange={(e) => setHolStart(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">End Date</label>
                      <input type="date" value={holEnd} onChange={(e) => setHolEnd(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Scope</label>
                      <select value={holScope} onChange={(e) => setHolScope(e.target.value as any)} className="w-full rounded-md border bg-background px-2.5 py-1.5">
                        <option value="DEPARTMENT">Department-Wide</option>
                        <option value="YEAR">Year-Specific</option>
                      </select>
                    </div>
                    {holScope === "YEAR" && (
                      <div>
                        <label className="block font-medium mb-1">B.Tech Year</label>
                        <select value={holTargetYear} onChange={(e) => setHolTargetYear(Number(e.target.value))} className="w-full rounded-md border bg-background px-2.5 py-1.5">
                          {[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}
                        </select>
                      </div>
                    )}
                    <div className="lg:col-span-6 flex justify-end">
                      <Button type="submit" size="sm" disabled={holSaving} className="bg-[#2D493B] text-white">
                        {holSaving && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
                        Add Holiday &amp; Skip Affected Labs
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Active Holidays ({holidays.length})</CardTitle>
              </CardHeader>
              <CardContent>
                {holidays.length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">No academic holidays configured yet.</p>
                ) : (
                  <div className="divide-y">
                    {holidays.map((h) => (
                      <div key={h.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold">{h.title}</div>
                          <div className="text-muted-foreground">
                            {new Date(h.startDate).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                            {" → "}
                            {new Date(h.endDate).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                            {" • "}{h.holidayType.replace(/_/g, " ")}
                            {" • "}{h.scope === "YEAR" ? `Year ${h.targetYear} only` : "Department-wide"}
                          </div>
                        </div>
                        {isHod && (
                          <Button size="sm" variant="ghost" onClick={() => void handleDeleteHoliday(h.id)}>
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {/* TAB 4: FAIR FACULTY PERFORMANCE & CANCELLATION REASONS */}
        {activeTab === "analytics" && (
          <div className="space-y-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Adjusted Faculty Performance (Cancelled Excluded)</CardTitle>
                <p className="text-xs text-muted-foreground">
                  Eligible Sessions = Completed + Missed. Cancelled &amp; superseded rescheduled sessions are excluded; 0 eligible sessions shows &ldquo;Not Applicable&rdquo;.
                </p>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {(monitoring?.adjustedFacultyPerformance || []).length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">No faculty session data yet.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Faculty</TableHead>
                        <TableHead className="text-right">Completed</TableHead>
                        <TableHead className="text-right">Missed</TableHead>
                        <TableHead className="text-right">Eligible</TableHead>
                        <TableHead className="text-right">Cancelled</TableHead>
                        <TableHead className="text-right">Completion Rate</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {monitoring.adjustedFacultyPerformance.map((f: any) => (
                        <TableRow key={f.facultyId}>
                          <TableCell className="text-xs font-medium">{f.facultyName}</TableCell>
                          <TableCell className="text-xs text-right">{f.completedSessions}</TableCell>
                          <TableCell className="text-xs text-right text-red-600">{f.missedSessions}</TableCell>
                          <TableCell className="text-xs text-right font-semibold">{f.eligibleSessions}</TableCell>
                          <TableCell className="text-xs text-right text-amber-700">{f.cancelledSessions}</TableCell>
                          <TableCell className="text-xs text-right font-bold text-[#2D493B] dark:text-emerald-300">
                            {f.completionRateLabel}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Cancellation Reason Distribution</CardTitle>
              </CardHeader>
              <CardContent>
                {Object.keys(monitoring?.summary?.reasonDistribution || {}).length === 0 ? (
                  <p className="py-4 text-xs text-muted-foreground">No cancelled sessions recorded.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                    {Object.entries(monitoring.summary.reasonDistribution).map(([reason, count]) => (
                      <div key={reason} className="flex items-center justify-between rounded-md border bg-muted/20 px-3 py-2">
                        <span className="font-medium truncate pr-2">{reason}</span>
                        <Badge variant="warning">{String(count)}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      {/* END SESSION CONFIRMATION MODAL */}
      {endTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border bg-background p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-destructive">
                <StopCircle className="h-5 w-5" />
                <h3 className="text-sm font-bold">End Laboratory Session</h3>
              </div>
              <button type="button" onClick={() => setEndTarget(null)} className="p-1 rounded hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Ending <strong>{endTarget.title}</strong> will record the actual ending time, stop new laboratory code executions and submissions, immediately lock assigned laboratory programs for affected students, and send real-time notifications. Existing drafts, submissions, marks and records remain preserved.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEndTarget(null)}>
                Keep Active
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={sessionActionBusy !== null}
                onClick={() => void handleSessionLifecycle(endTarget.id, "end")}
              >
                {sessionActionBusy === `${endTarget.id}:end` && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
                Confirm End Session
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* CANCEL SESSION MODAL */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border bg-background p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-destructive">
                <CalendarOff className="h-5 w-5" />
                <h3 className="text-sm font-bold">Cancel Laboratory Session</h3>
              </div>
              <button type="button" onClick={() => setCancelTarget(null)} className="p-1 rounded hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              <strong>{cancelTarget.title}</strong> — Cancelled sessions stay preserved in audit history and never penalize faculty or student metrics.
            </p>
            <form onSubmit={submitCancel} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Cancellation Reason *</label>
                <select
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-2"
                >
                  <option value="">Select mandatory reason…</option>
                  {CANCELLATION_REASONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  Additional Remarks {cancelReason === "Other Reason" ? "*" : "(Optional)"}
                </label>
                <textarea
                  rows={2}
                  required={cancelReason === "Other Reason"}
                  value={cancelRemarks}
                  onChange={(e) => setCancelRemarks(e.target.value)}
                  placeholder="Provide details for HOD audit log & student notification"
                  className="w-full rounded-md border bg-background px-2.5 py-2"
                />
              </div>
              {cancelTarget.recurrenceId && (
                <div className="space-y-1.5 rounded-md border bg-muted/30 p-2.5">
                  <div className="font-semibold">Recurring Series Scope</div>
                  {[
                    { val: "SINGLE", label: "Cancel this session only (recommended — keeps future weeks active)" },
                    { val: "FUTURE", label: "Cancel this and future scheduled sessions" },
                    { val: "SERIES", label: "End the entire recurring schedule" },
                  ].map((opt) => (
                    <label key={opt.val} className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="cancelScope"
                        value={opt.val}
                        checked={cancelScope === opt.val}
                        onChange={() => {
                          setCancelScope(opt.val as any);
                          setCancelConfirmedSeries(false);
                        }}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                  {(cancelScope === "FUTURE" || cancelScope === "SERIES") && (
                    <label className="flex items-start gap-2 pt-1 text-destructive cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cancelConfirmedSeries}
                        onChange={(e) => setCancelConfirmedSeries(e.target.checked)}
                      />
                      <span className="flex items-center gap-1">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        I confirm cancelling multiple upcoming occurrences (historical completed labs are preserved).
                      </span>
                    </label>
                  )}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setCancelTarget(null)}>
                  Keep Session
                </Button>
                <Button type="submit" variant="destructive" size="sm" disabled={cancelling}>
                  {cancelling && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
                  Confirm Cancellation
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RESCHEDULE MODAL */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border bg-background p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-bold">Reschedule Laboratory Session</h3>
              <button type="button" onClick={() => setRescheduleTarget(null)} className="p-1 rounded hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Original occurrence (<strong>{rescheduleTarget.title}</strong>) will be marked RESCHEDULED and excluded from double-counting.
            </p>
            <form onSubmit={submitReschedule} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Replacement Date (IST) *</label>
                <input type="date" required value={reschedDate} onChange={(e) => setReschedDate(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Start Time (IST) *</label>
                  <input type="time" required value={reschedStart} onChange={(e) => setReschedStart(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">End Time (IST) *</label>
                  <input type="time" required value={reschedEnd} onChange={(e) => setReschedEnd(e.target.value)} className="w-full rounded-md border bg-background px-2.5 py-1.5" />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Reschedule Reason *</label>
                <textarea rows={2} required value={reschedReason} onChange={(e) => setReschedReason(e.target.value)} placeholder="Explain why this lab is being rescheduled" className="w-full rounded-md border bg-background px-2.5 py-1.5" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setRescheduleTarget(null)}>Cancel</Button>
                <Button type="submit" size="sm" disabled={rescheduling} className="bg-[#2D493B] text-white">
                  {rescheduling && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
                  Confirm Reschedule
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </PageShell>
  );
}
