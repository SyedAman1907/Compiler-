"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Download, Loader2 } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "sonner";

export function FacultyFeedback() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [scheduleFilter, setScheduleFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");

  const loadData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (scheduleFilter) params.set("labScheduleId", scheduleFilter);
      if (dateFilter) params.set("date", dateFilter);
      const res = await api.get(`/portal/faculty/feedback-dashboard?${params.toString()}`);
      setData(res.data?.data || null);
    } catch {
      toast.error("Failed to load faculty feedback dashboard");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [scheduleFilter, dateFilter]);

  const handleDownload = async (format: "pdf" | "csv" | "xlsx") => {
    try {
      const res = await api.get(`/portal/feedback/export?format=${format}`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `faculty-feedback-report.${format === "xlsx" ? "xls" : format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to export feedback report");
    }
  };

  const s = data?.summary || {};
  const responses = data?.responses || [];
  const schedules = data?.schedules || [];

  return (
    <PageShell
      title="Laboratory Feedback & Attendance Analytics"
      subtitle="Assigned laboratory feedback ratings, task completion, attendance impact, and exports"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={scheduleFilter}
              onChange={(e) => setScheduleFilter(e.target.value)}
              className="rounded-md border bg-background px-2.5 py-1.5"
            >
              <option value="">All Assigned Labs</option>
              {schedules.map((sc: any) => (
                <option key={sc.id} value={sc.id}>{sc.title} ({sc.sectionName})</option>
              ))}
            </select>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded-md border bg-background px-2.5 py-1.5"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => void handleDownload("pdf")} className="gap-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> PDF
            </Button>
            <Button size="sm" variant="outline" onClick={() => void handleDownload("xlsx")} className="gap-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> Excel
            </Button>
            <Button size="sm" variant="outline" onClick={() => void handleDownload("csv")} className="gap-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Eligible / Submitted</div><div className="text-xl font-bold">{s.totalEligible ?? 0} / {s.feedbackSubmitted ?? 0}</div></CardContent></Card>
          <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Present / Absent</div><div className="text-xl font-bold">{s.presentStudents ?? 0} / {s.absentStudents ?? 0} ({s.attendancePct ?? 0}%)</div></CardContent></Card>
          <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Avg Faculty Rating</div><div className="text-xl font-bold">{s.avgFacultyRating ?? 0} / 5</div></CardContent></Card>
          <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Avg Compiler Rating</div><div className="text-xl font-bold">{s.avgCompilerRating ?? 0} / 5</div></CardContent></Card>
          <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Task Completion</div><div className="text-xl font-bold">{s.taskCompletionPct ?? 0}%</div></CardContent></Card>
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Submitted Student Feedback ({responses.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" /></div>
            ) : responses.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">No feedback responses found for your assigned laboratories.</div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Laboratory</TableHead>
                      <TableHead>Faculty / Compiler / Lab</TableHead>
                      <TableHead>Task Status</TableHead>
                      <TableHead>Issues / Comments</TableHead>
                      <TableHead>Submitted (IST)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {responses.map((r: any) => (
                      <TableRow key={r.id}>
                        <TableCell className="text-xs font-medium">
                          {r.studentName} <span className="text-muted-foreground">({r.registrationNumber || "—"})</span>
                        </TableCell>
                        <TableCell className="text-xs">{r.subjectCode} • {r.sectionName}</TableCell>
                        <TableCell className="text-xs font-mono">
                          {r.ratings?.facultyExplanation ?? "-"}/5 • {r.ratings?.compilerExperience ?? "-"}/5 • {r.ratings?.labInfrastructure ?? "-"}/5
                        </TableCell>
                        <TableCell className="text-xs">{r.taskCompletion}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {[r.technicalIssues, r.comments].filter(Boolean).join(" — ") || "—"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(r.submittedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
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
