import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { getSocket } from "@/services/socket";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RefreshCw, Search, Trophy, SlidersHorizontal, Eye } from "lucide-react";
import { StudentDetailsDrawer } from "@/components/StudentDetailsDrawer";

type TabKey = "overall" | "leetcode" | "contest" | "battles" | "community" | "academic";

function getInitials(name?: string | null) {
  const parts = String(name || "ST")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function LaurelAvatar({
  name,
  tier,
}: {
  name: string;
  tier: "gold" | "silver" | "bronze";
}) {
  const ring =
    tier === "gold"
      ? "border-amber-400 bg-amber-100 text-amber-900"
      : tier === "silver"
      ? "border-slate-300 bg-slate-100 text-slate-800"
      : "border-orange-300 bg-orange-100 text-orange-900";
  const stroke =
    tier === "gold" ? "#D97706" : tier === "silver" ? "#64748B" : "#C2410C";
  return (
    <div className="relative mx-auto mt-2 mb-1 flex h-14 w-16 items-center justify-center">
      <svg
        viewBox="0 0 64 56"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <path
          d="M14 44 C7 36, 7 20, 16 12 M12 37 C6 33, 5 25, 11 18 M18 47 C13 44, 11 40, 13 35"
          fill="none"
          stroke={stroke}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M50 44 C57 36, 57 20, 48 12 M52 37 C58 33, 59 25, 53 18 M46 47 C51 44, 53 40, 51 35"
          fill="none"
          stroke={stroke}
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <div
        className={`flex h-11 w-11 items-center justify-center rounded-full border-2 text-xs font-bold shadow-sm ${ring}`}
      >
        {getInitials(name)}
      </div>
    </div>
  );
}

export function UnifiedLeaderboardPage({ defaultTab = "overall" }: { defaultTab?: TabKey }) {
  const { user, token } = useAuthStore();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabKey>(defaultTab);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [section, setSection] = useState("ALL");
  const [group, setGroup] = useState("ALL");
  const [showWeights, setShowWeights] = useState(false);
  const [inspectStudentReg, setInspectStudentReg] = useState<string | null>(null);

  const isHod = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const isStaff = isHod || user?.role === "FACULTY";

  const sortBy =
    tab === "leetcode"
      ? "leetcode"
      : tab === "contest"
      ? "contest"
      : tab === "battles"
      ? "battles"
      : tab === "community"
      ? "community"
      : tab === "academic" && isStaff
      ? "academic"
      : "overall";

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["unified-leaderboard", page, search, section, group, sortBy],
    queryFn: async () => {
      const res = await api.get("/portal/leaderboard/unified", {
        params: { page, limit: 25, search, section, group, sortBy },
      });
      return res.data?.data;
    },
  });

  const eventsQuery = useQuery({
    queryKey: ["leetcode-external-events"],
    queryFn: async () => {
      const res = await api.get("/portal/leaderboard/leetcode-events");
      return res.data?.data;
    },
    staleTime: 10 * 60_000,
  });

  const weights = data?.weights || { leetcodeWeight: 40, contestWeight: 35, communityWeight: 25 };
  const [wLc, setWLc] = useState(weights.leetcodeWeight);
  const [wCo, setWCo] = useState(weights.contestWeight);
  const [wCm, setWCm] = useState(weights.communityWeight);

  useEffect(() => {
    setWLc(weights.leetcodeWeight);
    setWCo(weights.contestWeight);
    setWCm(weights.communityWeight);
  }, [weights.leetcodeWeight, weights.contestWeight, weights.communityWeight]);

  useEffect(() => {
    if (!token) return;
    const sock = getSocket(token);
    const onUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: ["unified-leaderboard"] });
    };
    sock.on("leaderboard:updated", onUpdated);
    return () => {
      sock.off("leaderboard:updated", onUpdated);
    };
  }, [token, queryClient]);

  const weightMutation = useMutation({
    mutationFn: async () => {
      await api.put("/portal/hod/overall-weights", {
        leetcodeWeight: Number(wLc),
        contestWeight: Number(wCo),
        communityWeight: Number(wCm),
      });
    },
    onSuccess: () => {
      toast.success("Overall scoring weights updated");
      setShowWeights(false);
      void queryClient.invalidateQueries({ queryKey: ["unified-leaderboard"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Weights must sum to 100%"),
  });

  const podium: any[] = data?.podium || [];
  const topFive: any[] = data?.topFive || [];
  const currentStudent = data?.currentStudent;
  const summary = data?.summary;
  const rows: any[] = data?.rows || [];
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };

  function handleExportCsv() {
    if (!rows.length) return;
    const headers = [
      "S.No",
      "Rank",
      "Student Name",
      "Reg. No",
      "Section",
      "Group",
      "LC Easy",
      "LC Medium",
      "LC Hard",
      "LC Total",
      "Contest Pts",
      "Contests",
      "Approved Contrib",
      "Community Pts",
      "Overall Score",
    ];
    const lines = [
      headers.join(","),
      ...rows.map((r, i) =>
        [
          (pagination.page - 1) * 25 + i + 1,
          r.rank ?? "Unranked",
          `"${String(r.studentName || "").replace(/"/g, '""')}"`,
          r.registrationNumber,
          r.section,
          r.group,
          r.leetcodeEasy,
          r.leetcodeMedium,
          r.leetcodeHard,
          r.leetcodeTotal,
          r.contestPoints,
          r.contestsParticipated,
          r.approvedContributions,
          r.communityPoints,
          r.overallScore,
        ].join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `RGMCSE_Unified_Leaderboard_p${pagination.page}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border bg-card p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src="/assets/branding/rgmcet-logo.jpg"
            alt="RGMCET Logo"
            className="h-10 w-10 rounded-md object-contain bg-white p-0.5 border border-border"
          />
          <div>
            <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
              <Trophy className="h-5 w-5 text-amber-600" />
              RGMCSE Overall Leaderboard
            </h1>
            <p className="text-xs text-muted-foreground">
              Weights: LeetCode {weights.leetcodeWeight}% • Contests {weights.contestWeight}% • Community{" "}
              {weights.communityWeight}%
              {data?.lastSyncedAt
                ? ` • Last Sync: ${new Date(data.lastSyncedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`
                : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isHod && (
            <Button size="sm" variant="outline" onClick={() => setShowWeights((s) => !s)}>
              <SlidersHorizontal className="h-3.5 w-3.5 mr-1.5" /> Configure Weights
            </Button>
          )}
          {(isHod || user?.role === "FACULTY") && rows.length > 0 && (
            <Button size="sm" variant="outline" onClick={handleExportCsv}>
              Export CSV
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {isHod && showWeights && (
        <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label className="font-semibold block">LeetCode %</label>
            <input type="number" value={wLc} onChange={(e) => setWLc(Number(e.target.value))} className="mt-1 w-20 rounded border px-2 py-1" />
          </div>
          <div>
            <label className="font-semibold block">Contest %</label>
            <input type="number" value={wCo} onChange={(e) => setWCo(Number(e.target.value))} className="mt-1 w-20 rounded border px-2 py-1" />
          </div>
          <div>
            <label className="font-semibold block">Community %</label>
            <input type="number" value={wCm} onChange={(e) => setWCm(Number(e.target.value))} className="mt-1 w-20 rounded border px-2 py-1" />
          </div>
          <Button size="sm" variant="orange" onClick={() => weightMutation.mutate()} disabled={weightMutation.isPending}>
            Save Weights (Total: {Number(wLc) + Number(wCo) + Number(wCm)}%)
          </Button>
        </div>
      )}

      {/* Top-3 Podium + Current Student Standing + Quick Stats */}
      {podium.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          {/* 2nd Place (Left, Silver) */}
          {podium[1] ? (
            <div className="rounded-xl border border-slate-300 bg-gradient-to-b from-slate-50 to-white p-4 text-center shadow-sm">
              <span className="inline-block rounded-full bg-slate-200 text-slate-800 px-2.5 py-0.5 text-[11px] font-bold">
                #2 Silver
              </span>
              <LaurelAvatar name={podium[1].studentName} tier="silver" />
              <p className="font-bold text-sm mt-1 truncate">{podium[1].studentName}</p>
              <p className="text-[11px] font-mono text-muted-foreground">
                {podium[1].registrationNumber} • Sec {podium[1].section} / Grp {podium[1].group}
              </p>
              <p className="text-lg font-bold font-mono text-slate-700 mt-1">{podium[1].overallScore} pts</p>
            </div>
          ) : (
            <div />
          )}
          {/* 1st Place (Center, Gold) */}
          <div className="rounded-xl border-2 border-amber-400 bg-gradient-to-b from-amber-50 to-white p-5 text-center shadow-md">
            <span className="inline-block rounded-full bg-amber-400 text-amber-950 px-3 py-0.5 text-xs font-bold">
              #1 Gold Champion
            </span>
            <LaurelAvatar name={podium[0].studentName} tier="gold" />
            <p className="font-bold text-base mt-1 truncate">{podium[0].studentName}</p>
            <p className="text-xs font-mono text-muted-foreground">
              {podium[0].registrationNumber} • Sec {podium[0].section} / Grp {podium[0].group}
            </p>
            <p className="text-2xl font-extrabold font-mono text-amber-700 mt-1">{podium[0].overallScore} pts</p>
          </div>
          {/* 3rd Place (Right, Bronze) */}
          {podium[2] ? (
            <div className="rounded-xl border border-orange-300 bg-gradient-to-b from-orange-50 to-white p-4 text-center shadow-sm">
              <span className="inline-block rounded-full bg-orange-200 text-orange-900 px-2.5 py-0.5 text-[11px] font-bold">
                #3 Bronze
              </span>
              <LaurelAvatar name={podium[2].studentName} tier="bronze" />
              <p className="font-bold text-sm mt-1 truncate">{podium[2].studentName}</p>
              <p className="text-[11px] font-mono text-muted-foreground">
                {podium[2].registrationNumber} • Sec {podium[2].section} / Grp {podium[2].group}
              </p>
              <p className="text-lg font-bold font-mono text-orange-800 mt-1">{podium[2].overallScore} pts</p>
            </div>
          ) : (
            <div />
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-6 rounded-xl border border-border bg-card p-3">
          <p className="text-xs font-semibold mb-2 text-muted-foreground">Top 5 Overall Rankings</p>
          {topFive.length === 0 ? (
            <p className="text-xs text-muted-foreground py-3">
              No students have ranked points yet; showing the official StudentMaster roster below.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              {topFive.map((s) => (
                <div key={s.registrationNumber} className="rounded-lg border border-border p-2.5 text-xs bg-muted/20">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-emerald-800">#{s.rank}</span>
                    <span className="font-mono font-bold">{s.overallScore}</span>
                  </div>
                  <p className="font-semibold truncate mt-1">{s.studentName}</p>
                  <p className="text-[10px] font-mono text-muted-foreground">{s.registrationNumber}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-3 rounded-xl border border-border bg-card p-3 flex flex-col justify-between text-xs">
          <p className="font-semibold text-muted-foreground">Roster Quick Stats</p>
          <div className="grid grid-cols-2 gap-2 mt-1.5">
            <div>
              <span className="text-[10px] text-muted-foreground block">Eligible Students</span>
              <span className="font-bold font-mono text-sm">{summary?.totalEligibleStudents ?? pagination.total}</span>
            </div>
            <div>
              <span className="text-[10px] text-muted-foreground block">LC Solved</span>
              <span className="font-bold font-mono text-sm">{summary?.totalLeetCodeSolved ?? 0}</span>
            </div>
            <div>
              <span className="text-[10px] text-muted-foreground block">Contest Pts</span>
              <span className="font-bold font-mono text-sm">{summary?.totalContestPoints ?? 0}</span>
            </div>
            <div>
              <span className="text-[10px] text-muted-foreground block">Community Pts</span>
              <span className="font-bold font-mono text-sm">{summary?.totalCommunityPoints ?? 0}</span>
            </div>
          </div>
        </div>

        {currentStudent && (
          <div className="lg:col-span-3 rounded-xl border border-emerald-700/40 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 flex flex-col justify-between">
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">Your Actual Standing</p>
            <div className="flex items-baseline justify-between mt-1">
              <span className="text-2xl font-bold font-mono">
                {currentStudent.rank ? `Rank #${currentStudent.rank}` : "Unranked"}
              </span>
              <span className="text-sm font-bold font-mono">{currentStudent.overallScore} pts</span>
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-[10px] font-mono">
              <div className="rounded bg-white/70 px-1.5 py-1 border border-emerald-700/15">
                <span className="block text-muted-foreground">LC / {weights.leetcodeWeight}</span>
                <span className="font-bold text-emerald-900">
                  {(((currentStudent.leetcodeNormalized || 0) * weights.leetcodeWeight) / 100).toFixed(2)}
                </span>
              </div>
              <div className="rounded bg-white/70 px-1.5 py-1 border border-emerald-700/15">
                <span className="block text-muted-foreground">Contest / {weights.contestWeight}</span>
                <span className="font-bold text-emerald-900">
                  {(((currentStudent.contestNormalized || 0) * weights.contestWeight) / 100).toFixed(2)}
                </span>
              </div>
              <div className="rounded bg-white/70 px-1.5 py-1 border border-emerald-700/15">
                <span className="block text-muted-foreground">Comm / {weights.communityWeight}</span>
                <span className="font-bold text-emerald-900">
                  {(((currentStudent.communityNormalized || 0) * weights.communityWeight) / 100).toFixed(2)}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {currentStudent.percentile ? `Top ${100 - currentStudent.percentile + 1}%` : "Roster member"}
              {currentStudent.pointsToNextRank > 0 ? ` • +${currentStudent.pointsToNextRank} to next` : ""}
            </p>
          </div>
        )}
      </div>

      {/* External LeetCode Contests (when available) */}
      {eventsQuery.data?.available && Array.isArray(eventsQuery.data?.contests) && eventsQuery.data.contests.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-3 space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">Upcoming LeetCode Contests (IST)</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {eventsQuery.data.contests.slice(0, 4).map((c: any) => (
              <a
                key={c.slug}
                href={c.registrationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-border p-2.5 text-xs hover:bg-secondary/50 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <Badge variant="outline" className="text-[10px]">{c.type}</Badge>
                  <span className="text-[10px] text-muted-foreground">{c.durationMinutes} min</span>
                </div>
                <p className="font-semibold mt-1 truncate">{c.title}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">{c.startTimeIst}</p>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Score Calculation Explanation & Sync Health */}
      <div className="rounded-xl border border-border bg-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          <strong className="text-foreground">Overall Score Formula:</strong>{" "}
          (Normalized LeetCode × {weights.leetcodeWeight}%) + (Normalized Contests × {weights.contestWeight}%) + (Normalized Community × {weights.communityWeight}%)
        </span>
        <div className="flex flex-wrap items-center gap-2 font-mono">
          <span>Linked: {summary?.linkedLeetCodeCount ?? 0}</span>
          <span>• Pending: {summary?.pendingSyncCount ?? 0}</span>
          <span>• Failed: {summary?.failedSyncCount ?? 0}</span>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {([
            { key: "overall", label: "Overall" },
            { key: "leetcode", label: "LeetCode" },
            { key: "contest", label: "Contest" },
            { key: "battles", label: "Coding Battles" },
            { key: "community", label: "Community" },
            ...(isStaff ? [{ key: "academic" as const, label: "Academic Performance" }] : []),
          ] as const).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setTab(t.key);
                setPage(1);
              }}
              className={`rounded-md border px-3 py-1.5 text-xs font-semibold ${
                tab === t.key ? "border-emerald-800 bg-emerald-900 text-white" : "border-border bg-card text-foreground"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, reg no, LC..."
              className="pl-8 pr-3 py-1.5 rounded-md border border-input bg-background text-xs"
            />
          </div>
          <select
            value={section}
            onChange={(e) => {
              setSection(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-input bg-background px-2 py-1.5 text-xs"
          >
            <option value="ALL">All Sections</option>
            <option value="A1">A1</option>
            <option value="A2">A2</option>
            <option value="B1">B1</option>
            <option value="B2">B2</option>
            <option value="C1">C1</option>
            <option value="C2">C2</option>
          </select>
          <select
            value={group}
            onChange={(e) => {
              setGroup(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-input bg-background px-2 py-1.5 text-xs"
          >
            <option value="ALL">All Groups</option>
            <option value="A">Group A</option>
            <option value="B">Group B</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-border bg-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/30 text-left text-muted-foreground">
              <th className="px-2.5 py-2 font-semibold">S.No</th>
              <th className="px-2.5 py-2 font-semibold">Rank</th>
              <th className="px-2.5 py-2 font-semibold">Student Name</th>
              <th className="px-2.5 py-2 font-semibold">Reg. No</th>
              <th className="px-2.5 py-2 font-semibold">Year</th>
              <th className="px-2.5 py-2 font-semibold">Sec</th>
              <th className="px-2.5 py-2 font-semibold">Grp</th>
              <th className="px-2.5 py-2 font-semibold text-right">LC Easy</th>
              <th className="px-2.5 py-2 font-semibold text-right">LC Med</th>
              <th className="px-2.5 py-2 font-semibold text-right">LC Hard</th>
              <th className="px-2.5 py-2 font-semibold text-right">LC Total</th>
              <th className="px-2.5 py-2 font-semibold text-right">Contest Pts</th>
              <th className="px-2.5 py-2 font-semibold text-right">Contests</th>
              <th className="px-2.5 py-2 font-semibold text-right">Battle Wins</th>
              <th className="px-2.5 py-2 font-semibold text-right">Q Contrib</th>
              <th className="px-2.5 py-2 font-semibold text-right">Comm Pts</th>
              {isStaff && <th className="px-2.5 py-2 font-semibold text-right">Academic</th>}
              <th className="px-2.5 py-2 font-semibold text-right">Overall</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr><td colSpan={isStaff ? 18 : 17} className="p-6 text-center text-muted-foreground">Loading leaderboard...</td></tr>
            ) : isError ? (
              <tr>
                <td colSpan={isStaff ? 18 : 17} className="p-6 text-center text-destructive space-y-2">
                  <div>Failed to load leaderboard data. Please try again.</div>
                  <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={isStaff ? 18 : 17} className="p-6 text-center text-muted-foreground">No matching students.</td></tr>
            ) : (
              rows.map((r, idx) => (
                <tr key={r.registrationNumber} className="hover:bg-muted/20">
                  <td className="px-2.5 py-2 font-mono">{(pagination.page - 1) * 25 + idx + 1}</td>
                  <td className="px-2.5 py-2 font-mono font-bold">
                    {r.rank ? `#${r.rank}` : <span className="text-muted-foreground font-normal">Unranked</span>}
                  </td>
                  <td className="px-2.5 py-2 font-medium">
                    <div className="flex items-center gap-1.5">
                      <span>{r.studentName}</span>
                      <button
                        type="button"
                        onClick={() => setInspectStudentReg(r.registrationNumber)}
                        className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                        title="View Student Details"
                        aria-label={`View details for ${r.studentName}`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      {r.leetcodeStatus === "UNLINKED" && (
                        <Badge variant="outline" className="text-[9px]">LC Unlinked</Badge>
                      )}
                      {r.leetcodeStatus === "FAILED" && (
                        <Badge variant="destructive" className="text-[9px]">Sync Failed</Badge>
                      )}
                    </div>
                  </td>
                  <td className="px-2.5 py-2 font-mono">{r.registrationNumber}</td>
                  <td className="px-2.5 py-2 font-mono">{r.year || 3}</td>
                  <td className="px-2.5 py-2">{r.section}</td>
                  <td className="px-2.5 py-2">{r.group}</td>
                  <td className="px-2.5 py-2 text-right font-mono">{r.leetcodeEasy}</td>
                  <td className="px-2.5 py-2 text-right font-mono">{r.leetcodeMedium}</td>
                  <td className="px-2.5 py-2 text-right font-mono">{r.leetcodeHard}</td>
                  <td className="px-2.5 py-2 text-right font-mono font-semibold">{r.leetcodeTotal}</td>
                  <td className="px-2.5 py-2 text-right font-mono">{r.contestPoints}</td>
                  <td className="px-2.5 py-2 text-right font-mono">{r.contestsParticipated}</td>
                  <td className="px-2.5 py-2 text-right font-mono">{r.battleWins ?? 0}</td>
                  <td className="px-2.5 py-2 text-right font-mono">{r.approvedContributions}</td>
                  <td className="px-2.5 py-2 text-right font-mono">{r.communityPoints}</td>
                  {isStaff && (
                    <td className="px-2.5 py-2 text-right font-mono">{r.academicSolved ?? 0}</td>
                  )}
                  <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-800 dark:text-emerald-300">
                    {r.overallScore}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} students)</span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <Button size="sm" variant="outline" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      </div>
      <StudentDetailsDrawer
        identifier={inspectStudentReg}
        onClose={() => setInspectStudentReg(null)}
      />
    </div>
  );
}
