"use client";

import { useEffect, useMemo, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CalendarClock, Loader2, Pause, Play, Plus, Repeat, StopCircle, Users } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "sonner";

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

export function AdminLiveLabs() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [recurringList, setRecurringList] = useState<any[]>([]);
  const [options, setOptions] = useState<any>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);

  const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const defaultSemEnd = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 4);
    return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  }, []);

  const [mode, setMode] = useState<"RECURRING" | "SINGLE">("RECURRING");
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

  const loadAll = async () => {
    setLoading(true);
    setOptionsError(null);
    try {
      const [optRes, schedRes, recRes] = await Promise.all([
        api.get("/portal/hod/lab-schedules/options"),
        api.get("/portal/hod/lab-schedules").catch(() => ({ data: { data: [] } })),
        api.get("/portal/hod/lab-schedules/recurring").catch(() => ({ data: { data: [] } })),
      ]);
      setSchedules(schedRes.data?.data || []);
      setRecurringList(recRes.data?.data || []);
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
        const holidays = holidayDatesRaw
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
          holidayDates: holidays,
          attendancePolicy,
        });
        toast.success(`Recurring lab scheduled (${res.data?.data?.generatedCount || 0} weekly sessions created)`);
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

  return (
    <PageShell
      title="Laboratory Scheduling & Live Labs"
      subtitle="Schedule weekly recurring or single laboratories (Asia/Kolkata IST) with automatic feedback & attendance tracking"
    >
      <div className="space-y-6">
        <Card>
          <CardHeader className="pb-3 flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#FF6D24]" />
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
                <select
                  value={academicYearId}
                  onChange={(e) => setAcademicYearId(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  {(options?.academicYears || []).length === 0 ? (
                    <option value="">No academic years configured</option>
                  ) : (
                    (options?.academicYears || []).map((y: any) => (
                      <option key={y.id} value={y.id}>{y.name || y.label}</option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Year &amp; Semester</label>
                <select
                  value={semesterId}
                  onChange={(e) => setSemesterId(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  {(options?.semesters || []).length === 0 ? (
                    <option value="">No semesters configured</option>
                  ) : (
                    (options?.semesters || []).map((s: any) => (
                      <option key={s.id} value={s.id}>{s.label || s.name}</option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Laboratory Subject</label>
                <select
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  {(options?.subjects || []).length === 0 ? (
                    <option value="">No subjects assigned</option>
                  ) : (
                    (options?.subjects || []).map((sub: any) => (
                      <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Section</label>
                <select
                  value={sectionId}
                  onChange={(e) => setSectionId(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  {(options?.sections || []).length === 0 ? (
                    <option value="">No sections available</option>
                  ) : (
                    (options?.sections || []).map((sec: any) => (
                      <option key={sec.id} value={sec.id}>{sec.name} ({sec.code})</option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Group</label>
                <select
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  <option value="A">Group A</option>
                  <option value="B">Group B</option>
                  <option value="All">All Students</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Assigned Faculty</label>
                <select
                  value={facultyId}
                  onChange={(e) => setFacultyId(e.target.value)}
                  disabled={Boolean(options?.lockedFacultyId)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5 disabled:opacity-70"
                >
                  {(options?.faculty || []).length === 0 ? (
                    <option value="">No active faculty found</option>
                  ) : (
                    (options?.faculty || []).map((f: any) => (
                      <option key={f.id} value={f.id}>{f.user?.fullName} ({f.employeeId})</option>
                    ))
                  )}
                </select>
              </div>

              {mode === "RECURRING" ? (
                <>
                  <div>
                    <label className="block font-medium mb-1">Weekly Day</label>
                    <select
                      value={weekday}
                      onChange={(e) => setWeekday(Number(e.target.value))}
                      className="w-full rounded-md border bg-background px-2.5 py-1.5"
                    >
                      {WEEKDAYS.map((w) => (
                        <option key={w.value} value={w.value}>{w.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Semester Start Date (IST)</label>
                    <input
                      type="date"
                      value={semesterStartDate}
                      onChange={(e) => setSemesterStartDate(e.target.value)}
                      className="w-full rounded-md border bg-background px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Semester End Date (IST)</label>
                    <input
                      type="date"
                      value={semesterEndDate}
                      onChange={(e) => setSemesterEndDate(e.target.value)}
                      className="w-full rounded-md border bg-background px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Holiday Exceptions (YYYY-MM-DD)</label>
                    <input
                      value={holidayDatesRaw}
                      onChange={(e) => setHolidayDatesRaw(e.target.value)}
                      placeholder="2026-08-15, 2026-10-02"
                      className="w-full rounded-md border bg-background px-2.5 py-1.5"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="block font-medium mb-1">Date (IST)</label>
                  <input
                    type="date"
                    value={labDate}
                    onChange={(e) => setLabDate(e.target.value)}
                    className="w-full rounded-md border bg-background px-2.5 py-1.5"
                  />
                </div>
              )}

              <div>
                <label className="block font-medium mb-1">Start Time (IST)</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">End Time (IST)</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Attendance &amp; Feedback Policy</label>
                <select
                  value={attendancePolicy}
                  onChange={(e) => setAttendancePolicy(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  <option value="CHECKIN_AND_CONFIRM">Check-in + Faculty Confirmation (Feedback Opens {computeDefaultFeedbackOpen(endTime)} IST)</option>
                  <option value="MANUAL">Manual Faculty Attendance (Feedback Opens {computeDefaultFeedbackOpen(endTime)} IST)</option>
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                <Button type="submit" size="sm" disabled={saving || !academicYearId || !semesterId || !subjectId || !sectionId || !facultyId} className="gap-1.5">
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
                    <TableHead>Weeks Generated</TableHead>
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
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => void handleRecurringAction(r.id, r.isPaused ? "RESUME" : "PAUSE")}
                            >
                              {r.isPaused ? <Play className="h-3 w-3 mr-1" /> : <Pause className="h-3 w-3 mr-1" />}
                              {r.isPaused ? "Resume" : "Pause"}
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              className="h-7 text-[11px]"
                              onClick={() => void handleRecurringAction(r.id, "END")}
                            >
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
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : schedules.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">
                No scheduled laboratory sessions yet.
              </div>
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
                        <TableCell className="font-medium text-xs">{s.title}</TableCell>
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
                          <Badge
                            variant={
                              s.status === "FEEDBACK_OPEN"
                                ? "warning"
                                : s.status === "ONGOING" || s.status === "ACTIVE"
                                ? "success"
                                : s.status === "CANCELLED"
                                ? "destructive"
                                : "secondary"
                            }
                          >
                            {s.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          {s.feedbackForms?.[0]?._count?.responses ?? 0} / {s._count?.labParticipants ?? 0}
                        </TableCell>
                        <TableCell className="space-x-1">
                          {s.status !== "FEEDBACK_OPEN" && s.status !== "COMPLETED" && s.status !== "CANCELLED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => void handleStatusChange(s.id, "FEEDBACK_OPEN")}
                            >
                              Open Feedback
                            </Button>
                          )}
                          {s.status !== "COMPLETED" && s.status !== "CANCELLED" && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                onClick={() => void handleStatusChange(s.id, "COMPLETED")}
                              >
                                Complete
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                className="h-7 text-[11px]"
                                onClick={() => void handleStatusChange(s.id, "CANCELLED")}
                              >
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
    </PageShell>
  );
}
