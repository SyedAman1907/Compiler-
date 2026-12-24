"use client";

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { Clock, Trophy, Search, Users, RefreshCw, Eye } from "lucide-react";

export function BattleHistory() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [modeFilter, setModeFilter] = useState("");

  const { data: summary } = useQuery({
    queryKey: ["battles", "history-summary", user?.id],
    queryFn: async () => {
      const res = await api.get("/battles/history/summary");
      return res.data?.data;
    },
    enabled: Boolean(user),
  });

  const { data: battles, isLoading, refetch } = useQuery({
    queryKey: ["battles", "history", user?.id],
    queryFn: async () => {
      const res = await api.get("/battles", {
        params: { userId: user?.id, limit: 100 },
      });
      const payload = res.data?.data;
      return Array.isArray(payload) ? payload : payload?.battles || [];
    },
    enabled: Boolean(user),
  });

  const filtered = battles?.filter((b: any) => {
    const q = search.toLowerCase();
    if (q && !String(b.title || "").toLowerCase().includes(q)) return false;
    if (statusFilter && b.status !== statusFilter) return false;
    if (modeFilter && b.type !== modeFilter) return false;
    return true;
  }) || [];

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading) return <div className="p-4 flex items-center justify-center">Loading battles...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Battle History</h1>
          <p className="text-muted-foreground">Your competitive coding battle records</p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={() => refetch()}>
            <RefreshCw className="h-3 w-3 mr-1" /> Refresh
          </Button>
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          <Card><CardContent className="p-3"><p className="text-[11px] text-muted-foreground">Total</p><p className="text-lg font-bold font-mono">{summary.totalBattles}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[11px] text-muted-foreground">Victories</p><p className="text-lg font-bold font-mono text-emerald-700">{summary.victories}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[11px] text-muted-foreground">Defeats</p><p className="text-lg font-bold font-mono text-rose-600">{summary.defeats}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[11px] text-muted-foreground">Draws</p><p className="text-lg font-bold font-mono">{summary.draws}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[11px] text-muted-foreground">Expired</p><p className="text-lg font-bold font-mono">{summary.expired}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[11px] text-muted-foreground">Win %</p><p className="text-lg font-bold font-mono">{summary.winPercentage}%</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[11px] text-muted-foreground">Points Earned</p><p className="text-lg font-bold font-mono">{summary.totalPointsEarned}</p></CardContent></Card>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <Search className="h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search battles..."
            className="w-60"
          />
        </div>
        <select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value)}
          className="rounded-md border border-input bg-background px-3 py-1.5 text-xs"
        >
          <option value="">All Modes</option>
          <option value="DUEL_1V1">1v1 Duel</option>
          <option value="TEAM">Team (2v2 / 3v3 / 4v4)</option>
          <option value="MULTIPLAYER">Multiplayer</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-input bg-background px-3 py-1.5 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="WAITING">Waiting</option>
          <option value="STARTED">Started</option>
          <option value="COMPLETED">Completed</option>
          <option value="EXPIRED">Expired</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      <Separator />

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Users className="h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-sm font-medium">No battles found</h3>
          <p className="text-sm text-muted-foreground">
            Create or join a battle to see your history here.
          </p>
        </div>
      ) : (
        <div className="-mx-4 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Battle</TableHead>
                <TableHead className="text-center">Type</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-center">Opponent</TableHead>
                <TableHead className="text-right">Your Score</TableHead>
                <TableHead className="text-right">Opponent Score</TableHead>
                <TableHead className="text-right">Result</TableHead>
                <TableHead className="text-right">Date</TableHead>
                <TableHead className="text-right">Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((b: any) => {
                const opponentParticipant = b.participants?.find((p: any) => p.userId !== user.id);
                const opponent = opponentParticipant?.user;
                const myParticipant = b.participants?.find((p: any) => p.userId === user.id);
                const myScore = myParticipant?.score ?? 0;
                const opponentScore = opponentParticipant?.score;
                const isWin = b.status === "COMPLETED" && b.winnerId === user.id;
                const isLoss =
                  b.status === "COMPLETED" &&
                  !isWin &&
                  typeof opponentScore === "number" &&
                  myScore !== opponentScore;
                const isDraw =
                  b.status === "DRAW" ||
                  (b.status === "COMPLETED" && typeof opponentScore === "number" && myScore === opponentScore);
                return (
                  <TableRow key={b.id} className="hover:bg-muted/50">
                    <TableCell className="font-medium text-sm">
                      {b.title}
                      {b.invitationCode && (
                        <p className="text-[10px] text-muted-foreground font-mono">
                          Code: {b.invitationCode}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-center text-xs">
                      <Badge variant="outline">{b.type}</Badge>
                    </TableCell>
                    <TableCell className="text-center text-xs">
                      <Badge
                        variant={
                          b.status === "COMPLETED"
                            ? "success"
                            : b.status === "LIVE" || b.status === "STARTED"
                            ? "default"
                            : b.status === "CANCELLED"
                            ? "destructive"
                            : "outline"
                        }
                      >
                        {b.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      {opponent?.fullName || opponent?.registrationNumber || "Unknown"}
                      <p className="text-[10px] text-muted-foreground">{opponent?.registrationNumber || ""}</p>
                    </TableCell>
                    <TableCell className="text-right text-sm font-mono">
                      {myParticipant?.score ?? "-"}
                    </TableCell>
                    <TableCell className="text-right text-sm font-mono">
                      {typeof opponentScore === "number" ? opponentScore : "-"}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      {isWin ? (
                        <span className="text-green-600 font-semibold">Win</span>
                      ) : isLoss ? (
                        <span className="text-red-600 font-semibold">Loss</span>
                      ) : isDraw ? (
                        <span className="text-yellow-600 font-semibold">Draw</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">
                      <Clock className="h-3 w-3 mr-1 inline" />
                      {new Date(b.createdAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-xs"
                        onClick={() => navigate(`/student/battles/${b.id}/details`)}
                      >
                        <Eye className="h-3.5 w-3.5 mr-1" /> View Details
                      </Button>
                    </TableCell>
                  </TableRow>
                )}
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
