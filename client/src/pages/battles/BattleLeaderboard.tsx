"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2 } from "lucide-react";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";

export function BattleLeaderboardPage() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuthStore();

  useEffect(() => {
    setLoading(true);
    api
      .get("/api/battles/leaderboard")
      .then((res) => {
        setData(res.data?.data || null);
        setLoading(false);
      })
      .catch((err) => {
        setError(err?.response?.data?.message || "Failed to load leaderboard");
        setLoading(false);
      });
  }, []);

  const entries = data?.entries || data?.leaderboard || [];
  const currentUserRank = data?.currentUserRank || data?.userRank;

  return (
    <PageShell title="Battle Leaderboard" subtitle="Competitive coding battle rankings">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : error ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          {error}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Current user rank */}
          {currentUserRank && user && (
            <div className="flex items-center justify-between p-4 rounded bg-accent-50 border border-accent/20">
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-muted-foreground">Your Rank</span>
                <span className="text-lg font-bold text-accent">#{currentUserRank.rank}</span>
              </div>
              <div className="flex flex-col items-end text-right">
                <span className="text-xs text-muted-foreground">{user.registrationNumber}</span>
                <span className="font-semibold">{currentUserRank.problemsSolved} solved</span>
                <span className="font-semibold">{currentUserRank.totalScore} pts</span>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8">#</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="w-24">Reg No</TableHead>
                  <TableHead className="w-20">Section</TableHead>
                  <TableHead className="w-20">Solved</TableHead>
                  <TableHead className="w-20">Score</TableHead>
                  <TableHead className="w-24">Rank Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center">
                      <p className="text-muted-foreground text-sm">No battle records yet.</p>
                    </TableCell>
                  </TableRow>
                ) : (
                  entries.map((entry: any, idx: number) => (
                    <TableRow key={entry.userId || idx} className={currentUserRank?.userId === entry.userId ? "bg-accent/10" : ""}>
                      <TableCell className="font-mono text-xs font-semibold">
                        {currentUserRank?.userId === entry.userId ? (
                          <span className="text-accent">#{entry.rank}</span>
                        ) : (
                          entry.rank
                        )}
                      </TableCell>
                      <TableCell className="font-medium">
                        <div>{entry.fullName || entry.userName || "Unknown"}</div>
                        <div className="text-xs text-muted-foreground">
                          {entry.userId ? `User: ${entry.userId.substring(0, 8)}...` : ""}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{entry.registrationNumber || "-"}</TableCell>
                      <TableCell className="text-xs">{entry.section || "-"}</TableCell>
                      <TableCell className="font-mono text-xs">{entry.problemsSolved}</TableCell>
                      <TableCell className="font-mono text-xs font-semibold">
                        {entry.totalScore}
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant={entry.rankChange && entry.rankChange > 0 ? "success" : entry.rankChange && entry.rankChange < 0 ? "destructive" : "secondary"}>
                          {entry.rankChange && entry.rankChange > 0 ? `▲${entry.rankChange}` : entry.rankChange && entry.rankChange < 0 ? `▼${Math.abs(entry.rankChange)}` : "—"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </PageShell>
  );
}
