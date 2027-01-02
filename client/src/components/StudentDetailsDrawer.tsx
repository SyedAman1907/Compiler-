import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  ExternalLink,
  FlaskConical,
  RefreshCw,
  ShieldAlert,
  Swords,
  Trophy,
  User,
  X,
} from "lucide-react";
import { api } from "@/services/api";
import { getSocket } from "@/services/socket";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";
import { ActivityHeatmap } from "@/components/ActivityHeatmap";

interface StudentDetailsDrawerProps {
  identifier: string | null;
  battleId?: string;
  onClose: () => void;
}

type DrawerTab =
  | "overview"
  | "coding"
  | "laboratories"
  | "marks"
  | "competitions"
  | "attendance";

const TABS: Array<{ id: DrawerTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "coding", label: "Coding & LeetCode" },
  { id: "laboratories", label: "Laboratories" },
  { id: "marks", label: "Internal Marks" },
  { id: "competitions", label: "Battles & Contests" },
  { id: "attendance", label: "Attendance & Violations" },
];

function getInitials(name?: string | null) {
  const parts = String(name || "ST")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatIst(value?: string | null, fallback = "Never") {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return (
    d.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " IST"
  );
}

function formatLangLabel(lang: string) {
  if (lang === "CPP") return "C++";
  if (lang === "PYTHON_ML") return "Python ML";
  if (lang === "JAVASCRIPT") return "JavaScript";
  if (lang === "PYTHON") return "Python 3";
  if (lang === "JAVA") return "Java 21";
  return lang;
}

export function StudentDetailsDrawer({
  identifier,
  battleId,
  onClose,
}: StudentDetailsDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>("overview");
  const queryClient = useQueryClient();

  useEffect(() => {
    setActiveTab("overview");
  }, [identifier]);

  useEffect(() => {
    if (!identifier) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [identifier, onClose]);

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["student-public-details", identifier, battleId],
    queryFn: async () => {
      const res = await api.get(`/portal/students/${encodeURIComponent(identifier!)}/details`, {
        params: battleId ? { battleId } : undefined,
      });
      return res.data?.data;
    },
    enabled: Boolean(identifier),
  });

  // Live refresh on relevant Socket.IO events while drawer is open
  useEffect(() => {
    if (!identifier) return;
    const socket = getSocket();
    if (!socket) return;
    const handleRefresh = () => {
      void refetch();
    };
    const events = [
      "submission:reviewed",
      "submission:accepted",
      "lab-record:updated",
      "violation:created",
      "violation:reviewed",
    ];
    for (const ev of events) socket.on(ev, handleRefresh);
    return () => {
      for (const ev of events) socket.off(ev, handleRefresh);
    };
  }, [identifier, refetch]);

  const refreshLeetCodeMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(
        `/portal/students/${encodeURIComponent(identifier!)}/leetcode-refresh`
      );
      return res.data?.data;
    },
    onSuccess: (payload: any) => {
      if (payload?.details) {
        queryClient.setQueryData(
          ["student-public-details", identifier, battleId],
          payload.details
        );
      } else {
        void refetch();
      }
      if (payload?.syncStatus === "SUCCESS") {
        toast.success("LeetCode profile refreshed successfully");
      } else {
        toast.error(
          payload?.syncError ||
            `LeetCode refresh returned ${payload?.syncStatus || "error"} (previous stats preserved)`
        );
      }
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.error ||
          "Could not refresh LeetCode data. Previous stats were preserved."
      );
    },
  });

  if (!identifier) return null;

  const personal = data?.personal;
  const lc = data?.leetcode;
  const coding = data?.coding;
  const labs: any[] = Array.isArray(data?.laboratories) ? data.laboratories : [];
  const marks: any[] | null = Array.isArray(data?.internalMarks) ? data.internalMarks : null;
  const comp = data?.competitions;
  const attViol = data?.attendanceAndViolations;
  const isStaff = data?.viewerScope === "STAFF";
  const isStaffOrSelf = isStaff || data?.viewerScope === "SELF";

  return (
    <div className="fixed inset-0 z-50 flex justify-end font-['Nunito',sans-serif]">
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className="relative z-10 flex h-full w-full max-w-3xl flex-col border-l border-[#2D493B]/20 bg-[#FAF7F2] text-[#2D493B] shadow-2xl"
        role="dialog"
        aria-label="Student Profile Details"
      >
        {/* Header — explicit warm ivory text on forest green to override global h1-h6 color */}
        <div className="flex items-center justify-between border-b border-[#F3EADB]/15 bg-[#2D493B] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F3EADB]/15">
              <User className="h-4 w-4 text-[#F3EADB]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-['Quicksand',sans-serif] text-base font-bold tracking-tight !text-[#F3EADB] truncate">
                Student Profile Details
              </h2>
              <p className="text-[11px] text-[#F3EADB]/75 truncate">
                {data?.registrationNumber || identifier}
                {personal?.academicYear ? ` • AY ${personal.academicYear}` : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void refetch()}
              className="rounded-md p-1.5 text-[#F3EADB]/80 hover:bg-[#F3EADB]/15 hover:text-[#F3EADB] transition-colors"
              aria-label="Refresh student details"
              title="Refresh live data"
            >
              <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-[#F3EADB]/80 hover:bg-[#F3EADB]/15 hover:text-[#F3EADB] transition-colors"
              aria-label="Close student details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-20 text-sm text-[#2D493B]/70 gap-2">
              <RefreshCw className="h-5 w-5 animate-spin text-[#2D493B]" />
              <span>Loading live student profile...</span>
            </div>
          ) : isError || !data ? (
            <div className="rounded-xl border border-red-300 bg-red-50 p-6 text-center space-y-3">
              <AlertCircle className="h-6 w-6 text-red-600 mx-auto" />
              <p className="text-sm font-semibold text-red-800">Could not load student profile</p>
              <p className="text-xs text-red-700/80">
                {(error as any)?.response?.data?.error || "Please try again."}
              </p>
              <Button size="sm" variant="outline" onClick={() => void refetch()}>
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Retry
              </Button>
            </div>
          ) : (
            <>
              {/* Identity Banner */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-xl border border-[#2D493B]/15 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  {data.profilePhotoUrl ? (
                    <img
                      src={data.profilePhotoUrl}
                      alt={data.fullName}
                      className="h-14 w-14 rounded-full object-cover border-2 border-[#2D493B]"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-[#2D493B] bg-[#F3EADB] font-['Quicksand',sans-serif] text-base font-bold text-[#2D493B]">
                      {getInitials(data.fullName)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="font-['Quicksand',sans-serif] text-lg font-bold leading-tight text-[#2D493B] truncate">
                      {data.fullName}
                    </h3>
                    <p className="text-xs font-mono text-[#2D493B]/70 mt-0.5">
                      {data.registrationNumber} • {personal?.department || data.department} • Year{" "}
                      {personal?.year ?? data.year} Sem {personal?.semester ?? data.semester}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge className="bg-[#2D493B] text-[#F3EADB] hover:bg-[#2D493B]/90 text-[10px]">
                        {personal?.accountStatus || "ACTIVE"}
                      </Badge>
                      {personal?.mlAllocation && (
                        <Badge variant="outline" className="border-[#2D493B]/30 text-[#2D493B] text-[10px]">
                          ML: Sec {personal.mlAllocation.section} (Grp {personal.mlAllocation.group})
                        </Badge>
                      )}
                      {personal?.cnsAllocation && (
                        <Badge variant="outline" className="border-[#FF7F50]/50 text-[#C2410C] text-[10px]">
                          CNS: Sec {personal.cnsAllocation.section} (Grp {personal.cnsAllocation.group})
                        </Badge>
                      )}
                      {!personal?.mlAllocation && !personal?.cnsAllocation && (
                        <Badge variant="outline" className="text-[10px]">
                          Sec {data.section} • Grp {data.group}
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex sm:flex-col items-end justify-between gap-1 shrink-0 text-right border-t sm:border-t-0 pt-2 sm:pt-0 border-[#2D493B]/10">
                  <span className="text-[10px] uppercase tracking-wider text-[#2D493B]/60 font-semibold">
                    Leaderboard Rank
                  </span>
                  <span className="font-['Quicksand',sans-serif] text-xl font-bold text-[#2D493B]">
                    {coding?.overallRank || data.overallRank
                      ? `#${coding?.overallRank || data.overallRank}`
                      : "Unranked"}
                  </span>
                  <span className="text-[10px] text-[#2D493B]/60">
                    Last active: {formatIst(personal?.lastActiveAt, "No activity")}
                  </span>
                </div>
              </div>

              {/* 6 Compact Tabs */}
              <div
                className="flex flex-wrap gap-1.5 border-b border-[#2D493B]/15 pb-2.5"
                role="tablist"
                aria-label="Student Profile Sections"
              >
                {TABS.filter((t) => {
                  if (t.id === "marks" && !isStaffOrSelf) return false;
                  if (t.id === "laboratories" && !isStaffOrSelf) return false;
                  if (t.id === "attendance" && !isStaff) return false;
                  return true;
                }).map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(t.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-[#2D493B] text-[#F3EADB] shadow-sm"
                          : "bg-[#F3EADB]/80 text-[#2D493B]/80 hover:bg-[#F3EADB] hover:text-[#2D493B]"
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: OVERVIEW */}
              {activeTab === "overview" && (
                <div className="space-y-4">
                  {data.currentBattleTeam && (
                    <div className="rounded-xl border border-[#FF7F50]/40 bg-[#FF7F50]/10 p-3.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#C2410C] flex items-center gap-1.5 mb-2">
                        <Swords className="h-3.5 w-3.5" /> Active Battle Status
                      </p>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <MiniBox label="Team" value={`Team ${data.currentBattleTeam}`} />
                        <MiniBox label="Status" value={data.readyStatus ? "Ready" : "Waiting"} />
                        <MiniBox label="Score" value={String(data.currentBattleScore ?? 0)} />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <StatBox
                      icon={<Code2 className="h-3.5 w-3.5 text-[#2D493B]" />}
                      label="Unique Solved"
                      value={String(coding?.uniqueProblemsSolved ?? data.problemsSolved ?? 0)}
                      sub={
                        coding?.totalSubmissions
                          ? `${coding.acceptedSubmissions}/${coding.totalSubmissions} accepted`
                          : "No submissions"
                      }
                    />
                    <StatBox
                      icon={<Trophy className="h-3.5 w-3.5 text-[#FF7F50]" />}
                      label="LeetCode Solved"
                      value={lc?.linked ? String(lc.totalSolved ?? 0) : "Not Linked"}
                      sub={lc?.linked && lc.username ? `@${lc.username}` : "Awaiting link"}
                    />
                    <StatBox
                      icon={<Award className="h-3.5 w-3.5 text-[#2D493B]" />}
                      label="Community Points"
                      value={String(comp?.communityPoints ?? data.communityPoints ?? 0)}
                      sub={`${comp?.forumTopics ?? 0} forum topics`}
                    />
                    <StatBox
                      icon={<ClipboardCheck className="h-3.5 w-3.5 text-[#2D493B]" />}
                      label={isStaff ? "Attendance" : "Battles Won"}
                      value={
                        isStaff
                          ? attViol?.attendance?.attendancePct === null ||
                            attViol?.attendance?.attendancePct === undefined
                            ? "Not Recorded"
                            : `${attViol.attendance.attendancePct}%`
                          : `${comp?.battlesWon ?? data.battlesWon ?? 0}`
                      }
                      sub={
                        isStaff
                          ? `${attViol?.attendance?.recordedSessions ?? 0}/${
                              attViol?.attendance?.scheduledSessions ?? 0
                            } recorded`
                          : `${comp?.winRate ?? data.winPercentage ?? 0}% win rate`
                      }
                    />
                  </div>

                  {/* Personal & Account Details */}
                  <div className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-3">
                    <h4 className="font-['Quicksand',sans-serif] text-xs font-bold uppercase tracking-wider text-[#2D493B]/75">
                      Personal &amp; Academic Details
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                      <InfoRow label="Registration No." value={personal?.registrationNumber || data.registrationNumber} mono />
                      <InfoRow label="Academic Year" value={personal?.academicYear || "2026-2027"} />
                      <InfoRow label="Year / Semester" value={`III/II — Y${personal?.year ?? data.year} Sem ${personal?.semester ?? data.semester}`} />
                      <InfoRow label="Profile Status" value={personal?.profileCompleted ? "Completed" : "Pending Setup"} />
                      {isStaffOrSelf && (
                        <>
                          <InfoRow
                            label="Registered Email"
                            value={
                              personal?.email
                                ? `${personal.email}${personal.emailVerified ? " (Verified)" : ""}`
                                : "Not Provided"
                            }
                            mono={Boolean(personal?.email)}
                          />
                          <InfoRow
                            label="Mobile Number"
                            value={personal?.mobileNumber || "Not Provided"}
                            mono={Boolean(personal?.mobileNumber)}
                          />
                        </>
                      )}
                      {isStaff && (
                        <>
                          <InfoRow
                            label="DOB Credential"
                            value={personal?.dobConfigured ? "Configured" : "Pending"}
                          />
                          <InfoRow
                            label="Account Status"
                            value={personal?.accountStatus || "ACTIVE"}
                          />
                        </>
                      )}
                    </div>
                  </div>

                  {/* Subject-Specific Faculty Allocations */}
                  {labs.length > 0 && (
                    <div className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-2.5">
                      <h4 className="font-['Quicksand',sans-serif] text-xs font-bold uppercase tracking-wider text-[#2D493B]/75">
                        Subject-Specific Laboratory Allocations
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {labs.map((lab) => (
                          <div
                            key={lab.allocationId}
                            className="rounded-lg border border-[#2D493B]/15 bg-[#F3EADB]/35 p-3 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#2D493B]">
                                {lab.subjectCode} Lab
                              </span>
                              <Badge variant="outline" className="text-[10px] border-[#2D493B]/30">
                                Sec {lab.section} • Grp {lab.group}
                              </Badge>
                            </div>
                            <p className="text-[#2D493B]/80 font-medium">{lab.facultyName}</p>
                            <p className="text-[11px] text-[#2D493B]/65">
                              {lab.assignedExperiments === 0
                                ? "No experiments published"
                                : `${lab.acceptedExperiments}/${lab.assignedExperiments} completed (${lab.completionPct}%)`}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {isStaff && attViol && attViol.pendingReviews > 0 && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex items-center gap-2.5 text-xs text-amber-900">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                      <span>
                        <strong>{attViol.pendingReviews}</strong> pending anti-cheating violation
                        review{attViol.pendingReviews > 1 ? "s" : ""}. Open the{" "}
                        <button
                          type="button"
                          onClick={() => setActiveTab("attendance")}
                          className="underline font-semibold"
                        >
                          Attendance &amp; Violations
                        </button>{" "}
                        tab to inspect.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: CODING & LEETCODE */}
              {activeTab === "coding" && (
                <div className="space-y-4">
                  {/* LeetCode Card */}
                  <div className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="font-['Quicksand',sans-serif] text-sm font-bold text-[#2D493B] flex items-center gap-2">
                          LeetCode Integration
                          {lc?.linked ? (
                            <Badge className="bg-emerald-700 text-white text-[10px]">
                              {lc.verified ? "Verified" : "Linked"}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px]">
                              Not Linked
                            </Badge>
                          )}
                        </h4>
                        {lc?.linked && lc.username ? (
                          <a
                            href={lc.profileUrl || `https://leetcode.com/u/${lc.username}/`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-mono text-[#C2410C] hover:underline mt-0.5"
                          >
                            @{lc.username}
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <p className="text-xs text-[#2D493B]/60 mt-0.5">
                            Student has not linked a LeetCode username yet.
                          </p>
                        )}
                      </div>
                      {isStaffOrSelf && lc?.linked && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={refreshLeetCodeMutation.isPending}
                          onClick={() => refreshLeetCodeMutation.mutate()}
                          className="border-[#2D493B]/30 text-[#2D493B] hover:bg-[#F3EADB]"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 mr-1.5 ${
                              refreshLeetCodeMutation.isPending ? "animate-spin" : ""
                            }`}
                          />
                          Refresh LeetCode Data
                        </Button>
                      )}
                    </div>

                    {lc?.linked ? (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          <MiniBox label="Total Solved" value={String(lc.totalSolved ?? 0)} />
                          <MiniBox label="Easy" value={String(lc.easySolved ?? 0)} tone="emerald" />
                          <MiniBox label="Medium" value={String(lc.mediumSolved ?? 0)} tone="amber" />
                          <MiniBox label="Hard" value={String(lc.hardSolved ?? 0)} tone="red" />
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs pt-1">
                          <InfoRow
                            label="Global Ranking"
                            value={lc.globalRanking ? `#${lc.globalRanking.toLocaleString()}` : "Not Available"}
                          />
                          <InfoRow
                            label="Contest Rating"
                            value={lc.contestRating ? String(Math.round(lc.contestRating)) : "Not Available"}
                          />
                          <InfoRow
                            label="Last Sync"
                            value={
                              lc.lastSyncedAt
                                ? `${formatIst(lc.lastSyncedAt)} (${lc.lastSyncStatus})`
                                : "Not Synced Yet"
                            }
                          />
                        </div>
                        {lc.lastSyncError && (
                          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                            Last sync notice: {lc.lastSyncError} (previous valid stats retained)
                          </div>
                        )}
                      </>
                    ) : null}
                  </div>

                  {/* Platform Coding Statistics */}
                  <div className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-3">
                    <h4 className="font-['Quicksand',sans-serif] text-sm font-bold text-[#2D493B]">
                      RGMCSE Platform Coding Statistics
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <MiniBox label="Unique Solved" value={String(coding?.uniqueProblemsSolved ?? 0)} />
                      <MiniBox label="Total Submissions" value={String(coding?.totalSubmissions ?? 0)} />
                      <MiniBox label="Accepted" value={String(coding?.acceptedSubmissions ?? 0)} tone="emerald" />
                      <MiniBox label="Failed" value={String(coding?.failedSubmissions ?? 0)} tone="red" />
                      <MiniBox
                        label="Acceptance Rate"
                        value={
                          coding?.acceptanceRate !== null && coding?.acceptanceRate !== undefined
                            ? `${coding.acceptanceRate}%`
                            : "N/A"
                        }
                      />
                      <MiniBox label="Current Streak" value={`${coding?.currentStreak ?? 0}d`} />
                      <MiniBox label="Longest Streak" value={`${coding?.longestStreak ?? 0}d`} />
                      <MiniBox label="Active Coding Days" value={String(coding?.activeCodingDays ?? 0)} />
                    </div>
                    <p className="text-[11px] text-[#2D493B]/70">
                      Most used language:{" "}
                      <strong>
                        {coding?.mostUsedLanguage
                          ? formatLangLabel(coding.mostUsedLanguage)
                          : "No submissions yet"}
                      </strong>
                    </p>
                  </div>

                  {/* Language-wise Breakdown */}
                  <div className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-2.5">
                    <h4 className="font-['Quicksand',sans-serif] text-sm font-bold text-[#2D493B]">
                      Language-Wise Breakdown
                    </h4>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-[#2D493B]/15 text-left text-[#2D493B]/70">
                            <th className="py-2 pr-3 font-semibold">Language</th>
                            <th className="py-2 px-3 font-semibold text-right">Submissions</th>
                            <th className="py-2 px-3 font-semibold text-right">Accepted</th>
                            <th className="py-2 px-3 font-semibold text-right">Unique Solved</th>
                            <th className="py-2 pl-3 font-semibold text-right">Acceptance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(coding?.languages || []).map((row: any) => (
                            <tr
                              key={row.language}
                              className="border-b border-[#2D493B]/10 last:border-0"
                            >
                              <td className="py-2 pr-3 font-semibold text-[#2D493B]">
                                {formatLangLabel(row.language)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono">{row.submissions}</td>
                              <td className="py-2 px-3 text-right font-mono">{row.acceptedSubmissions}</td>
                              <td className="py-2 px-3 text-right font-mono font-bold">
                                {row.uniqueSolved}
                              </td>
                              <td className="py-2 pl-3 text-right font-mono">
                                {row.acceptanceRate !== null ? `${row.acceptanceRate}%` : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Reusable Calendar Activity Tracker (permission-checked server-side) */}
                  {isStaff && data.registrationNumber && (
                    <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-950 p-4">
                      <ActivityHeatmap
                        connected
                        identifier={data.registrationNumber}
                        isStaffView
                        compact
                        defaultView="quarter"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: LABORATORIES */}
              {activeTab === "laboratories" && (
                <div className="space-y-3">
                  {labs.length === 0 ? (
                    <div className="rounded-xl border border-[#2D493B]/15 bg-white p-8 text-center text-xs text-[#2D493B]/70">
                      No active laboratory allocations found for this student.
                    </div>
                  ) : (
                    labs.map((lab) => (
                      <div
                        key={lab.allocationId}
                        className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#2D493B]/10 pb-2.5">
                          <div>
                            <h4 className="font-['Quicksand',sans-serif] text-sm font-bold text-[#2D493B] flex items-center gap-1.5">
                              <FlaskConical className="h-4 w-4 text-[#FF7F50]" />
                              {lab.subjectCode} — {lab.subjectName}
                            </h4>
                            <p className="text-xs text-[#2D493B]/75 mt-0.5">
                              Faculty: <strong>{lab.facultyName}</strong> • Section{" "}
                              <strong>{lab.section}</strong> • Group <strong>{lab.group}</strong>
                            </p>
                          </div>
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${
                              lab.labRecordEligibility === "ELIGIBLE"
                                ? "border-emerald-500 text-emerald-800 bg-emerald-50"
                                : "border-[#2D493B]/25 text-[#2D493B]/75"
                            }`}
                          >
                            {lab.labRecordEligibility === "NO_EXPERIMENTS"
                              ? "No Experiments Assigned"
                              : lab.labRecordEligibility === "ELIGIBLE"
                              ? "Record Eligible"
                              : "Record Pending"}
                          </Badge>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          <MiniBox label="Assigned" value={String(lab.assignedExperiments)} />
                          <MiniBox label="Attempted" value={String(lab.attemptedExperiments)} />
                          <MiniBox label="Accepted" value={String(lab.acceptedExperiments)} tone="emerald" />
                          <MiniBox
                            label="Completion"
                            value={
                              lab.completionPct !== null ? `${lab.completionPct}%` : "Not Available"
                            }
                          />
                          <MiniBox label="Faculty Approved" value={String(lab.approvedExperiments)} tone="emerald" />
                          <MiniBox label="Pending Reviews" value={String(lab.pendingReviews)} tone="amber" />
                          <MiniBox label="Rejected" value={String(lab.rejectedExperiments)} tone="red" />
                          <MiniBox
                            label="Attendance"
                            value={
                              lab.attendancePct !== null ? `${lab.attendancePct}%` : "Not Recorded"
                            }
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 text-[#2D493B]/80">
                          <span>
                            Automated Marks:{" "}
                            <strong>
                              {lab.obtainedMarks !== null
                                ? `${lab.obtainedMarks} / ${lab.maxMarks}`
                                : lab.maxMarks > 0
                                ? `Not Evaluated (Max ${lab.maxMarks})`
                                : "—"}
                            </strong>
                          </span>
                          <span>
                            Faculty Awarded:{" "}
                            <strong>
                              {lab.facultyAwardedMarks !== null
                                ? `${lab.facultyAwardedMarks} / ${lab.maxMarks}`
                                : "Not Entered"}
                            </strong>
                          </span>
                          <span>
                            PDF Status: <strong>{lab.pdfStatus || "Not Generated"}</strong>
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 4: INTERNAL MARKS */}
              {activeTab === "marks" && (
                <div className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-['Quicksand',sans-serif] text-sm font-bold text-[#2D493B]">
                      Internal Assessment Marks
                    </h4>
                    <span className="text-[11px] text-[#2D493B]/60">
                      Missing marks shown as Not Entered (never 0)
                    </span>
                  </div>
                  {!marks || marks.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[#2D493B]/65">
                      No internal assessment marks entered yet for this student.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-[#2D493B]/15 text-left text-[#2D493B]/70">
                            <th className="py-2 pr-3 font-semibold">Subject / Assessment</th>
                            <th className="py-2 px-2 font-semibold text-right">C1</th>
                            <th className="py-2 px-2 font-semibold text-right">C2</th>
                            <th className="py-2 px-2 font-semibold text-right">C3</th>
                            <th className="py-2 px-2 font-semibold text-right">Total</th>
                            <th className="py-2 pl-2 font-semibold text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {marks.map((m) => (
                            <tr
                              key={m.assessmentId}
                              className="border-b border-[#2D493B]/10 last:border-0"
                            >
                              <td className="py-2.5 pr-3">
                                <div className="font-semibold text-[#2D493B]">
                                  {m.subjectCode} — {m.title}
                                </div>
                                <div className="text-[10px] text-[#2D493B]/60">
                                  {m.criteria1Name} ({m.criteria1Max}) / {m.criteria2Name} ({m.criteria2Max}) /{" "}
                                  {m.criteria3Name} ({m.criteria3Max})
                                </div>
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono">
                                {m.criteria1 !== null && m.criteria1 !== undefined
                                  ? m.criteria1
                                  : "Not Entered"}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono">
                                {m.criteria2 !== null && m.criteria2 !== undefined
                                  ? m.criteria2
                                  : "Not Entered"}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono">
                                {m.criteria3 !== null && m.criteria3 !== undefined
                                  ? m.criteria3
                                  : "Not Entered"}
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono font-bold">
                                {m.totalMarks !== null && m.totalMarks !== undefined
                                  ? `${m.totalMarks}/${m.maxTotal}`
                                  : "Not Entered"}
                              </td>
                              <td className="py-2.5 pl-2 text-right">
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${
                                    m.status === "PUBLISHED"
                                      ? "border-emerald-500 text-emerald-800 bg-emerald-50"
                                      : "border-amber-400 text-amber-800 bg-amber-50"
                                  }`}
                                >
                                  {m.status}
                                </Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 5: BATTLES & CONTESTS */}
              {activeTab === "competitions" && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-3">
                    <h4 className="font-['Quicksand',sans-serif] text-sm font-bold text-[#2D493B] flex items-center gap-1.5">
                      <Swords className="h-4 w-4 text-[#FF7F50]" />
                      Coding Battles
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                      <MiniBox label="Played" value={String(comp?.battlesPlayed ?? 0)} />
                      <MiniBox label="Won" value={String(comp?.battlesWon ?? 0)} tone="emerald" />
                      <MiniBox label="Lost" value={String(comp?.battlesLost ?? 0)} tone="red" />
                      <MiniBox label="Drawn" value={String(comp?.battlesDrawn ?? 0)} />
                      <MiniBox label="Win Rate" value={`${comp?.winRate ?? 0}%`} />
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-3">
                    <h4 className="font-['Quicksand',sans-serif] text-sm font-bold text-[#2D493B] flex items-center gap-1.5">
                      <Trophy className="h-4 w-4 text-[#FF7F50]" />
                      Contests &amp; Community
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <MiniBox label="Contests Joined" value={String(comp?.contestsParticipated ?? 0)} />
                      <MiniBox label="Completed" value={String(comp?.contestsCompleted ?? 0)} />
                      <MiniBox
                        label="Best Rank"
                        value={comp?.bestContestRank ? `#${comp.bestContestRank}` : "Unranked"}
                      />
                      <MiniBox label="Contest Points" value={String(comp?.contestPoints ?? 0)} />
                      <MiniBox label="Community Points" value={String(comp?.communityPoints ?? 0)} />
                      <MiniBox label="Forum Topics" value={String(comp?.forumTopics ?? 0)} />
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 6: ATTENDANCE & VIOLATIONS (STAFF ONLY) */}
              {activeTab === "attendance" && isStaff && attViol && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-3">
                    <h4 className="font-['Quicksand',sans-serif] text-sm font-bold text-[#2D493B]">
                      Laboratory Attendance Summary
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <MiniBox
                        label="Scheduled Sessions"
                        value={String(attViol.attendance.scheduledSessions)}
                      />
                      <MiniBox
                        label="Recorded Sessions"
                        value={String(attViol.attendance.recordedSessions)}
                      />
                      <MiniBox
                        label="Not Recorded"
                        value={String(attViol.attendance.notRecorded)}
                      />
                      <MiniBox
                        label="Attendance %"
                        value={
                          attViol.attendance.attendancePct !== null
                            ? `${attViol.attendance.attendancePct}%`
                            : "Not Recorded"
                        }
                      />
                      <MiniBox label="Present" value={String(attViol.attendance.present)} tone="emerald" />
                      <MiniBox label="Absent" value={String(attViol.attendance.absent)} tone="red" />
                      <MiniBox label="Late" value={String(attViol.attendance.late)} tone="amber" />
                      <MiniBox label="Excused" value={String(attViol.attendance.excused)} />
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#2D493B]/15 bg-white p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-['Quicksand',sans-serif] text-sm font-bold text-[#2D493B] flex items-center gap-1.5">
                        <ShieldAlert className="h-4 w-4 text-[#FF7F50]" />
                        Anti-Cheating Violations &amp; Suspensions
                      </h4>
                      {attViol.accountSuspended ? (
                        <Badge className="bg-red-600 text-white text-[10px]">Account Suspended</Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] border-emerald-500 text-emerald-800">
                          <CheckCircle2 className="h-3 w-3 mr-1" /> Standing Clear
                        </Badge>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <MiniBox label="Total Violations" value={String(attViol.totalViolations)} />
                      <MiniBox label="Pending Reviews" value={String(attViol.pendingReviews)} tone="amber" />
                      <MiniBox label="Approved" value={String(attViol.approvedViolations)} tone="red" />
                      <MiniBox label="Denied" value={String(attViol.deniedViolations)} tone="emerald" />
                    </div>

                    {attViol.accountSuspended && (
                      <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-900">
                        <strong>Suspension Reason:</strong>{" "}
                        {attViol.accountSuspensionReason || "Violation policy enforcement"}
                        {attViol.accountSuspendedAt
                          ? ` • Since ${formatIst(attViol.accountSuspendedAt)}`
                          : ""}
                      </div>
                    )}

                    {attViol.recentViolations.length === 0 ? (
                      <p className="text-xs text-[#2D493B]/65 py-4 text-center">
                        No violation events recorded for this student.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {attViol.recentViolations.map((v: any) => (
                          <div
                            key={v.id}
                            className="rounded-lg border border-[#2D493B]/10 bg-[#FAF7F2] px-3 py-2 text-xs flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-[#2D493B]">
                                {String(v.type).replace(/_/g, " ")}
                              </div>
                              <div className="text-[11px] text-[#2D493B]/70">
                                {v.description || "Proctoring event"} • {formatIst(v.timestamp)}
                              </div>
                              {v.reviewNotes && (
                                <div className="text-[11px] text-[#2D493B]/60 italic mt-0.5">
                                  Note: {v.reviewNotes}
                                </div>
                              )}
                            </div>
                            <Badge variant="outline" className="shrink-0 text-[10px]">
                              {v.reviewStatus}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-[#2D493B]/15 bg-white px-5 py-3 flex items-center justify-between">
          <span className="text-[11px] text-[#2D493B]/60">
            Live database-driven profile • Press Esc to close
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            className="border-[#2D493B]/30 text-[#2D493B] hover:bg-[#F3EADB]"
          >
            Close
          </Button>
        </div>
      </aside>
    </div>
  );
}

function StatBox({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="rounded-xl border border-[#2D493B]/15 bg-white p-3 space-y-0.5 shadow-sm">
      <div className="flex items-center gap-1.5 text-[11px] text-[#2D493B]/70 font-medium">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <p className="font-['Quicksand',sans-serif] text-lg font-bold text-[#2D493B] truncate">
        {value}
      </p>
      {sub && <p className="text-[10px] text-[#2D493B]/60 truncate">{sub}</p>}
    </div>
  );
}

function MiniBox({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "emerald" | "amber" | "red";
}) {
  const toneClass =
    tone === "emerald"
      ? "text-emerald-800"
      : tone === "amber"
      ? "text-amber-800"
      : tone === "red"
      ? "text-red-700"
      : "text-[#2D493B]";
  return (
    <div className="rounded-lg border border-[#2D493B]/10 bg-[#FAF7F2] px-2.5 py-2 text-center">
      <span className="block text-[10px] text-[#2D493B]/65 font-medium truncate">{label}</span>
      <span className={`font-['Quicksand',sans-serif] text-sm font-bold ${toneClass}`}>
        {value}
      </span>
    </div>
  );
}

function InfoRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-[#2D493B]/10 pb-1 last:border-0">
      <span className="text-[#2D493B]/65 shrink-0">{label}</span>
      <span className={`text-right font-semibold text-[#2D493B] break-all ${mono ? "font-mono" : ""}`}>
        {value}
      </span>
    </div>
  );
}
