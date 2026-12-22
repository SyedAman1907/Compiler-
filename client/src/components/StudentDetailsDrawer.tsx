import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { X, RefreshCw, AlertCircle, User, Trophy, Code2, Swords, Award } from "lucide-react";
import { api } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface StudentDetailsDrawerProps {
  identifier: string | null;
  battleId?: string;
  onClose: () => void;
}

function getInitials(name?: string | null) {
  const parts = String(name || "ST")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function StudentDetailsDrawer({
  identifier,
  battleId,
  onClose,
}: StudentDetailsDrawerProps) {
  useEffect(() => {
    if (!identifier) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [identifier, onClose]);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["student-public-details", identifier, battleId],
    queryFn: async () => {
      const res = await api.get(`/portal/students/${encodeURIComponent(identifier!)}/details`, {
        params: battleId ? { battleId } : undefined,
      });
      return res.data?.data;
    },
    enabled: Boolean(identifier),
  });

  if (!identifier) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-border bg-card text-foreground shadow-2xl"
        role="dialog"
        aria-label="Student Details"
      >
        <div className="flex items-center justify-between border-b border-border bg-[#063D32] px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <User className="h-4 w-4 text-emerald-200" />
            <h2 className="text-sm font-bold tracking-tight">Student Profile Details</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-white/80 hover:bg-white/10 hover:text-white"
            aria-label="Close student details"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-16 text-sm text-muted-foreground gap-2">
              <RefreshCw className="h-5 w-5 animate-spin text-[#064E3B]" />
              <span>Loading student details...</span>
            </div>
          ) : isError || !data ? (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-center space-y-3">
              <AlertCircle className="h-6 w-6 text-destructive mx-auto" />
              <p className="text-sm font-medium">Could not load student profile</p>
              <p className="text-xs text-muted-foreground">
                {(error as any)?.response?.data?.error || "Please try again."}
              </p>
              <Button size="sm" variant="outline" onClick={() => void refetch()}>
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Retry
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-4 rounded-xl border border-border bg-[#F5F5F0]/60 p-4">
                {data.profilePhotoUrl ? (
                  <img
                    src={data.profilePhotoUrl}
                    alt={data.fullName}
                    className="h-14 w-14 rounded-full object-cover border-2 border-[#064E3B]"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-[#064E3B] bg-emerald-100 text-base font-bold text-[#063D32]">
                    {getInitials(data.fullName)}
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="text-base font-bold truncate">{data.fullName}</h3>
                  <p className="text-xs font-mono text-muted-foreground">{data.registrationNumber}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <Badge variant="outline" className="text-[10px]">
                      {data.department}
                    </Badge>
                    <Badge variant="secondary" className="text-[10px]">
                      Year {data.year} • Sem {data.semester}
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      Sec {data.section} • Grp {data.group}
                    </Badge>
                  </div>
                </div>
              </div>

              {data.currentBattleTeam && (
                <div className="rounded-xl border border-border p-4 space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Swords className="h-3.5 w-3.5 text-[#F58220]" /> Current Battle Status
                  </p>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-muted/40 p-2">
                      <span className="block text-[10px] text-muted-foreground">Team</span>
                      <span className="text-sm font-bold">Team {data.currentBattleTeam}</span>
                    </div>
                    <div className="rounded-lg bg-muted/40 p-2">
                      <span className="block text-[10px] text-muted-foreground">Ready</span>
                      <span className="text-sm font-bold">{data.readyStatus ? "Ready" : "Waiting"}</span>
                    </div>
                    <div className="rounded-lg bg-muted/40 p-2">
                      <span className="block text-[10px] text-muted-foreground">Battle Score</span>
                      <span className="text-sm font-bold font-mono">{data.currentBattleScore ?? 0}</span>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <StatBox
                  icon={<Trophy className="h-3.5 w-3.5 text-amber-600" />}
                  label="Leaderboard Rank"
                  value={data.overallRank ? `#${data.overallRank}` : "Unranked"}
                />
                <StatBox
                  icon={<Code2 className="h-3.5 w-3.5 text-emerald-700" />}
                  label="Problems Solved"
                  value={String(data.problemsSolved ?? 0)}
                />
                <StatBox
                  icon={<Code2 className="h-3.5 w-3.5 text-orange-600" />}
                  label="LeetCode Solved"
                  value={String(data.leetcodeSolved ?? 0)}
                />
                <StatBox
                  icon={<Award className="h-3.5 w-3.5 text-emerald-700" />}
                  label="Community Points"
                  value={String(data.communityPoints ?? 0)}
                />
                <StatBox
                  icon={<Swords className="h-3.5 w-3.5 text-slate-700" />}
                  label="Battles Played / Won"
                  value={`${data.battlesParticipated} / ${data.battlesWon}`}
                />
                <StatBox
                  icon={<Swords className="h-3.5 w-3.5 text-emerald-700" />}
                  label="Win Rate / Contests"
                  value={`${data.winPercentage}% • ${data.contestParticipation}`}
                />
              </div>

              {data.email && (
                <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Authorized Staff View — Email: </span>
                  <span className="font-mono">{data.email}</span>
                </div>
              )}
            </>
          )}
        </div>

        <div className="border-t border-border px-5 py-3 flex justify-end">
          <Button variant="outline" size="sm" onClick={onClose}>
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
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-3 space-y-1">
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {icon}
        <span>{label}</span>
      </div>
      <p className="text-base font-bold font-mono">{value}</p>
    </div>
  );
}
