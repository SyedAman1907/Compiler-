"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { getSocket } from "@/services/socket";
import { toast } from "sonner";
import {
  Clock,
  Users,
  Trophy,
  RefreshCw,
  Send,
  Timer,
  Copy,
  CheckCircle2,
  Circle,
  LogOut,
  Play,
  ArrowLeft,
} from "lucide-react";
import { CodeEditorPane } from "@/features/student/compiler/CodeEditorPane";

const LANGUAGES = [
  { id: "PYTHON", label: "Python 3", ext: "py" },
  { id: "CPP", label: "C++ 17", ext: "cpp" },
  { id: "C", label: "C (GCC)", ext: "c" },
  { id: "JAVA", label: "Java 21", ext: "java" },
  { id: "JAVASCRIPT", label: "JavaScript", ext: "js" },
] as const;

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** Live countdown derived from an absolute server timestamp. */
function useCountdown(targetMs: number | null | undefined): number {
  const [remaining, setRemaining] = useState(() =>
    targetMs ? Math.max(0, Math.floor((targetMs - Date.now()) / 1000)) : 0
  );
  useEffect(() => {
    if (!targetMs) return;
    const tick = () => setRemaining(Math.max(0, Math.floor((targetMs - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [targetMs]);
  return remaining;
}

export function BattleWorkspace() {
  const { battleId } = useParams();
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [code, setCode] = useState("");
  const [language, setLanguage] = useState<string>("PYTHON");
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [output, setOutput] = useState<string>("");
  const editorResetKey = useRef(0);

  // ---- Battle -----------------------------------------------------------------
  const battleQuery = useQuery({
    queryKey: ["battle", battleId],
    queryFn: async () => {
      const res = await api.get(`/battles/${battleId}`);
      return res.data.data;
    },
    enabled: Boolean(battleId && user),
    refetchInterval: 3000,
  });
  const battle = battleQuery.data;

  // Real-time Socket.IO room synchronization for lobby join/leave/ready/team updates
  useEffect(() => {
    const token = useAuthStore.getState().token;
    if (!battleId || !token) return;
    const sock = getSocket(token);
    sock.emit("join:battle", battleId);
    const onUpdate = (ev: any) => {
      if (ev?.battleId && ev.battleId !== battleId) return;
      void queryClient.invalidateQueries({ queryKey: ["battle", battleId] });
      void queryClient.invalidateQueries({ queryKey: ["battle-questions", battleId] });
      void queryClient.invalidateQueries({ queryKey: ["battle-scoreboard", battleId] });
    };
    sock.on("battle:updated", onUpdate);
    sock.on("battle:started", onUpdate);
    return () => {
      sock.off("battle:updated", onUpdate);
      sock.off("battle:started", onUpdate);
      sock.emit("leave:battle", battleId);
    };
  }, [battleId, queryClient]);

  const status: string = battle?.status || "WAITING";
  const isLive = status === "STARTED";
  const isFinished = ["COMPLETED", "CANCELLED", "DRAW", "FORFEITED"].includes(status);
  const isWaiting = status === "WAITING";

  // ---- Questions ---------------------------------------------------------------
  const questionsQuery = useQuery({
    queryKey: ["battle-questions", battleId],
    queryFn: async () => {
      const res = await api.get(`/battles/${battleId}/questions`);
      return res.data.data;
    },
    enabled: Boolean(battleId && user && isLive),
    refetchInterval: isLive ? 5000 : false,
  });
  const questions: any[] = questionsQuery.data?.questions || [];
  const battleEndsAt = questionsQuery.data?.battleEndsAt || null;

  const currentQuestion = useMemo(() => {
    if (!questions.length) return null;
    return (
      questions.find((q: any) => q.id === selectedQuestionId) ||
      questions.find((q: any) => q.isCurrent) ||
      questions[0]
    );
  }, [questions, selectedQuestionId]);

  // Reset the editor whenever the active question changes so drafts are not mixed.
  useEffect(() => {
    if (!currentQuestion) return;
    setCode("");
    setOutput("");
    editorResetKey.current += 1;
    const starters = currentQuestion.starterCode;
    if (starters && typeof starters === "object") {
      const starter = starters[language] ?? starters[Object.keys(starters)[0]];
      if (typeof starter === "string" && starter.trim()) setCode(starter);
    } else if (typeof starters === "string" && starters.trim()) {
      setCode(starters);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentQuestion?.id]);

  // ---- Scoreboard --------------------------------------------------------------
  const scoreboardQuery = useQuery({
    queryKey: ["battle-scoreboard", battleId],
    queryFn: async () => {
      const res = await api.get(`/battles/${battleId}/scoreboard`);
      return res.data.data;
    },
    enabled: Boolean(battleId && user && (isLive || isFinished)),
    refetchInterval: isLive ? 4000 : false,
  });
  const scoreboard: any[] = scoreboardQuery.data?.participants || [];

  // ---- Mutations ---------------------------------------------------------------
  const readyMutation = useMutation({
    mutationFn: async (ready: boolean) => {
      const res = await api.post(`/battles/${battleId}/ready`, { ready });
      return res.data.data;
    },
    onSuccess: (data) => {
      toast.success(data?.ready ? "You are ready" : "Readiness cleared");
      queryClient.invalidateQueries({ queryKey: ["battle", battleId] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to update readiness"),
  });

  const startMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/battles/${battleId}/start`);
      return res.data.data;
    },
    onSuccess: () => {
      toast.success("Battle started");
      queryClient.invalidateQueries({ queryKey: ["battle", battleId] });
      queryClient.invalidateQueries({ queryKey: ["battle-questions", battleId] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to start battle"),
  });

  const leaveMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/battles/${battleId}/leave`);
    },
    onSuccess: () => {
      toast.success("You left the battle");
      queryClient.invalidateQueries({ queryKey: ["battles"] });
      navigate("/student/battles");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to leave battle"),
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post("/battles/submit", {
        battleId,
        problemId: currentQuestion?.questionId || currentQuestion?.id || "",
        language,
        code,
      });
      return res.data.data;
    },
    onSuccess: () => {
      setSubmitting(false);
      toast.success("Solution submitted for judging");
      setOutput((prev) => prev + (prev ? "\n" : "") + "Submission queued for evaluation.");
      queryClient.invalidateQueries({ queryKey: ["battle-scoreboard", battleId] });
    },
    onError: (err: any) => {
      setSubmitting(false);
      const msg = err?.response?.data?.error || "Submission failed";
      toast.error(msg);
      setOutput((prev) => prev + (prev ? "\n" : "") + `Error: ${msg}`);
    },
  });

  const moveMutation = useMutation({
    mutationFn: async (vars: { userId: string; team: "A" | "B" }) => {
      await api.post(`/battles/${battleId}/move`, vars);
    },
    onSuccess: () => {
      toast.success("Team updated (affected readiness reset)");
      void queryClient.invalidateQueries({ queryKey: ["battle", battleId] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to move participant"),
  });

  const removeMutation = useMutation({
    mutationFn: async (targetUserId: string) => {
      await api.post(`/battles/${battleId}/remove`, { userId: targetUserId });
    },
    onSuccess: () => {
      toast.success("Participant removed");
      void queryClient.invalidateQueries({ queryKey: ["battle", battleId] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to remove participant"),
  });

  const cancelMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/battles/${battleId}/cancel`);
    },
    onSuccess: () => {
      toast.success("Battle lobby cancelled");
      navigate("/student/battles");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to cancel lobby"),
  });

  // ---- Derived -----------------------------------------------------------------
  const participants: any[] = battle?.participants || [];
  const maxParticipants = Math.max(2, battle?.maxParticipants || 2);
  const teamCap = Math.ceil(maxParticipants / 2);
  const teamA = participants.filter((p) => (p.team || "A") === "A");
  const teamB = participants.filter((p) => p.team === "B");
  const myParticipant = participants.find((p) => p.userId === user?.id);
  const isCaptain = battle?.creatorId === user?.id;
  const isFull = participants.length >= maxParticipants;
  const allReady = isFull && participants.every((p) => p.isReady);
  const notReadyNames = participants.filter((p) => !p.isReady).map((p) => p.user?.fullName || "Unknown");
  const battleSecondsRemaining = useCountdown(
    isLive ? new Date(battle?.startedAt || Date.now()).getTime() + (battle?.timeLimitMinutes || 30) * 60000 : null
  );
  const questionSecondsRemaining = useCountdown(
    currentQuestion?.endsAt ? new Date(currentQuestion.endsAt).getTime() : null
  );

  if (!user) return <div className="p-4">Authentication required</div>;
  if (battleQuery.isLoading) {
    return (
      <div className="p-6 flex items-center justify-center gap-2 text-muted-foreground">
        <RefreshCw className="h-4 w-4 animate-spin" /> Loading battle...
      </div>
    );
  }
  if (battleQuery.isError || !battle) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-sm text-muted-foreground">Battle could not be loaded.</p>
        <Button variant="outline" size="sm" onClick={() => navigate("/student/battles")}>
          <ArrowLeft className="h-3.5 w-3.5 mr-1.5" /> Back to Battles
        </Button>
      </div>
    );
  }

  const copyCode = async () => {
    if (!battle.invitationCode) return;
    try {
      await navigator.clipboard.writeText(battle.invitationCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Could not copy the code");
    }
  };

  // ===========================================================================
  // LOBBY (WAITING)
  // ===========================================================================
  if (isWaiting) {
    return (
      <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight">{battle.title}</h1>
            <p className="text-xs text-muted-foreground">
              {battle.description || "Team lobby"} • {battle.type} • {battle.timeLimitMinutes} min
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => leaveMutation.mutate()} disabled={leaveMutation.isPending}>
            <LogOut className="h-3.5 w-3.5 mr-1.5" /> Leave Battle
          </Button>
        </div>

        {battle.invitationCode && (
          <Card>
            <CardContent className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Team Code (Shared Battle Invitation)
                </p>
                <p data-testid="battle-invitation-code" className="font-mono text-lg font-bold tracking-widest">{battle.invitationCode}</p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={copyCode}>
                  {copied ? <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" /> : <Copy className="h-3.5 w-3.5 mr-1.5" />}
                  {copied ? "Copied" : "Copy Code"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const shareText = `Join my RGMCSE Coding Battle (${battle.title}) using code: ${battle.invitationCode}`;
                    void navigator.clipboard.writeText(shareText);
                    toast.success("Invitation message copied");
                  }}
                >
                  Share Invitation
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <Users className="h-4 w-4" /> Lobby ({battle.difficulty || "MEDIUM"})
                <Badge variant="outline">
                  {participants.length}/{maxParticipants}
                </Badge>
                <span className="text-xs font-normal text-muted-foreground">
                  • {Math.max(0, maxParticipants - participants.length)} slot(s) open
                </span>
              </span>
              {isCaptain && (
                <Button
                  variant="destructive"
                  size="sm"
                  className="h-7 text-xs"
                  disabled={cancelMutation.isPending}
                  onClick={() => cancelMutation.mutate()}
                >
                  Cancel Lobby
                </Button>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {([
                { key: "A" as const, title: "Team A", members: teamA },
                { key: "B" as const, title: "Team B", members: teamB },
              ]).map((t) => (
                <div key={t.key} className="rounded-lg border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider">{t.title}</span>
                    <Badge variant="outline" className="text-[11px]">
                      {t.members.length}/{teamCap}
                    </Badge>
                  </div>
                  {t.members.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-2">Waiting for players...</p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {t.members.map((p: any) => (
                        <li key={p.userId} className="flex items-center justify-between gap-2 py-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold truncate">{p.user?.fullName || "Unknown"}</span>
                              {p.userId === battle.creatorId && (
                                <Badge variant="secondary" className="text-[10px]">Leader</Badge>
                              )}
                            </div>
                            <span className="text-[11px] text-muted-foreground font-mono">
                              {p.user?.registrationNumber || ""}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {p.isReady ? (
                              <Badge variant="success" className="text-[10px] gap-1">
                                <CheckCircle2 className="h-3 w-3" /> Ready
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[10px] text-muted-foreground">
                                Not ready
                              </Badge>
                            )}
                            {isCaptain && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 px-1.5 text-[10px]"
                                  disabled={moveMutation.isPending}
                                  onClick={() => moveMutation.mutate({ userId: p.userId, team: t.key === "A" ? "B" : "A" })}
                                  title={`Move to Team ${t.key === "A" ? "B" : "A"}`}
                                >
                                  →{t.key === "A" ? "B" : "A"}
                                </Button>
                                {p.userId !== battle.creatorId && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 px-1.5 text-[10px] text-destructive"
                                    disabled={removeMutation.isPending}
                                    onClick={() => removeMutation.mutate(p.userId)}
                                  >
                                    ×
                                  </Button>
                                )}
                              </>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>

            <Separator />

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <Button
                variant={myParticipant?.isReady ? "outline" : "default"}
                size="sm"
                disabled={!myParticipant || readyMutation.isPending}
                onClick={() => readyMutation.mutate(!myParticipant?.isReady)}
              >
                {myParticipant?.isReady ? "I'm Not Ready" : "I'm Ready"}
              </Button>

              {isCaptain ? (
                <Button
                  size="sm"
                  disabled={!allReady || startMutation.isPending}
                  onClick={() => startMutation.mutate()}
                  title={allReady ? "Start the battle" : "Both teams must be full and all participants ready"}
                >
                  <Play className="h-3.5 w-3.5 mr-1.5" />
                  {startMutation.isPending ? "Starting..." : "Start Battle"}
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {allReady
                    ? "Everyone is ready — the leader can start the battle."
                    : !isFull
                    ? `Waiting for ${maxParticipants - participants.length} more participant(s)...`
                    : `Waiting for: ${notReadyNames.join(", ") || "participants"}`}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ===========================================================================
  // RESULTS (finished)
  // ===========================================================================
  if (isFinished) {
    const winner = participants.find((p: any) => p.isWinner);
    return (
      <div className="p-4 md:p-6 space-y-4 max-w-4xl mx-auto">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
              <Trophy className="h-5 w-5 text-yellow-500" /> Battle Results
            </h1>
            <p className="text-xs text-muted-foreground">{battle.title}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => navigate("/student/battles")}>
            <ArrowLeft className="h-3.5 w-3.5 mr-1.5" /> Back to Battles
          </Button>
        </div>

        <Card>
          <CardContent className="py-4">
            <p className="text-sm">
              {winner ? (
                <>
                  Winner: <span className="font-semibold">{winner.user?.fullName || "Unknown"}</span>
                </>
              ) : battle.status === "CANCELLED"
              ? "This battle was cancelled."
              : "No winner was recorded."}
            </p>
          </CardContent>
        </Card>

        <ScoreboardTable rows={scoreboard} viewerId={user.id} />
      </div>
    );
  }

  // ===========================================================================
  // LIVE BATTLE
  // ===========================================================================
  return (
    <div className="p-4 h-full flex flex-col gap-3">
      {/* Header */}
      <Card className="py-3">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4">
          <div className="flex flex-col">
            <CardTitle className="text-sm font-semibold">{battle.title}</CardTitle>
            <p className="text-xs text-muted-foreground">
              {battle.type} • {battle.description || "Competitive coding battle"}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="flex items-center gap-1 font-mono">
              <Timer className="h-3.5 w-3.5" />
              Battle {formatClock(battleSecondsRemaining)}
            </span>
            <Separator orientation="vertical" className="h-4" />
            <span className="flex items-center gap-1 font-mono">
              <Clock className="h-3.5 w-3.5" />
              Question {formatClock(questionSecondsRemaining)}
            </span>
            <Badge variant="default">{status}</Badge>
          </div>
        </div>
      </Card>

      <div className="flex-1 flex flex-col lg:flex-row gap-3 min-h-0">
        {/* Left: questions + editor */}
        <div className="flex-1 flex flex-col gap-3 min-h-0">
          {/* Question navigator */}
          <div className="flex flex-wrap gap-2">
            {questions.map((q: any, i: number) => (
              <button
                key={q.id}
                type="button"
                onClick={() => setSelectedQuestionId(q.id)}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  currentQuestion?.id === q.id
                    ? "border-[#FF6D24] bg-[#FF6D24]/10 text-foreground"
                    : q.isCompleted
                    ? "border-green-500/50 text-green-600"
                    : "border-border text-muted-foreground hover:bg-secondary"
                }`}
              >
                Q{i + 1}
                {q.isCompleted && <CheckCircle2 className="inline ml-1 h-3 w-3" />}
                {q.isCurrent && !q.isCompleted && <Circle className="inline ml-1 h-3 w-3" />}
              </button>
            ))}
            {questions.length === 0 && (
              <span className="text-xs text-muted-foreground">Waiting for questions…</span>
            )}
          </div>

          {/* Statement */}
          {currentQuestion && (
            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">{currentQuestion.title}</CardTitle>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">{currentQuestion.difficulty}</Badge>
                    <Badge variant="secondary">{currentQuestion.marks ?? 10} pts</Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="text-xs space-y-2 text-muted-foreground">
                <p className="whitespace-pre-wrap text-foreground/90">{currentQuestion.description}</p>
                {currentQuestion.inputFormat && (
                  <div>
                    <span className="font-semibold text-foreground">Input</span>
                    <p className="whitespace-pre-wrap">{currentQuestion.inputFormat}</p>
                  </div>
                )}
                {currentQuestion.outputFormat && (
                  <div>
                    <span className="font-semibold text-foreground">Output</span>
                    <p className="whitespace-pre-wrap">{currentQuestion.outputFormat}</p>
                  </div>
                )}
                {currentQuestion.constraints && (
                  <div>
                    <span className="font-semibold text-foreground">Constraints</span>
                    <p className="whitespace-pre-wrap">{currentQuestion.constraints}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Editor */}
          <Card className="flex-1 flex flex-col min-h-0 border-l-4 border-[#FF6D24]">
            <CardContent className="flex-1 p-0 overflow-hidden flex flex-col min-h-0">
              <div className="flex-1 min-h-0 flex flex-col">
                <CodeEditorPane
                  key={`${currentQuestion?.id || "none"}-${editorResetKey.current}`}
                  modelPath={`file:///battle/${battleId}/${user.id}/${language}.${
                    LANGUAGES.find((l) => l.id === language)?.ext || "py"
                  }`}
                  language={language}
                  value={code}
                  onChange={setCode}
                  themeMode="dark"
                  fontSize={14}
                  wordWrap={true}
                  readOnly={!isLive}
                  onRunShortcut={() => {}}
                  onSaveShortcut={() => {}}
                />
                <div className="border-t p-2 bg-muted/50 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-muted-foreground">Language</label>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="text-xs rounded border border-input bg-background px-2 py-1"
                    >
                      {LANGUAGES.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button
                    size="sm"
                    className="bg-dark-espresso text-white px-3 py-1 text-xs"
                    disabled={submitting || !code.trim() || !currentQuestion || submitMutation.isPending}
                    onClick={() => {
                      setSubmitting(true);
                      submitMutation.mutate();
                    }}
                  >
                    {submitMutation.isPending ? (
                      <RefreshCw className="h-3 w-3 mr-1 animate-spin" />
                    ) : (
                      <Send className="h-3 w-3 mr-1" />
                    )}
                    Submit
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: scoreboard + console */}
        <div className="w-full lg:w-80 flex flex-col gap-3 min-h-0">
          <ScoreboardTable rows={scoreboard} viewerId={user.id} />

          <Card className="flex-1 flex flex-col min-h-40 border-l-4 border-blue-500">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Console</CardTitle>
            </CardHeader>
            <CardContent className="flex-1 p-0 overflow-hidden flex flex-col min-h-0">
              <div className="flex-1 min-h-0 bg-[#0f172a] p-3 overflow-y-auto font-mono text-xs text-[#e2e8f0] space-y-1">
                {output ? (
                  output.split("\n").map((line, i) => (
                    <div key={i} className="whitespace-pre break-all">
                      {line}
                    </div>
                  ))
                ) : (
                  <div className="text-[#64748b]">
                    Submit your solution to see judging results here.
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ScoreboardTable({ rows, viewerId }: { rows: any[]; viewerId?: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Trophy className="h-4 w-4" /> Live Scoreboard
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <p className="px-4 pb-4 text-xs text-muted-foreground">No participants yet.</p>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border text-left text-muted-foreground">
                <th className="px-4 py-2 font-medium">#</th>
                <th className="px-2 py-2 font-medium">Player</th>
                <th className="px-2 py-2 font-medium text-right">Score</th>
                <th className="px-4 py-2 font-medium text-right">Solved</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p: any, i: number) => (
                <tr
                  key={p.userId || i}
                  className={`border-b border-border/50 ${p.userId === viewerId ? "bg-accent/40" : ""}`}
                >
                  <td className="px-4 py-2 font-mono">{p.rank ?? i + 1}</td>
                  <td className="px-2 py-2">
                    <span className="font-medium">{p.fullName || p.user?.fullName || "Unknown"}</span>
                    {p.isWinner && <Trophy className="inline ml-1 h-3 w-3 text-yellow-500" />}
                    <div className="text-[10px] text-muted-foreground font-mono">
                      {p.registrationNumber || p.user?.registrationNumber || ""}
                    </div>
                  </td>
                  <td className="px-2 py-2 text-right font-mono">{p.score ?? 0}</td>
                  <td className="px-4 py-2 text-right font-mono">{p.problemsSolved ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
