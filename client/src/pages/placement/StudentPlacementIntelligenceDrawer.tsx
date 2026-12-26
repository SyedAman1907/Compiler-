import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Download,
  ExternalLink,
  FlaskConical,
  RefreshCw,
  Target,
  TrendingUp,
  Trophy,
  User,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";

interface Props {
  registrationNumber: string | null;
  isHod?: boolean;
  onClose: () => void;
}

function fmt(val: number | null | undefined, suffix = "", fallback = "Not Available") {
  if (val === null || val === undefined || !Number.isFinite(val)) return fallback;
  return `${val}${suffix}`;
}

export function StudentPlacementIntelligenceDrawer({ registrationNumber, isHod, onClose }: Props) {
  const [trainingGroup, setTrainingGroup] = useState("");
  const [weeklyTarget, setWeeklyTarget] = useState(3);
  const [planNotes, setPlanNotes] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [showCalc, setShowCalc] = useState(false);

  useEffect(() => {
    if (!registrationNumber) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [registrationNumber, onClose]);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["placement-student-intel", registrationNumber],
    queryFn: async () => {
      const res = await api.get(
        `/placement-leaderboard/students/${encodeURIComponent(registrationNumber!)}`
      );
      return res.data?.data;
    },
    enabled: Boolean(registrationNumber),
  });

  const planMutation = useMutation({
    mutationFn: async () => {
      await api.post("/placement-leaderboard/training-plans", {
        registrationNumber,
        trainingGroup: trainingGroup || undefined,
        weeklyTarget,
        notes: planNotes || undefined,
      });
    },
    onSuccess: () => {
      toast.success("Training plan assigned");
      setPlanNotes("");
      void refetch();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to save training plan");
    },
  });

  async function downloadPdf() {
    if (!registrationNumber) return;
    try {
      setDownloading(true);
      const res = await api.get(
        `/placement-leaderboard/students/${encodeURIComponent(registrationNumber)}/report.pdf`,
        { responseType: "blob" }
      );
      const url = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `RGMCSE_Placement_${registrationNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to download PDF report");
    } finally {
      setDownloading(false);
    }
  }

  if (!registrationNumber) return null;
  const s = data?.student;
  const history: any[] = Array.isArray(data?.history) ? data.history : [];
  const labCompareData = s
    ? Object.values(s.subjects || {})
        .filter((sm: any) => (sm.assignedExperiments ?? 0) > 0 || (sm.acceptedExperiments ?? 0) > 0)
        .map((sm: any) => ({
          subject: sm.subjectCode,
          Assigned: sm.assignedExperiments ?? 0,
          Solved: sm.acceptedExperiments ?? 0,
          Approved: sm.approvedExperiments ?? 0,
          Pending: sm.pendingReviews ?? 0,
        }))
    : [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end font-['Nunito',sans-serif]">
      <div className="fixed inset-0 bg-black/45 backdrop-blur-[1px]" onClick={onClose} />
      <aside
        role="dialog"
        aria-label="Student Performance Intelligence"
        className="relative z-10 flex h-full w-full max-w-4xl flex-col border-l border-[#2D493B]/20 bg-[#FAF7F2] dark:bg-zinc-950 text-[#2D493B] dark:text-[#F3EADB] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#F3EADB]/15 bg-[#2D493B] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F3EADB]/15">
              <User className="h-4 w-4 text-[#F3EADB]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-['Quicksand',sans-serif] text-base font-bold !text-[#F3EADB] truncate">
                Student Performance Intelligence
              </h2>
              <p className="text-[11px] text-[#F3EADB]/75 truncate">
                {registrationNumber}
                {data?.policy?.version ? ` • Policy v${data.policy.version}` : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {s && (
              <Button
                size="sm"
                variant="outline"
                disabled={downloading}
                onClick={downloadPdf}
                className="h-8 border-[#F3EADB]/30 bg-transparent text-[#F3EADB] hover:bg-[#F3EADB]/15 hover:text-[#F3EADB] text-xs"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                {downloading ? "Generating..." : "PDF Report"}
              </Button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close intelligence panel"
              className="rounded-md p-1.5 text-[#F3EADB]/80 hover:bg-[#F3EADB]/15 hover:text-[#F3EADB]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-20 gap-2 text-sm text-[#2D493B]/70 dark:text-[#F3EADB]/70">
              <RefreshCw className="h-5 w-5 animate-spin" />
              Loading placement intelligence...
            </div>
          ) : isError || !s ? (
            <div className="rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/30 p-6 text-center space-y-2">
              <AlertCircle className="h-6 w-6 text-red-600 mx-auto" />
              <p className="text-sm font-semibold text-red-800 dark:text-red-300">
                {(error as any)?.response?.data?.error || "Unable to load student intelligence"}
              </p>
              <Button size="sm" variant="outline" onClick={() => void refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <>
              {/* Identity & Readiness Banner */}
              <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-['Quicksand',sans-serif] text-lg font-bold text-[#2D493B] dark:text-[#F3EADB]">
                    {s.fullName}
                  </h3>
                  <p className="text-xs font-mono opacity-75">
                    {s.registrationNumber} • {s.department} • Y{s.year}/S{s.semester} • AY {s.academicYear}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
                    {s.ml && (
                      <Badge variant="outline" className="border-[#2D493B]/30">
                        ML: Sec {s.ml.section} • {s.ml.facultyName}
                      </Badge>
                    )}
                    {s.cns && (
                      <Badge variant="outline" className="border-[#FF7F50]/50">
                        CNS: Sec {s.cns.section} • {s.cns.facultyName}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="text-right max-w-[260px]">
                  <div className="text-[10px] uppercase tracking-wider opacity-60 font-semibold">
                    Placement Readiness
                  </div>
                  <div className="font-['Quicksand',sans-serif] text-2xl font-bold text-[#2D493B] dark:text-[#FF7F50]">
                    {s.readinessScore !== null ? s.readinessScore : "Not Assessed"}
                  </div>
                  <Badge className={`mt-1 text-[10px] whitespace-normal text-right ${s.readinessScore !== null ? "bg-[#FF7F50] text-white hover:bg-[#FF7F50]/90" : "bg-zinc-200 dark:bg-zinc-700 text-[#2D493B] dark:text-[#F3EADB] hover:bg-zinc-200"}`}>
                    {s.readinessCategory}
                  </Badge>
                  {s.readinessInsufficientReason && (
                    <p className="text-[10px] opacity-65 mt-1">{s.readinessInsufficientReason}</p>
                  )}
                </div>
              </div>

              {/* Key Ranking Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <Kpi
                  title="Absolute Rank"
                  value={s.absoluteRank ? `#${s.absoluteRank}` : "UNRANKED"}
                  sub={
                    s.absolutePercentile !== null
                      ? `${s.absolutePercentile}% ile (${s.absoluteRankedPopulation ?? 0} ranked)`
                      : s.absoluteRank
                      ? `1 ranked (need ≥2 for %ile)`
                      : "No evaluated activity"
                  }
                />
                <Kpi title="Absolute Score" value={fmt(s.absoluteScore, "", "N/A")} sub={s.isProvisional ? "Provisional" : "Evaluated"} />
                <Kpi
                  title="ML Relative"
                  value={s.ml?.relativeRank ? `${s.ml.relativeRank}/${s.ml.cohortSize}` : "UNRANKED"}
                  sub={s.ml?.relativeScore !== null && s.ml?.relativeScore !== undefined ? `Score: ${s.ml.relativeScore} (${s.ml.rankedCohortSize ?? 0} ranked)` : "No evaluated ML activity"}
                />
                <Kpi
                  title="CNS Relative"
                  value={s.cns?.relativeRank ? `${s.cns.relativeRank}/${s.cns.cohortSize}` : "UNRANKED"}
                  sub={s.cns?.relativeScore !== null && s.cns?.relativeScore !== undefined ? `Score: ${s.cns.relativeScore} (${s.cns.rankedCohortSize ?? 0} ranked)` : "No evaluated CNS activity"}
                />
                <Kpi title="Consistency / Speed" value={s.consistencyRank ? `#${s.consistencyRank}` : "UNRANKED"} sub={`Speed: ${s.efficiencyRank ? `#${s.efficiencyRank}` : "N/A"}`} />
              </div>

              {/* Coding & External LeetCode */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-4 space-y-2 text-xs">
                  <h4 className="font-['Quicksand',sans-serif] text-sm font-bold flex items-center gap-1.5">
                    <Trophy className="h-4 w-4 text-[#FF7F50]" /> Coding Performance
                  </h4>
                  <Row k="Unique Problems Solved" v={`${s.uniqueProblemsSolved} (Lab: ${s.labExperimentsSolved}, Practice: ${s.practiceProblemsSolved})`} />
                  <Row k="Difficulty Breakdown" v={`Easy ${s.difficultyCounts.easy} • Med ${s.difficultyCounts.medium} • Hard ${s.difficultyCounts.hard}`} />
                  <Row k="First Attempt Accuracy" v={fmt(s.firstAttemptAccuracy, "%", "N/A")} />
                  <Row k="Avg Active Solving Time" v={fmt(s.avgActiveSolvingMinutes, " min")} />
                  <Row k="Active Days / Streaks" v={`${s.activeCodingDays} days (${s.dailyStreakCurrent}d cur / ${s.dailyStreakLongest}d best)`} />
                  <Row k="Evaluation Coverage" v={`${s.evaluationCoveragePct}%`} />
                </div>

                <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <h4 className="font-['Quicksand',sans-serif] text-sm font-bold">
                      External LeetCode (Display Only)
                    </h4>
                    <Badge variant="outline" className="text-[10px]">
                      {s.leetcode.linked ? (s.leetcode.verified ? "Verified" : "Linked") : "Not Linked"}
                    </Badge>
                  </div>
                  {s.leetcode.linked ? (
                    <>
                      <a
                        href={`https://leetcode.com/u/${s.leetcode.username}/`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[#FF7F50] hover:underline"
                      >
                        @{s.leetcode.username} <ExternalLink className="h-3 w-3" />
                      </a>
                      <Row k="Total Solved" v={String(s.leetcode.totalSolved)} />
                      <Row k="Easy / Medium / Hard" v={`${s.leetcode.easySolved} / ${s.leetcode.mediumSolved} / ${s.leetcode.hardSolved}`} />
                      <Row k="Last Sync Status" v={s.leetcode.lastSyncStatus} />
                      <p className="text-[10px] opacity-60 pt-1">
                        Unverified external profiles are excluded from official placement scoring.
                      </p>
                    </>
                  ) : (
                    <p className="opacity-65 py-4">Student has not linked a LeetCode username yet.</p>
                  )}
                </div>
              </div>

              {/* Charts: Lab Comparison & Weekly Growth */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-4">
                  <h4 className="font-['Quicksand',sans-serif] text-xs font-bold uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <FlaskConical className="h-3.5 w-3.5 text-[#FF7F50]" /> Laboratory Comparison
                  </h4>
                  {labCompareData.length === 0 ? (
                    <p className="text-xs opacity-60 py-10 text-center">
                      No published laboratory experiments or evaluated submissions yet. Missing data is not drawn as zero.
                    </p>
                  ) : (
                    <ResponsiveContainer width="100%" height={200}>
                      <BarChart data={labCompareData}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                        <XAxis dataKey="subject" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 10 }} />
                        <Bar dataKey="Assigned" fill="#8B6F4E" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Solved" fill="#2D493B" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Approved" fill="#087F5B" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Pending" fill="#FF7F50" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>

                <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-4">
                  <h4 className="font-['Quicksand',sans-serif] text-xs font-bold uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <TrendingUp className="h-3.5 w-3.5 text-[#FF7F50]" /> Historical Growth
                  </h4>
                  {history.length < 2 ? (
                    <p className="text-xs opacity-60 py-10 text-center">
                      Insufficient historical snapshots yet. Capture weekly snapshots to plot growth trends.
                    </p>
                  ) : (
                    <ResponsiveContainer width="100%" height={190}>
                      <LineChart data={history}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                        <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="absoluteScore" stroke="#2D493B" strokeWidth={2} name="Absolute Score" />
                        <Line type="monotone" dataKey="readinessScore" stroke="#FF7F50" strokeWidth={2} name="Readiness" />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              {/* Readiness Parameter Contributions */}
              <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-['Quicksand',sans-serif] text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                    <Target className="h-3.5 w-3.5 text-[#FF7F50]" /> Placement Readiness &amp; Score Transparency
                  </h4>
                  <Button size="sm" variant="outline" onClick={() => setShowCalc((v) => !v)} className="h-7 text-[11px]">
                    {showCalc ? "Hide Score Calculation" : "View Score Calculation"}
                  </Button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  {Object.entries(s.readinessContributions || {}).map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-[#F3EADB]/50 dark:bg-zinc-800 p-2 text-center">
                      <div className="uppercase text-[10px] opacity-65">{k}</div>
                      <div className="font-bold font-mono">{v !== null && v !== undefined ? String(v) : "N/A"}</div>
                    </div>
                  ))}
                </div>
                {showCalc && s.scoreCalculation && (
                  <div className="rounded-lg border border-[#2D493B]/15 bg-[#FAF7F2] dark:bg-zinc-800/70 p-3 space-y-2 text-[11px]">
                    <div className="font-mono font-semibold">{s.scoreCalculation.formula}</div>
                    <div className="grid grid-cols-2 gap-1 opacity-80">
                      <div>Data source: <strong>{s.scoreCalculation.dataSource}</strong></div>
                      <div>Policy version: <strong>v{s.scoreCalculation.policyVersion}</strong></div>
                      <div>Ranked population: <strong>{s.absoluteRankedPopulation ?? 0}</strong></div>
                      <div>Evaluation coverage: <strong>{s.evaluationCoveragePct}%</strong></div>
                      <div className="col-span-2">Last calculated: <strong>{new Date(s.scoreCalculation.lastCalculatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</strong></div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-[11px] font-mono">
                        <thead>
                          <tr className="border-b border-[#2D493B]/15 text-left opacity-70">
                            <th className="py-1 pr-2">Metric</th>
                            <th className="py-1 px-2 text-right">Value</th>
                            <th className="py-1 px-2 text-right">Cfg W%</th>
                            <th className="py-1 px-2 text-right">Eff W%</th>
                            <th className="py-1 pl-2 text-right">Contribution</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(s.scoreCalculation.absoluteComponents || []).map((c: any) => (
                            <tr key={c.key} className="border-b border-[#2D493B]/10 last:border-0">
                              <td className="py-1 pr-2">{c.label}</td>
                              <td className="py-1 px-2 text-right">{c.value ?? "N/A"}</td>
                              <td className="py-1 px-2 text-right">{c.configuredWeight}%</td>
                              <td className="py-1 px-2 text-right">{c.effectiveWeight !== null ? `${c.effectiveWeight}%` : "—"}</td>
                              <td className="py-1 pl-2 text-right font-bold">{c.contribution ?? "N/A"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {s.scoreCalculation.missingMetrics?.length > 0 && (
                      <div className="text-amber-800 dark:text-amber-300">
                        Missing metrics: {s.scoreCalculation.missingMetrics.join(", ")}
                      </div>
                    )}
                  </div>
                )}
                <p className="text-[10px] opacity-60">
                  Category recommendations are training guidance only, never placement rejections.
                </p>
              </div>

              {/* Recommendations & HOD Training Assignment */}
              <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-4 space-y-3">
                <h4 className="font-['Quicksand',sans-serif] text-xs font-bold uppercase tracking-wider">
                  Explainable Training Recommendations
                </h4>
                {s.recommendations.length === 0 ? (
                  <p className="text-xs opacity-65">No immediate skill gaps flagged from available data.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs list-disc pl-4">
                    {s.recommendations.map((rec: string, i: number) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ul>
                )}

                {isHod && (
                  <div className="border-t border-[#2D493B]/10 pt-3 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                    <div>
                      <label className="text-[10px] font-semibold block mb-1">Training Group</label>
                      <Input
                        value={trainingGroup}
                        onChange={(e) => setTrainingGroup(e.target.value)}
                        placeholder="e.g. DSA Batch A"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold block mb-1">Weekly Target</label>
                      <Input
                        type="number"
                        min={1}
                        max={20}
                        value={weeklyTarget}
                        onChange={(e) => setWeeklyTarget(Number(e.target.value) || 3)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold block mb-1">Notes</label>
                      <Input
                        value={planNotes}
                        onChange={(e) => setPlanNotes(e.target.value)}
                        placeholder="Focus topics..."
                        className="h-8 text-xs"
                      />
                    </div>
                    <Button
                      size="sm"
                      disabled={planMutation.isPending}
                      onClick={() => planMutation.mutate()}
                      className="h-8 bg-[#2D493B] text-[#F3EADB] hover:bg-[#2D493B]/90 text-xs"
                    >
                      Assign Plan
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function Kpi({ title, value, sub }: { title: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-3 text-center">
      <div className="text-[10px] uppercase tracking-wider opacity-60 font-semibold truncate">{title}</div>
      <div className="font-['Quicksand',sans-serif] text-base font-bold mt-0.5 truncate">{value}</div>
      <div className="text-[10px] opacity-65 truncate">{sub}</div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-2 border-b border-[#2D493B]/10 pb-1 last:border-0">
      <span className="opacity-70">{k}</span>
      <span className="font-semibold text-right">{v}</span>
    </div>
  );
}
