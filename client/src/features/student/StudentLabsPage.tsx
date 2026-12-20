import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Calendar, Download, Eye, FileText, FlaskConical, RefreshCw, Terminal, UserCheck } from "lucide-react";
import { api } from "@/services/api";
import { formatFacultyName } from "@/lib/formatters";
import { toast } from "@/components/ui/sonner";
import { LaboratorySkeleton } from "@/components/skeletons/Skeletons";
import { EmptyState, ErrorState } from "@/components/feedback/States";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export function StudentLabsPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["student-dashboard"],
    queryFn: async () => {
      const res = await api.get("/portal/student/dashboard");
      return res.data.data;
    },
  });

  const { data: labRecords } = useQuery({
    queryKey: ["student-lab-records"],
    queryFn: async () => {
      const res = await api.get("/portal/student/lab-records");
      return res.data?.data || [];
    },
    refetchInterval: 15000,
  });

  const { data: publishedPrograms = [] } = useQuery({
    queryKey: ["student-lab-programs"],
    queryFn: async () => {
      const res = await api.get("/portal/student/lab-programs");
      return res.data?.data || [];
    },
  });

  const retryMutation = useMutation({
    mutationFn: async (recordId: string) => {
      await api.post(`/portal/lab-records/${recordId}/retry`);
    },
    onSuccess: () => {
      toast.success("PDF generation started");
      queryClient.invalidateQueries({ queryKey: ["student-lab-records"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Retry failed"),
  });

  async function handlePdf(recordId: string, inline: boolean, filename: string) {
    try {
      const res = await api.get(`/portal/lab-records/${recordId}/download?inline=${inline ? "1" : "0"}`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
      if (inline) {
        window.open(url, "_blank", "noopener,noreferrer");
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "PDF is not ready yet");
    }
  }

  if (isLoading) return <LaboratorySkeleton />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Could not load laboratories"
        description="Unable to fetch your official laboratory allocations."
        onRetry={() => refetch()}
      />
    );
  }

  const { student, laboratories, todaySessions, upcomingSessions, completedSessions } = data;
  const allSessions = [...todaySessions, ...upcomingSessions, ...completedSessions];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">My Laboratories</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Official III Year II Semester allocations • Section {student.section || "-"} • Group {student.group}
          </p>
        </div>
        <Button asChild variant="orange" size="sm">
          <Link
            to="/student/compiler"
            onClick={(e) => {
              const el = document.documentElement;
              const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
              if (req) {
                void req.call(el).catch(() => {});
              }
            }}
          >
            <Terminal className="h-3.5 w-3.5 mr-1.5" />
            Launch Coding Workspace
          </Link>
        </Button>
      </div>

      {laboratories.length === 0 ? (
        <EmptyState
          icon={FlaskConical}
          title="No laboratories assigned"
          description="Your official laboratory allocations have not been configured yet."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {laboratories.map((lab: any) => {
            const labProgs = (Array.isArray(publishedPrograms) ? publishedPrograms : []).filter(
              (p: any) => p.subjectCode === lab.subjectCode
            );
            const rec = (Array.isArray(labRecords) ? labRecords : []).find(
              (r: any) => r.subjectCode === lab.subjectCode
            );
            const totalPrograms =
              rec?.totalPrograms && rec.totalPrograms > 0 ? rec.totalPrograms : labProgs.length;
            const completedPrograms = rec?.completedPrograms ?? 0;
            const pendingPrograms = Math.max(0, totalPrograms - completedPrograms);
            const pct =
              totalPrograms > 0 ? Math.min(100, Math.round((completedPrograms / totalPrograms) * 100)) : 0;
            const pdfStatus = rec?.pdfStatus ?? "NOT_ELIGIBLE";
            const fileName = `${student.registrationNumber}_${lab.subjectCode}_Lab_Record.pdf`;

            return (
            <div key={lab.id} className="rounded-2xl border border-border bg-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <StatusBadge label={lab.subjectCode} variant="accent" />
                <StatusBadge label={`Group ${lab.group}`} variant="neutral" />
              </div>
              <div>
                <h2 className="text-base font-semibold">{lab.subjectName}</h2>
                <p className="text-xs text-muted-foreground mt-1">
                  Assigned Faculty:{" "}
                  <span className="font-medium text-foreground">
                    {formatFacultyName(lab.faculty?.title, lab.faculty?.fullName) || lab.faculty?.employeeId}
                  </span>
                </p>
                {lab.faculty?.email && (
                  <p className="text-xs text-muted-foreground">{lab.faculty.email}</p>
                )}
              </div>

              {/* Published Laboratory Programs */}
              <div className="rounded-xl border border-border bg-muted/10 p-3 space-y-2 text-xs">
                <span className="font-semibold text-foreground">Published Programs</span>
                {(() => {
                  if (labProgs.length === 0) {
                    return (
                      <p className="text-muted-foreground">
                        No programs published by faculty yet. You can practice in the Coding Workspace.
                      </p>
                    );
                  }
                  return (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {labProgs.map((p: any) => (
                        <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5">
                          <span className="truncate font-medium">{p.title}</span>
                          <Link
                            to={`/student/compiler?problemId=${p.id}&labMode=1&subject=${lab.subjectCode}`}
                            onClick={(e) => {
                              const el = document.documentElement;
                              const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
                              if (req) {
                                void req.call(el).catch(() => {});
                              }
                            }}
                            className="shrink-0 text-accent font-semibold hover:underline"
                          >
                            Open Lab →
                          </Link>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* Laboratory Completion & Record PDF Status */}
              <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 text-accent" />
                    Record Completion: {completedPrograms}/{totalPrograms} ({pct}%)
                  </span>
                  <StatusBadge
                    label={
                      pdfStatus === "READY"
                        ? "Ready to Download"
                        : pdfStatus === "GENERATING"
                        ? "Generating"
                        : pdfStatus === "FAILED"
                        ? "Generation Failed"
                        : pdfStatus === "UPDATE_AVAILABLE"
                        ? "Update Available"
                        : "Not Eligible"
                    }
                    variant={pdfStatus === "READY" ? "success" : pdfStatus === "FAILED" ? "danger" : "neutral"}
                  />
                </div>
                <Progress value={pct} className="h-2" />
                {totalPrograms > 0 && pendingPrograms > 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    Complete {pendingPrograms} more program{pendingPrograms === 1 ? "" : "s"} to unlock automatic Lab Record PDF.
                  </p>
                )}
                {rec?.id && pdfStatus === "READY" && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => handlePdf(rec.id, true, fileName)}>
                      <Eye className="h-3 w-3 mr-1" /> Preview PDF
                    </Button>
                    <Button type="button" size="sm" variant="orange" className="h-8 text-xs" onClick={() => handlePdf(rec.id, false, fileName)}>
                      <Download className="h-3 w-3 mr-1" /> Download PDF
                    </Button>
                  </div>
                )}
                {rec?.id && (pdfStatus === "FAILED" || pdfStatus === "UPDATE_AVAILABLE") && (
                  <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => retryMutation.mutate(rec.id)}>
                    <RefreshCw className="h-3 w-3 mr-1" /> Retry Generation
                  </Button>
                )}
              </div>

              <div className="pt-2 border-t border-border flex items-center justify-between">
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <UserCheck className="h-3.5 w-3.5" />
                  Verified Official Allocation
                </span>
                <Button asChild variant="outline" size="sm">
                  <Link
                    to="/student/compiler"
                    onClick={(e) => {
                      const el = document.documentElement;
                      const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
                      if (req) {
                        void req.call(el).catch(() => {});
                      }
                    }}
                  >
                    Open IDE
                  </Link>
                </Button>
              </div>
            </div>
            );
          })}
        </div>
      )}

      <div className="rounded-md border border-border bg-card p-5 space-y-4">
        <h2 className="text-sm font-semibold flex items-center gap-2">
          <Calendar className="h-4 w-4 text-muted-foreground" />
          Scheduled Laboratory Sessions
        </h2>
        {allSessions.length === 0 ? (
          <EmptyState
            title="No scheduled sessions yet"
            description="When your assigned faculty schedules a lab session, it will appear here."
          />
        ) : (
          <div className="space-y-2.5">
            {allSessions.map((s: any) => (
              <div
                key={s.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-md border border-border p-3.5 text-sm"
              >
                <div>
                  <p className="font-semibold">{s.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.subject?.name} •{" "}
                    {new Date(s.scheduledStartAt).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}{" "}
                    IST ({s.durationMinutes} mins)
                  </p>
                </div>
                <StatusBadge
                  label={s.status}
                  variant={
                    s.status === "ACTIVE"
                      ? "success"
                      : s.status === "SCHEDULED"
                      ? "info"
                      : "neutral"
                  }
                  dot
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
