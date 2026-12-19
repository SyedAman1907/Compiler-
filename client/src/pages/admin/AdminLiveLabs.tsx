"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CalendarClock, Loader2, Plus } from "lucide-react";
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

export function AdminLiveLabs() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [options, setOptions] = useState<any>(null);

  const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const [title, setTitle] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [facultyId, setFacultyId] = useState("");
  const [groupName, setGroupName] = useState("All");
  const [labDate, setLabDate] = useState(todayIst);
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("12:00");
  const [attendancePolicy, setAttendancePolicy] = useState("FEEDBACK_MARKED");

  const loadAll = async () => {
    setLoading(true);
    try {
      const [schedRes, optRes] = await Promise.all([
        api.get("/portal/hod/lab-schedules"),
        api.get("/portal/hod/lab-schedules/options"),
      ]);
      setSchedules(schedRes.data?.data || []);
      const opts = optRes.data?.data;
      setOptions(opts);
      if (opts) {
        if (!academicYearId && opts.academicYears?.[0]) setAcademicYearId(opts.academicYears[0].id);
        if (!semesterId && opts.semesters?.[0]) setSemesterId(opts.semesters[0].id);
        if (!subjectId && opts.subjects?.[0]) setSubjectId(opts.subjects[0].id);
        if (!sectionId && opts.sections?.[0]) setSectionId(opts.sections[0].id);
        if (!facultyId && opts.faculty?.[0]) setFacultyId(opts.faculty[0].id);
      }
    } catch {
      toast.error("Failed to load laboratory schedules");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Please enter a laboratory session title");
      return;
    }
    setSaving(true);
    try {
      await api.post("/portal/hod/lab-schedules", {
        title: title.trim(),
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
      toast.success("Laboratory schedule created (feedback opens 5 min before end)");
      setTitle("");
      await loadAll();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to create schedule");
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

  return (
    <PageShell
      title="Laboratory Scheduling & Live Labs"
      subtitle="Schedule laboratories (Asia/Kolkata IST), open automatic feedback (-5m default), and track live status"
    >
      <div className="space-y-6">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#FF6D24]" />
              Schedule New Laboratory Session
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Session Title</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., ML Lab Week 5 — Linear Regression"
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
                  {(options?.academicYears || []).map((y: any) => (
                    <option key={y.id} value={y.id}>{y.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Semester</label>
                <select
                  value={semesterId}
                  onChange={(e) => setSemesterId(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  {(options?.semesters || []).map((s: any) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Subject / Lab</label>
                <select
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  {(options?.subjects || []).map((sub: any) => (
                    <option key={sub.id} value={sub.id}>{sub.code} — {sub.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Section</label>
                <select
                  value={sectionId}
                  onChange={(e) => setSectionId(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  {(options?.sections || []).map((sec: any) => (
                    <option key={sec.id} value={sec.id}>{sec.name} ({sec.code})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Group</label>
                <select
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  <option value="All">All Students</option>
                  <option value="Batch A">Batch A</option>
                  <option value="Batch B">Batch B</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Assigned Faculty</label>
                <select
                  value={facultyId}
                  onChange={(e) => setFacultyId(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  {(options?.faculty || []).map((f: any) => (
                    <option key={f.id} value={f.id}>{f.user?.fullName} ({f.employeeId})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Date (IST)</label>
                <input
                  type="date"
                  value={labDate}
                  onChange={(e) => setLabDate(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                />
              </div>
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
                <label className="block font-medium mb-1">Feedback Policy &amp; Open</label>
                <select
                  value={attendancePolicy}
                  onChange={(e) => setAttendancePolicy(e.target.value)}
                  className="w-full rounded-md border bg-background px-2.5 py-1.5"
                >
                  <option value="FEEDBACK_MARKED">Auto Present on Feedback (Opens {computeDefaultFeedbackOpen(endTime)} IST)</option>
                  <option value="CHECKIN_AND_FEEDBACK">Check-in + Feedback (Opens {computeDefaultFeedbackOpen(endTime)} IST)</option>
                  <option value="MANUAL">Manual Faculty Attendance</option>
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                <Button type="submit" size="sm" disabled={saving} className="gap-1.5">
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  Schedule Laboratory
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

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
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => void handleStatusChange(s.id, "COMPLETED")}
                            >
                              Complete
                            </Button>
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
