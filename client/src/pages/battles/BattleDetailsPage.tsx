"use client";

import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  ArrowLeft,
  Download,
  Eye,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trophy,
  Users,
} from "lucide-react";
import { api } from "@/services/api";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StudentDetailsDrawer } from "@/components/StudentDetailsDrawer";
import { useAuthStore } from "@/stores/authStore";

export function BattleDetailsPage() {
  const { battleId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [inspectStudentId, setInspectStudentId] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["battle-details", battleId],
    queryFn: async () => {
      const res = await api.get(`/battles/${battleId}/details`);
      return res.data?.data;
    },
    enabled: Boolean(battleId),
  });

  const rematchMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/battles/${battleId}/rematch`);
      return res.data?.data;
    },
    onSuccess: (created: any) => {
      toast.success("Rematch lobby created!");
      if (created?.id) navigate(`/student/battles/${created.id}`);
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to create rematch"),
  });

  async function handleDownloadPdf() {
    if (!battleId || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const res = await api.get(`/battles/${battleId}/result-pdf`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `RGMCSE_BATTLE_RESULT_${battleId.slice(0, 8)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to download battle result PDF");
    } finally {
      setDownloadingPdf(false);
    }
  }

  if (isLoading) {
    return (
      <div className="p-6 flex items-center gap-2 text-sm text-muted-foreground">
        <RefreshCw className="h-4 w-4 animate-spin" /> Loading battle details...
      </div>
    );
  }

  if (isError || !data?.battle) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-sm text-destructive">Failed to load battle details.</p>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
          <Button size="sm" variant="outline" onClick={() => navigate(-1)}>Back</Button>
        </div>
      </div>
    );
  }

  const { battle, teams, scoreboard = [], submissions = [] } = data;
  const isStudent = user?.role === "STUDENT";

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight">{battle.title}</h1>
            <Badge variant="outline">{battle.type}</Badge>
            <Badge
              variant={
                battle.status === "COMPLETED"
                  ? "success"
                  : battle.status === "EXPIRED" || battle.status === "CANCELLED"
                  ? "destructive"
                  : "default"
              }
            >
              {battle.status}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Difficulty: {battle.difficulty || "MEDIUM"} • Duration: {battle.timeLimitMinutes || 30} min • Creator: {battle.creator?.fullName || "Student"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate(isStudent ? "/student/battle-history" : "/admin/battles")}>
            <ArrowLeft className="h-3.5 w-3.5 mr-1.5" /> Back
          </Button>
          <Button variant="outline" size="sm" onClick={() => void handleDownloadPdf()} disabled={downloadingPdf}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> {downloadingPdf ? "Generating..." : "Result PDF"}
          </Button>
          {isStudent && (
            <Button variant="orange" size="sm" onClick={() => rematchMutation.mutate()} disabled={rematchMutation.isPending}>
              <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> Request Rematch
            </Button>
          )}
        </div>
      </div>

      {battle.status === "EXPIRED" ? (
        <Card className="border-destructive/40 bg-destructive/5">
          <CardContent className="py-4 flex items-center gap-2 text-sm text-destructive">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{battle.expiryReason || "This battle expired before it could start."}</span>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Trophy className="h-3.5 w-3.5 text-amber-500" /> Final Outcome
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-base font-bold">
                {battle.winner ? `${battle.winner.fullName}` : battle.status === "CANCELLED" ? "Cancelled" : "Draw / Pending"}
              </p>
              {battle.winner?.registrationNumber && (
                <p className="text-xs font-mono text-muted-foreground">{battle.winner.registrationNumber}</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-[#064E3B]" /> Team Alpha
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-lg font-bold font-mono">{teams?.A?.totalScore ?? 0} pts</p>
              <p className="text-xs text-muted-foreground">{teams?.A?.totalSolved ?? 0} problems solved • {teams?.A?.members?.length ?? 0} member(s)</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-[#F58220]" /> Team Bravo
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-lg font-bold font-mono">{teams?.B?.totalScore ?? 0} pts</p>
              <p className="text-xs text-muted-foreground">{teams?.B?.totalSolved ?? 0} problems solved • {teams?.B?.members?.length ?? 0} member(s)</p>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">Final Scoreboard & Participants</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rank</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Reg. No</TableHead>
                <TableHead>Team</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead className="text-right">Solved</TableHead>
                <TableHead className="text-right">Penalty</TableHead>
                <TableHead className="text-right">Violations</TableHead>
                <TableHead className="text-right">Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {scoreboard.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-6 text-xs text-muted-foreground">
                    No participant scoreboard records.
                  </TableCell>
                </TableRow>
              ) : (
                scoreboard.map((row: any) => (
                  <TableRow key={row.userId}>
                    <TableCell className="font-mono font-bold">#{row.rank}</TableCell>
                    <TableCell className="font-medium">
                      {row.fullName}
                      {row.isWinner && <Badge variant="success" className="ml-2 text-[10px]">Winner</Badge>}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{row.registrationNumber}</TableCell>
                    <TableCell>Team {row.team}</TableCell>
                    <TableCell className="text-right font-mono font-bold">{row.score}</TableCell>
                    <TableCell className="text-right font-mono">{row.problemsSolved}</TableCell>
                    <TableCell className="text-right font-mono">{row.totalPenalty}s</TableCell>
                    <TableCell className="text-right font-mono">{row.violationCount}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2"
                        onClick={() => setInspectStudentId(row.registrationNumber !== "-" ? row.registrationNumber : row.userId)}
                        title="View Student Details"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">
            {isStudent ? "Your Submission History (Read-Only)" : "Battle Submission Summary (Staff View)"}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Question</TableHead>
                <TableHead>Language</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Tests</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead className="text-right">Runtime</TableHead>
                <TableHead className="text-right">Submitted At</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {submissions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-6 text-xs text-muted-foreground">
                    No submissions recorded for this view.
                  </TableCell>
                </TableRow>
              ) : (
                submissions.map((s: any) => (
                  <TableRow key={s.id}>
                    <TableCell className="text-xs font-medium">{s.question?.title || s.questionId}</TableCell>
                    <TableCell className="font-mono text-xs">{s.language}</TableCell>
                    <TableCell>
                      <Badge variant={s.status === "ACCEPTED" ? "success" : "outline"} className="text-[10px]">
                        {s.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {s.passedTestCases}/{s.totalTestCases}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">{s.score}</TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {s.executionTimeMs != null ? `${s.executionTimeMs}ms` : "-"}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">
                      {new Date(s.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <StudentDetailsDrawer
        identifier={inspectStudentId}
        battleId={battleId}
        onClose={() => setInspectStudentId(null)}
      />
    </div>
  );
}
