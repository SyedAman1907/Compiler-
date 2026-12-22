"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Download, Loader2 } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "sonner";

export function AdminFeedback() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [platformFeedback, setPlatformFeedback] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");

  const loadPlatformFeedback = () => {
    api
      .get(`/portal/hod/platform-feedback?status=${statusFilter}`)
      .then((res) => setPlatformFeedback(res.data?.data || []))
      .catch(() => {});
  };

  useEffect(() => {
    api
      .get("/portal/hod/feedback-dashboard")
      .then((res) => setData(res.data?.data || null))
      .catch(() => toast.error("Failed to load HOD feedback analytics"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadPlatformFeedback();
  }, [statusFilter]);

  const handleUpdateIssueStatus = async (id: string, status: string, hodResponse?: string) => {
    try {
      await api.patch(`/portal/hod/platform-feedback/${id}`, { status, hodResponse });
      toast.success(`Updated status to ${status}`);
      loadPlatformFeedback();
    } catch {
      toast.error("Failed to update feedback status");
    }
  };

  const handleDownload = async (format: "pdf" | "csv" | "xlsx") => {
    try {
      const res = await api.get(`/portal/feedback/export?format=${format}`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `rgmcse-hod-feedback-report.${format === "xlsx" ? "xls" : format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to export report");
    }
  };

  const s = data?.summary || {};
  const facultyBreakdown = data?.facultyBreakdown || [];
  const sectionBreakdown = data?.sectionBreakdown || [];
  const responses = data?.responses || [];

  return (
    <PageShell
      title="Department Feedback & Reliability Dashboard"
      subtitle="HOD institution-wide analytics across faculty, laboratories, sections, attendance, and compiler reliability"
    >
      <div className="space-y-5">
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => void handleDownload("pdf")} className="gap-1.5 text-xs">
            <Download className="h-3.5 w-3.5" /> Branded PDF Report
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleDownload("xlsx")} className="gap-1.5 text-xs">
            <Download className="h-3.5 w-3.5" /> Excel Export
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleDownload("csv")} className="gap-1.5 text-xs">
            <Download className="h-3.5 w-3.5" /> CSV Export
          </Button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Scheduled Labs</div><div className="text-xl font-bold">{s.totalSchedules ?? 0}</div></CardContent></Card>
          <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Submitted / Pending</div><div className="text-xl font-bold">{s.feedbackSubmitted ?? 0} / {s.feedbackPending ?? 0}</div></CardContent></Card>
          <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Attendance Rate</div><div className="text-xl font-bold">{s.attendancePct ?? 0}%</div></CardContent></Card>
          <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Avg Faculty / Lab</div><div className="text-xl font-bold">{s.avgFacultyRating ?? 0} / {s.avgLabRating ?? 0}</div></CardContent></Card>
          <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Compiler Reliability</div><div className="text-xl font-bold">{s.avgCompilerRating ?? 0} / 5</div></CardContent></Card>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Faculty-Wise Feedback &amp; Attendance</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              {facultyBreakdown.length === 0 ? (
                <div className="text-muted-foreground">No faculty feedback data yet.</div>
              ) : (
                facultyBreakdown.map((f: any) => (
                  <div key={f.facultyName} className="space-y-1">
                    <div className="flex justify-between font-medium">
                      <span>{f.facultyName}</span>
                      <span>Rating {f.avgRating}/5 • Att {f.attendancePct}% ({f.responses} resp)</span>
                    </div>
                    <div className="h-2 rounded bg-muted overflow-hidden">
                      <div className="h-full bg-[#FF6D24]" style={{ width: `${Math.min(100, (f.avgRating / 5) * 100)}%` }} />
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Section-Wise Attendance &amp; Participation</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              {sectionBreakdown.length === 0 ? (
                <div className="text-muted-foreground">No section feedback data yet.</div>
              ) : (
                sectionBreakdown.map((sec: any) => (
                  <div key={sec.sectionName} className="space-y-1">
                    <div className="flex justify-between font-medium">
                      <span>{sec.sectionName}</span>
                      <span>Attendance {sec.attendancePct}% ({sec.responses} resp)</span>
                    </div>
                    <div className="h-2 rounded bg-muted overflow-hidden">
                      <div className="h-full bg-emerald-500" style={{ width: `${sec.attendancePct}%` }} />
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Department Feedback Responses ({responses.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin" /></div>
            ) : responses.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground">No feedback received yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Lab / Section</TableHead>
                      <TableHead>Faculty</TableHead>
                      <TableHead>Ratings (Fac/Comp/Lab)</TableHead>
                      <TableHead>Task / Issues</TableHead>
                      <TableHead>Submitted (IST)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {responses.map((r: any) => (
                      <TableRow key={r.id}>
                        <TableCell className="text-xs font-medium">{r.studentName}</TableCell>
                        <TableCell className="text-xs">{r.subjectCode} • {r.sectionName}</TableCell>
                        <TableCell className="text-xs">{r.facultyName}</TableCell>
                        <TableCell className="text-xs font-mono">
                          {r.ratings?.facultyExplanation ?? "-"}/5 • {r.ratings?.compilerExperience ?? "-"}/5 • {r.ratings?.labInfrastructure ?? "-"}/5
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {r.taskCompletion}{r.technicalIssues ? ` — ${r.technicalIssues}` : ""}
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

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Bug Reports & Platform Feedback</CardTitle>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-md border border-input bg-background px-2.5 py-1 text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="OPEN">Open</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="RESOLVED">Resolved</option>
              <option value="CLOSED">Closed</option>
            </select>
          </CardHeader>
          <CardContent>
            {platformFeedback.length === 0 ? (
              <p className="text-sm text-muted-foreground">No platform feedback or bug reports for this filter.</p>
            ) : (
              <div className="space-y-2.5">
                {platformFeedback.map((item: any) => (
                  <div key={item.id} className="rounded-lg border border-border p-3 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold">{item.subject}</span>
                        <span className="ml-2 text-muted-foreground">
                          ({item.category}{item.registrationNumber ? ` • ${item.registrationNumber}` : ""})
                        </span>
                      </div>
                      <select
                        value={item.status}
                        onChange={(e) => void handleUpdateIssueStatus(item.id, e.target.value)}
                        className="rounded border border-input bg-background px-2 py-1 text-xs"
                      >
                        <option value="OPEN">OPEN</option>
                        <option value="IN_PROGRESS">IN_PROGRESS</option>
                        <option value="RESOLVED">RESOLVED</option>
                        <option value="CLOSED">CLOSED</option>
                      </select>
                    </div>
                    <p className="text-foreground/90">{item.comments}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
