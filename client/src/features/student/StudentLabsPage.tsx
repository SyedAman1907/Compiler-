import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileText,
  FlaskConical,
  Lock,
  RefreshCw,
  Terminal,
  UserCheck,
} from "lucide-react";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { getSocket } from "@/services/socket";
import { formatFacultyName } from "@/lib/formatters";
import { toast } from "@/components/ui/sonner";
import { LaboratorySkeleton } from "@/components/skeletons/Skeletons";
import { EmptyState, ErrorState } from "@/components/feedback/States";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

function renderExperimentBadge(status: string) {
  switch (status) {
    case "COMPLETED":
      return (
        <span className="inline-flex items-center rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold">
          Completed
        </span>
      );
    case "UNDER_EVALUATION":
      return (
        <span className="inline-flex items-center rounded-md bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold">
          Under Evaluation
        </span>
      );
    case "PENDING":
      return (
        <span className="inline-flex items-center rounded-md bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold">
          Pending
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center rounded-md bg-muted text-muted-foreground border border-border px-2 py-0.5 text-[11px] font-medium">
          Not Attempted
        </span>
      );
  }
}

export function StudentLabsPage() {
  const queryClient = useQueryClient();
  const token = useAuthStore((s) => s.token);
  const [expandedLabs, setExpandedLabs] = useState<Record<string, boolean>>({});
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    const sock = getSocket(token);
    const onLabSessionUpdate = () => {
      queryClient.invalidateQueries({ queryKey: ["student-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["student-lab-records"] });
      queryClient.invalidateQueries({ queryKey: ["student-lab-programs"] });
    };
    sock.on("lab:session:updated", onLabSessionUpdate);
    sock.on("connect", onLabSessionUpdate);
    return () => {
      sock.off("lab:session:updated", onLabSessionUpdate);
      sock.off("connect", onLabSessionUpdate);
    };
  }, [token, queryClient]);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["student-dashboard"],
    queryFn: async () => {
      const res = await api.get("/portal/student/dashboard");
      return res.data.data;
    },
  });

  const { data: labRecords, refetch: refetchRecords } = useQuery({
    queryKey: ["student-lab-records"],
    queryFn: async () => {
      const res = await api.get("/portal/student/lab-records");
      return res.data?.data || [];
    },
    refetchInterval: (query) => {
      const rows = Array.isArray(query.state.data) ? query.state.data : [];
      return rows.some((r: any) => r.pdfStatus === "GENERATING" || r.pdfStatus === "PENDING")
        ? 3000
        : 15000;
    },
    refetchIntervalInBackground: false,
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
      toast.success("Record PDF regeneration queued");
      queryClient.invalidateQueries({ queryKey: ["student-lab-records"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Regeneration failed"),
  });

  async function handlePdf(recordId: string, inline: boolean, filename: string, isCertificate = false) {
    if (pdfBusyId === recordId) return;
    setPdfBusyId(recordId);
    try {
      const endpoint = isCertificate
        ? `/portal/lab-records/${recordId}/certificate?inline=${inline ? "1" : "0"}`
        : `/portal/lab-records/${recordId}/download?inline=${inline ? "1" : "0"}`;
      const res = await api.get(endpoint, { responseType: "blob" });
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
      await refetchRecords();
    } catch (err: any) {
      let msg = "PDF generation failed. Please retry.";
      const data = err?.response?.data;
      if (data instanceof Blob) {
        try {
          const txt = await data.text();
          const parsed = JSON.parse(txt);
          if (parsed?.error || parsed?.message) msg = parsed.error || parsed.message;
        } catch {}
      } else if (data?.error || data?.message) {
        msg = data.error || data.message;
      }
      toast.error(msg);
      await refetchRecords();
    } finally {
      setPdfBusyId(null);
    }
  }

  function toggleExpanded(labId: string) {
    setExpandedLabs((prev) => ({ ...prev, [labId]: !prev[labId] }));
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
      {/* Institutional Header */}
      <div className="rounded-xl border border-border bg-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <img
            src="/assets/branding/rgmcet-logo.jpg"
            alt="RGMCET College Logo"
            className="h-12 w-12 shrink-0 rounded-lg object-contain bg-white p-1 border border-border"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">
                My Laboratories
              </h1>
              <img
                src="/assets/branding/cse-logo.png"
                alt="Department of CSE Logo"
                className="h-6 w-auto object-contain hidden sm:inline-block"
              />
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Academic Year {student.academicYear || "2026-2027"} • Year {student.year || 3} Sem{" "}
              {student.semester || 2} • Section {student.section || "-"} • Group {student.group}
            </p>
          </div>
        </div>
        <Button asChild variant="orange" size="sm" className="shrink-0">
          <Link to="/student/compiler">
            <Terminal className="h-3.5 w-3.5 mr-1.5" />
            Open IDE
          </Link>
        </Button>
      </div>

      {(() => {
        const allocatedCodes = new Set(laboratories.map((l: any) => String(l.subjectCode).toUpperCase()));
        const unallocatedLabs = ["ML", "CNS"]
          .filter((code) => !allocatedCodes.has(code))
          .map((code) => ({
            subjectCode: code,
            subjectName: code === "ML" ? "Machine Learning Lab" : "Cryptography & Network Security Lab",
          }));

        return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {unallocatedLabs.map((u) => (
              <div
                key={`unalloc-${u.subjectCode}`}
                className="rounded-xl border border-dashed border-[#2D493B]/30 bg-[#FAF7F2] dark:bg-zinc-900 p-5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-['Quicksand',sans-serif] font-bold text-[#2D493B] dark:text-[#F3EADB]">
                    <FlaskConical className="h-4 w-4 text-[#FF7F50]" />
                    <span>{u.subjectCode}: Not Allocated</span>
                  </div>
                  <StatusBadge label="Pending Mapping" variant="warning" />
                </div>
                <p className="text-xs font-medium text-foreground/80">
                  Assigned Faculty: <span className="font-semibold">Not Assigned</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  Waiting for the respective faculty to upload and confirm your laboratory allocation.
                </p>
                <p className="text-[11px] text-muted-foreground">
                  You can continue practicing independently in the general compiler workspace.
                </p>
              </div>
            ))}
          {laboratories.map((lab: any) => {
            const rec = (Array.isArray(labRecords) ? labRecords : []).find(
              (r: any) => r.subjectCode === lab.subjectCode
            );
            const fallbackProgs = (Array.isArray(publishedPrograms) ? publishedPrograms : []).filter(
              (p: any) => p.subjectCode === lab.subjectCode
            );
            const experiments: any[] =
              Array.isArray(rec?.experiments) && rec.experiments.length > 0
                ? rec.experiments
                : fallbackProgs.map((p: any, idx: number) => ({
                    id: p.id,
                    experimentNumber: idx + 1,
                    title: p.title,
                    difficulty: p.difficulty,
                    status: "NOT_ATTEMPTED",
                    awardedMarks: 0,
                    maxMarks: p.maxMarks ?? p.marks ?? 10,
                  }));

            const totalPrograms = rec?.totalPrograms ?? experiments.length;
            const completedPrograms = rec?.completedPrograms ?? 0;
            const pendingPrograms = Math.max(0, totalPrograms - completedPrograms);
            const rawPct = totalPrograms > 0 ? (completedPrograms / totalPrograms) * 100 : 0;
            const displayPct = Math.round(rawPct * 10) / 10;
            const approvalStatus = rec?.approvalStatus ?? "PENDING";
            const canPreview = totalPrograms > 0 && completedPrograms > 0;
            const eligibleForPdf = totalPrograms > 0 && completedPrograms === totalPrograms && approvalStatus === "APPROVED";
            const marksObtained = rec?.marksObtained ?? 0;
            const maxMarks =
              rec?.maxMarks ??
              experiments.reduce((acc: number, e: any) => acc + (Number(e.maxMarks) || 0), 0);
            const pdfStatus = rec?.pdfStatus ?? "NOT_ELIGIBLE";
            const isAccountLocked = Boolean(student?.isSuspended);
            const access = lab.access || null;
            const isSessionLocked = isAccountLocked || Boolean(access?.isLocked);
            const accessStatusLabel: string =
              isAccountLocked
                ? "Account Suspended"
                : access?.statusLabel ||
                  (totalPrograms > 0 && completedPrograms === totalPrograms && approvalStatus === "APPROVED"
                    ? "Completed"
                    : "Waiting for Next Session");
            const accessStatusVariant: "success" | "danger" | "warning" | "accent" | "neutral" =
              isAccountLocked
                ? "danger"
                : access?.accessStatus === "ACTIVE"
                ? "success"
                : access?.accessStatus === "PAUSED"
                ? "warning"
                : access?.accessStatus === "ENDED" || access?.accessStatus === "CANCELLED"
                ? "danger"
                : access?.accessStatus === "SCHEDULED"
                ? "accent"
                : "neutral";
            const nextSessionIst = access?.nextSession?.scheduledStartAt
              ? new Date(access.nextSession.scheduledStartAt).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                  dateStyle: "medium",
                  timeStyle: "short",
                })
              : null;
            const labStatus: "LOCKED" | "NOT STARTED" | "IN PROGRESS" | "PENDING APPROVAL" | "COMPLETED" =
              isAccountLocked
                ? "LOCKED"
                : totalPrograms > 0 && completedPrograms === totalPrograms && approvalStatus === "APPROVED"
                ? "COMPLETED"
                : totalPrograms > 0 && completedPrograms === totalPrograms
                ? "PENDING APPROVAL"
                : completedPrograms > 0
                ? "IN PROGRESS"
                : "NOT STARTED";

            const pdfState: "NOT_READY" | "GENERATING" | "READY" | "FAILED" =
              (rec?.id && pdfBusyId === rec.id) || pdfStatus === "GENERATING"
                ? "GENERATING"
                : pdfStatus === "FAILED"
                ? "FAILED"
                : eligibleForPdf && pdfStatus === "READY"
                ? "READY"
                : "NOT_READY";

            const pdfStateMessage =
              pdfState === "GENERATING"
                ? "Generating your laboratory record..."
                : eligibleForPdf
                ? "Approved by faculty — ready to download final PDF."
                : canPreview
                ? "Preview available. Final PDF unlocks after all experiments are approved by assigned faculty."
                : "Allocated & accessible — open IDE to start experiments.";
            const safeName = (student.fullName || "STUDENT")
              .trim()
              .toUpperCase()
              .replace(/\s+/g, "_")
              .replace(/[^A-Z0-9_-]/g, "")
              .replace(/_+/g, "_") || "STUDENT";
            const safeReg = (student.registrationNumber || "STUDENT").trim().toUpperCase();
            const fileName = `${safeReg}_${safeName}_LAB_RECORD.pdf`;
            const certFileName = `${safeReg}_${safeName}_CERTIFICATE.pdf`;
            const facultyDisplay =
              formatFacultyName(lab.faculty?.title, lab.faculty?.fullName) ||
              rec?.facultyName ||
              lab.faculty?.employeeId ||
              "Not Assigned";
            const isExpanded = Boolean(expandedLabs[lab.id]);

            return (
              <div
                key={lab.id}
                className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-sm"
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center rounded-md bg-emerald-900 text-white px-2 py-0.5 text-xs font-semibold">
                        {lab.subjectCode}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        Year {student.year || 3} Sem {student.semester || 2} • Sec{" "}
                        {lab.section || student.section || "-"} • Group {lab.group}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-foreground mt-1.5">
                      {lab.subjectName}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-1">
                      Assigned Faculty:{" "}
                      <span className="font-semibold text-foreground">{facultyDisplay}</span>
                    </p>
                    {lab.faculty?.email && (
                      <p className="text-xs text-muted-foreground">{lab.faculty.email}</p>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <StatusBadge
                      label={accessStatusLabel}
                      variant={accessStatusVariant}
                    />
                    <StatusBadge
                      label={labStatus}
                      variant={
                        labStatus === "COMPLETED"
                          ? "success"
                          : labStatus === "LOCKED"
                          ? "danger"
                          : labStatus === "IN PROGRESS" || labStatus === "PENDING APPROVAL"
                          ? "accent"
                          : "neutral"
                      }
                    />
                  </div>
                </div>

                {/* Session Lock Explanation Banner */}
                {isSessionLocked && (
                  <div className="rounded-lg border border-[#2D493B]/20 bg-[#F3EADB]/60 dark:bg-zinc-800/70 px-3 py-2.5 text-xs flex items-start gap-2">
                    <Lock className="h-4 w-4 text-[#2D493B] dark:text-[#F3EADB] shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#2D493B] dark:text-[#F3EADB]">
                        {access?.lockReason || "Official laboratory programs are locked outside your active authorized session."}
                      </p>
                      {nextSessionIst && (
                        <p className="text-[11px] text-muted-foreground">
                          Next scheduled session: <span className="font-semibold text-foreground">{nextSessionIst} IST</span>
                        </p>
                      )}
                      <p className="text-[11px] text-muted-foreground">
                        Saved code, accepted submissions, marks and PDF records remain accessible in read-only mode. Practice &amp; standalone compiler remain available.
                      </p>
                    </div>
                  </div>
                )}

                {/* Metrics Strip */}
                <div className="grid grid-cols-4 gap-2 rounded-lg border border-border bg-muted/20 p-3 text-center">
                  <div>
                    <p className="text-[11px] text-muted-foreground">Assigned</p>
                    <p className="text-sm font-bold text-foreground">{totalPrograms}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">Completed</p>
                    <p className="text-sm font-bold text-emerald-700">{completedPrograms}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">Pending</p>
                    <p className="text-sm font-bold text-amber-700">{pendingPrograms}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-muted-foreground">Lab Marks</p>
                    <p className="text-sm font-bold text-foreground">
                      {marksObtained}/{maxMarks}
                    </p>
                  </div>
                </div>

                {/* Progress Bar & Eligibility */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium flex items-center gap-1.5 text-foreground">
                      <FileText className="h-3.5 w-3.5 text-emerald-700" />
                      Record Completion: {completedPrograms}/{totalPrograms} ({displayPct}%)
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {eligibleForPdf
                        ? "Faculty Approved — Ready for Download"
                        : canPreview
                        ? "Preview Available • Final PDF Requires Faculty Approval"
                        : "Open IDE to begin experiments"}
                    </span>
                  </div>
                  <Progress value={rawPct} className="h-2.5" />
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => toggleExpanded(lab.id)}
                  >
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 mr-1" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 mr-1" />
                    )}
                    View Experiments ({experiments.length})
                  </Button>
                  {isSessionLocked ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled
                      title={access?.lockReason || "Locked outside active laboratory session"}
                    >
                      <Lock className="h-3.5 w-3.5 mr-1" />
                      Open IDE (Locked)
                    </Button>
                  ) : (
                    <Button asChild size="sm" variant="outline">
                      <Link
                        to={
                          experiments[0]?.id
                            ? `/student/compiler?problemId=${experiments[0].id}&labMode=1&subject=${lab.subjectCode}`
                            : "/student/compiler"
                        }
                      >
                        <Terminal className="h-3.5 w-3.5 mr-1" />
                        Open IDE
                      </Link>
                    </Button>
                  )}
                  {rec?.id && canPreview && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={pdfBusyId === rec.id}
                      onClick={() => handlePdf(rec.id, true, fileName)}
                    >
                      <Eye className="h-3.5 w-3.5 mr-1" />
                      Preview Record
                    </Button>
                  )}
                  {rec?.id && eligibleForPdf ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="orange"
                        disabled={pdfBusyId === rec.id}
                        onClick={() => handlePdf(rec.id, false, fileName)}
                      >
                        <Download className="h-3.5 w-3.5 mr-1" />
                        Download Lab Record PDF
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pdfBusyId === rec.id}
                        onClick={() => handlePdf(rec.id, true, certFileName, true)}
                      >
                        <Eye className="h-3.5 w-3.5 mr-1" />
                        View Certificate
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pdfBusyId === rec.id}
                        onClick={() => handlePdf(rec.id, false, certFileName, true)}
                      >
                        <Download className="h-3.5 w-3.5 mr-1" />
                        Download Certificate
                      </Button>
                      {(pdfStatus === "UPDATE_AVAILABLE" || pdfStatus === "FAILED" || pdfState === "GENERATING") && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={retryMutation.isPending || pdfState === "GENERATING"}
                          onClick={() => retryMutation.mutate(rec.id)}
                        >
                          <RefreshCw className={`h-3.5 w-3.5 mr-1 ${pdfState === "GENERATING" ? "animate-spin" : ""}`} />
                          {pdfState === "GENERATING" ? "Generating..." : "Regenerate"}
                        </Button>
                      )}
                    </>
                  ) : (
                    <Button type="button" size="sm" variant="outline" disabled title="All required experiments must be approved by your assigned faculty">
                      <Lock className="h-3.5 w-3.5 mr-1" />
                      Download Final PDF (Faculty Approval Required)
                    </Button>
                  )}
                </div>

                {/* Collapsible Experiments Table */}
                {isExpanded && (
                  <div className="rounded-lg border border-border bg-muted/10 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                      <span>Assigned Laboratory Experiments</span>
                      <span className="text-muted-foreground font-normal">Marks / Status</span>
                    </div>
                    {experiments.length === 0 ? (
                      <p className="text-xs text-muted-foreground py-2">
                        No experiments published by assigned faculty yet.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                        {experiments.map((exp: any) => (
                          <div
                            key={exp.id}
                            className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-2 text-xs"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              {isSessionLocked && (
                                <Lock className="h-3 w-3 text-[#2D493B] dark:text-[#F3EADB] shrink-0" />
                              )}
                              <span className="font-mono text-[11px] font-semibold text-muted-foreground shrink-0">
                                #{exp.experimentNumber}
                              </span>
                              <Link
                                to={`/student/compiler?problemId=${exp.id}&labMode=1&subject=${lab.subjectCode}`}
                                className="truncate font-medium hover:underline text-foreground"
                              >
                                {exp.title}
                              </Link>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {exp.status === "NOT_ATTEMPTED" ? "—" : (exp.awardedMarks ?? 0)}/{exp.maxMarks ?? 10}
                              </span>
                              {renderExperimentBadge(exp.status)}
                              <Button asChild size="sm" variant="ghost" className="h-6 px-2 text-[11px]">
                                <Link to={`/student/compiler?problemId=${exp.id}&labMode=1&subject=${lab.subjectCode}`}>
                                  {isSessionLocked
                                    ? "View (Read-Only)"
                                    : exp.status === "CORRECTIONS_REQUESTED"
                                    ? "Resubmit"
                                    : "Open IDE"}
                                </Link>
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-2 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <UserCheck className="h-3.5 w-3.5" />
                    Official {student.academicYear || "2026-2027"} Allocation
                  </span>
                  <span>{pdfStateMessage}</span>
                </div>
              </div>
            );
          })}
        </div>
        );
      })()}

      {/* Scheduled Sessions */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-4">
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
                  <p className="font-medium">{s.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {s.subject?.name} • {new Date(s.scheduledStartAt).toLocaleString()}
                  </p>
                </div>
                <StatusBadge
                  label={
                    s.status === "ACTIVE" || s.status === "ONGOING"
                      ? "Active"
                      : s.status === "PAUSED"
                      ? "Paused"
                      : s.status === "ENDED"
                      ? "Session Ended"
                      : s.status === "CANCELLED"
                      ? "Cancelled"
                      : s.status === "SCHEDULED"
                      ? "Scheduled"
                      : s.status
                  }
                  variant={
                    s.status === "ACTIVE" || s.status === "ONGOING" || s.status === "LIVE"
                      ? "success"
                      : s.status === "PAUSED"
                      ? "warning"
                      : s.status === "ENDED" || s.status === "CANCELLED"
                      ? "danger"
                      : "neutral"
                  }
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
