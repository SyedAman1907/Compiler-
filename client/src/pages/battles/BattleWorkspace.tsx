"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { useBattleUiStore } from "@/stores/battleUiStore";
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
  Maximize2,
  ShieldAlert,
  Square,
  Terminal,
  Eye,
} from "lucide-react";
import { StudentDetailsDrawer } from "@/components/StudentDetailsDrawer";
import { CodeEditorPane } from "@/features/student/compiler/CodeEditorPane";
import { TestCasePanel } from "@/features/student/compiler/TestCasePanel";
import { MarkdownContent } from "@/components/MarkdownContent";
import { useAssessmentGuard, type AssessmentPolicyData } from "@/hooks/useAssessmentGuard";
import { toBackendLanguage, toMonacoLanguage } from "@/lib/compilerLanguages";
import { matchBlockedBeforeInputType, matchBlockedClipboardShortcut } from "@/features/student/compiler/clipboardGuard";

const InteractiveTerminal = lazy(() =>
  import("@/features/student/compiler/InteractiveTerminal").then((m) => ({
    default: m.InteractiveTerminal,
  }))
);

const LANGUAGES = [
  { id: "PYTHON", label: "Python 3", ext: "py", apiLang: "PYTHON" },
  { id: "PYTHON_ML", label: "Python ML", ext: "py", apiLang: "PYTHON" },
  { id: "CPP", label: "C++ 17", ext: "cpp", apiLang: "CPP" },
  { id: "C", label: "C (GCC)", ext: "c", apiLang: "C" },
  { id: "JAVA", label: "Java 21", ext: "java", apiLang: "JAVA" },
  { id: "JAVASCRIPT", label: "JavaScript", ext: "js", apiLang: "JAVASCRIPT" },
] as const;

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

function useCountdown(targetMs: number | null | undefined, serverOffsetMs = 0): number {
  const calc = () =>
    targetMs ? Math.max(0, Math.floor((targetMs - (Date.now() + serverOffsetMs)) / 1000)) : 0;
  const [remaining, setRemaining] = useState(calc);
  useEffect(() => {
    if (!targetMs) {
      setRemaining(0);
      return;
    }
    const tick = () => setRemaining(calc());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [targetMs, serverOffsetMs]);
  return remaining;
}

function draftKey(battleId: string, userId: string, questionId: string, language: string) {
  return `battle_draft:${battleId}:${userId}:${questionId}:${language}`;
}

export function BattleWorkspace() {
  const { battleId } = useParams();
  const { user, token: accessToken } = useAuthStore();
  const setProtectedBattleActive = useBattleUiStore((s) => s.setProtectedBattleActive);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [code, setCode] = useState("");
  const [language, setLanguage] = useState<string>("PYTHON");
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [inspectStudentId, setInspectStudentId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<string>("");
  const [stdinLine, setStdinLine] = useState("");
  const [bottomTab, setBottomTab] = useState<"testcases" | "console">("testcases");
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== "undefined" ? Boolean(document.fullscreenElement) : false
  );

  const editorResetKey = useRef(0);
  const interactiveIdRef = useRef<string | null>(null);
  const socketCleanupRef = useRef<(() => void) | null>(null);
  const renderedSeqRef = useRef<number>(-1);
  const xtermLineBufferRef = useRef<string>("");
  const pollTimerRef = useRef<number | null>(null);

  // Track fullscreen state continuously
  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", syncFs);
    return () => document.removeEventListener("fullscreenchange", syncFs);
  }, []);

  const requestFullscreenSafe = useCallback(async (): Promise<boolean> => {
    if (document.fullscreenElement) {
      setIsFullscreen(true);
      return true;
    }
    try {
      await document.documentElement.requestFullscreen();
      setIsFullscreen(true);
      return true;
    } catch {
      setIsFullscreen(Boolean(document.fullscreenElement));
      return Boolean(document.fullscreenElement);
    }
  }, []);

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

  const status: string = battle?.status || "WAITING";
  const isLive = status === "STARTED";
  const isFinished = ["COMPLETED", "CANCELLED", "DRAW", "FORFEITED"].includes(status);
  const isWaiting = status === "WAITING";

  // Hide normal dashboard AppShell when battle is active (STARTED)
  useEffect(() => {
    setProtectedBattleActive(isLive);
    return () => setProtectedBattleActive(false);
  }, [isLive, setProtectedBattleActive]);

  const submitSockCleanupRef = useRef<(() => void) | null>(null);

  // Socket.IO room sync for lobby, scoreboard, scoring events, and reconnect recovery
  useEffect(() => {
    if (!battleId || !accessToken) return;
    const sock = getSocket(accessToken);
    const joinRoom = () => sock.emit("join:battle", battleId);
    joinRoom();
    const onUpdate = (ev: any) => {
      if (ev?.battleId && ev.battleId !== battleId) return;
      void queryClient.invalidateQueries({ queryKey: ["battle", battleId] });
      void queryClient.invalidateQueries({ queryKey: ["battle-questions", battleId] });
      void queryClient.invalidateQueries({ queryKey: ["battle-scoreboard", battleId] });
    };
    sock.on("connect", joinRoom);
    sock.on("battle:updated", onUpdate);
    sock.on("battle:started", onUpdate);
    sock.on("battle:progress", onUpdate);
    sock.on("battle:scoreboard", onUpdate);
    sock.on("battle:completed", onUpdate);
    sock.on("battle:participant_completed", onUpdate);
    return () => {
      sock.off("connect", joinRoom);
      sock.off("battle:updated", onUpdate);
      sock.off("battle:started", onUpdate);
      sock.off("battle:progress", onUpdate);
      sock.off("battle:scoreboard", onUpdate);
      sock.off("battle:completed", onUpdate);
      sock.off("battle:participant_completed", onUpdate);
      sock.emit("leave:battle", battleId);
      submitSockCleanupRef.current?.();
      submitSockCleanupRef.current = null;
    };
  }, [battleId, accessToken, queryClient]);

  // Cleanup interactive execution on unmount
  useEffect(() => {
    return () => {
      socketCleanupRef.current?.();
      socketCleanupRef.current = null;
      if (interactiveIdRef.current) {
        const sid = interactiveIdRef.current;
        interactiveIdRef.current = null;
        void api.post(`/compiler/interactive/${sid}/stop`).catch(() => {});
      }
    };
  }, []);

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

  const currentQuestion = useMemo(() => {
    if (!questions.length) return null;
    return (
      questions.find((q: any) => q.id === selectedQuestionId) ||
      questions.find((q: any) => q.isCurrent) ||
      questions[0]
    );
  }, [questions, selectedQuestionId]);

  // Restore ONLY student's own draft from localStorage (never predefined solution code)
  useEffect(() => {
    if (!currentQuestion || !battleId || !user?.id) return;
    const qid = currentQuestion.questionId || currentQuestion.id;
    let saved = "";
    try {
      saved = localStorage.getItem(draftKey(battleId, user.id, qid, language)) || "";
    } catch {}
    setCode(saved);
    editorResetKey.current += 1;
  }, [currentQuestion?.id, language, battleId, user?.id]);

  const handleCodeChange = useCallback(
    (nextCode: string) => {
      setCode(nextCode);
      if (currentQuestion && battleId && user?.id) {
        const qid = currentQuestion.questionId || currentQuestion.id;
        try {
          localStorage.setItem(draftKey(battleId, user.id, qid, language), nextCode);
        } catch {}
      }
    },
    [currentQuestion, battleId, user?.id, language]
  );

  // ---- Assessment Policy & 3-Strike Anti-Cheating Guard ------------------------
  const policyQuery = useQuery({
    queryKey: ["battle-assessment-policy", battleId, isLive],
    queryFn: async () => {
      const res = await api.get("/portal/assessment/policy");
      return res.data?.data as AssessmentPolicyData;
    },
    enabled: Boolean(user && isLive),
    refetchInterval: isLive ? 10000 : false,
  });

  const {
    violationCount,
    maxViolations,
    isSuspended,
    violationBanner,
    leaseConflict,
    takeOverLease,
    reportClipboardViolation,
  } = useAssessmentGuard({
    policy: isLive ? policyQuery.data || null : null,
    code,
    language,
    problemId: currentQuestion?.questionId || currentQuestion?.id || null,
    isExecuting: running,
    requireFullscreenViolation: true,
    isCompleted:
      isFinished ||
      Boolean(questionsQuery.data?.participantCompleted) ||
      Boolean((battle?.participants || []).find((p: any) => p.userId === user?.id)?.autoSubmittedAt),
  });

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

  // ---- Interactive E2B Run (Public Sandbox Check, No Battle Points) ------------
  const handleRunInteractive = useCallback(async () => {
    if (!isFullscreen) {
      toast.error("Enter fullscreen to run code in the protected battle workspace.");
      return;
    }
    if (isSuspended) {
      toast.error("Execution is locked pending violation review.");
      return;
    }
    if (!code.trim()) {
      toast.error("Write your solution before running.");
      return;
    }

    socketCleanupRef.current?.();
    socketCleanupRef.current = null;
    if (interactiveIdRef.current) {
      const prev = interactiveIdRef.current;
      interactiveIdRef.current = null;
      await api.post(`/compiler/interactive/${prev}/stop`).catch(() => {});
    }

    setRunning(true);
    setOutput("");
    renderedSeqRef.current = -1;
    xtermLineBufferRef.current = "";
    if (pollTimerRef.current) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const langSpec = LANGUAGES.find((l) => l.id === language) || LANGUAGES[0];
    const sampleStdin = currentQuestion?.examples?.[0]?.input || "";

    const appendChunks = (chunks: any[]) => {
      let added = "";
      for (const c of chunks) {
        if (typeof c === "string") {
          added += c;
        } else if (c && typeof c === "object") {
          const seq = typeof c.seq === "number" ? c.seq : renderedSeqRef.current + 1;
          if (seq <= renderedSeqRef.current) continue;
          renderedSeqRef.current = seq;
          added += String(c.text || "");
        }
      }
      if (added) setOutput((prev) => prev + added);
    };

    try {
      const startRes = await api.post("/compiler/interactive/start", {
        language: toBackendLanguage(langSpec.apiLang),
        code,
        stdin: sampleStdin,
      });
      const startData = startRes.data?.data;
      if (startData?.status === "COMPILATION_ERROR") {
        setOutput(startData.compileOutput || "Compilation failed.\n");
        setRunning(false);
        return;
      }
      const sid = startData?.sessionId;
      if (!sid) {
        throw new Error(startData?.compileOutput || "Failed to start interactive compiler session");
      }
      interactiveIdRef.current = sid;
      let cursor = Number(startData?.nextCursor ?? 0);

      const sock = accessToken ? getSocket(accessToken) : null;
      const onOut = (ev: any) => {
        if (ev?.sessionId !== sid || !ev.chunk) return;
        const seq = typeof ev.chunk === "object" ? ev.chunk.seq : undefined;
        if (typeof seq === "number") cursor = Math.max(cursor, seq + 1);
        appendChunks([ev.chunk]);
      };
      const onExit = (ev: any) => {
        if (ev?.sessionId !== sid) return;
        if (pollTimerRef.current) {
          window.clearTimeout(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        const codeStr = ev?.exitCode ?? 0;
        setOutput((prev) => prev + `\n[Process finished with exit code ${codeStr}]\n`);
        setRunning(false);
        if (interactiveIdRef.current === sid) interactiveIdRef.current = null;
        sock?.off("compiler:output", onOut);
        sock?.off("compiler:exit", onExit);
        sock?.off("compiler:error", onErr);
      };
      const onErr = (ev: any) => {
        if (ev?.sessionId !== sid) return;
        if (ev.message) setOutput((prev) => prev + `\n[Error: ${ev.message}]\n`);
        setRunning(false);
      };
      if (sock) {
        sock.emit("compiler:join", { sessionId: sid, cursor });
        sock.on("compiler:output", onOut);
        sock.on("compiler:exit", onExit);
        sock.on("compiler:error", onErr);
        socketCleanupRef.current = () => {
          if (pollTimerRef.current) {
            window.clearTimeout(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          sock.off("compiler:output", onOut);
          sock.off("compiler:exit", onExit);
          sock.off("compiler:error", onErr);
          sock.emit("compiler:leave", sid);
        };
      }
      if (!sock?.connected) {
        const poll = async () => {
          if (interactiveIdRef.current !== sid) return;
          try {
            const outRes = await api.get(`/compiler/interactive/${sid}/output?cursor=${cursor}`);
            const d = outRes.data?.data;
            if (Array.isArray(d?.chunks) && d.chunks.length > 0) {
              appendChunks(d.chunks);
              cursor = Number(d.nextCursor ?? cursor);
            }
            if (d?.status && d.status !== "RUNNING" && d.status !== "COMPILING") {
              setOutput((prev) => prev + `\n[Process finished with exit code ${d.exitCode ?? 0}]\n`);
              setRunning(false);
              interactiveIdRef.current = null;
              return;
            }
            pollTimerRef.current = window.setTimeout(() => void poll(), 500);
          } catch {
            setRunning(false);
            interactiveIdRef.current = null;
          }
        };
        pollTimerRef.current = window.setTimeout(() => void poll(), 500);
      }
    } catch (err: any) {
      setRunning(false);
      const msg = err?.response?.data?.error || err?.message || "Execution failed";
      setOutput(`Error: ${msg}\n`);
      toast.error(msg);
    }
  }, [isFullscreen, isSuspended, code, language, currentQuestion, accessToken]);

  const sendStdinToSession = useCallback(
    async (text: string) => {
      const sid = interactiveIdRef.current;
      if (!sid || !running) return;
      const sock = accessToken ? getSocket(accessToken) : null;
      if (sock?.connected) {
        sock.emit("compiler:stdin", { sessionId: sid, input: text, eof: false });
      } else {
        await api.post(`/compiler/interactive/${sid}/stdin`, { input: text }).catch(() => {
          toast.error("Failed to send input to running program");
        });
      }
    },
    [running, accessToken]
  );

  const stopInteractive = useCallback(async () => {
    socketCleanupRef.current?.();
    socketCleanupRef.current = null;
    if (interactiveIdRef.current) {
      const sid = interactiveIdRef.current;
      interactiveIdRef.current = null;
      await api.post(`/compiler/interactive/${sid}/stop`).catch(() => {});
    }
    setRunning(false);
  }, []);

  // ---- Mutations ---------------------------------------------------------------
  const readyMutation = useMutation({
    mutationFn: async (ready: boolean) => {
      const res = await api.post(`/battles/${battleId}/ready`, { ready });
      return res.data.data;
    },
    onSuccess: (data) => {
      toast.success(data?.ready ? "You are ready (Fullscreen active)" : "Readiness cleared");
      queryClient.invalidateQueries({ queryKey: ["battle", battleId] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to update readiness"),
  });

  const handleToggleReady = async () => {
    if (!myParticipant) return;
    if (!myParticipant.isReady) {
      const entered = await requestFullscreenSafe();
      if (!entered) {
        toast.error("Fullscreen entry is mandatory before marking ready.");
        return;
      }
      readyMutation.mutate(true);
    } else {
      readyMutation.mutate(false);
    }
  };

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
      if (!currentQuestion) {
        throw new Error("No battle question selected");
      }
      const res = await api.post("/battles/submit", {
        battleId,
        participantId: myParticipant?.id,
        battleQuestionId: currentQuestion.id,
        problemId: currentQuestion.questionId || currentQuestion.id,
        language: toBackendLanguage(language),
        code,
      });
      return res.data.data;
    },
    onSuccess: (data: any) => {
      setSubmitting(false);
      toast.success("Solution submitted for hidden test evaluation");
      setOutput((prev) => prev + (prev ? "\n" : "") + "Submission queued for judging...\n");
      void queryClient.invalidateQueries({ queryKey: ["battle-scoreboard", battleId] });
      const subId = data?.submissionId;
      if (subId && accessToken) {
        submitSockCleanupRef.current?.();
        const sock = getSocket(accessToken);
        const onResult = (ev: any) => {
          if (ev?.submissionId !== subId) return;
          const verdict = String(ev?.status || "UNKNOWN");
          const passed = ev?.passedTestCases ?? 0;
          const total = ev?.totalTestCases ?? 0;
          const pts = ev?.score ?? 0;
          setOutput(
            (prev) =>
              prev +
              `[Verdict: ${verdict} | Tests: ${passed}/${total} | Score: ${pts} pts | Time: ${ev?.executionTime ?? 0}ms]\n`
          );
          if (verdict === "ACCEPTED") {
            toast.success(`Accepted! ${passed}/${total} tests passed (+${pts} pts)`);
            const solvedQid = currentQuestion?.questionId || currentQuestion?.id;
            const currentIdx = questions.findIndex((q: any) => q.id === currentQuestion?.id);
            // Search forward first, then wrap around to any earlier skipped unanswered questions
            const remaining = questions.filter(
              (q: any) => q.id !== currentQuestion?.id && (q.questionId || q.id) !== solvedQid && !q.isCompleted
            );
            const afterCurrent = remaining.find((q: any) => questions.indexOf(q) > currentIdx);
            const nextUnsolved = afterCurrent || remaining[0] || null;
            if (nextUnsolved) {
              toast.info(`Moving to Q${questions.indexOf(nextUnsolved) + 1}...`);
              window.setTimeout(() => {
                setSelectedQuestionId(nextUnsolved.id);
              }, 1500);
            } else {
              toast.success("All battle questions completed! Finalizing your score...");
            }
          } else {
            toast.error(`Submission verdict: ${verdict} (${passed}/${total} passed) — stay on this question and retry.`);
          }
          void queryClient.invalidateQueries({ queryKey: ["battle-questions", battleId] });
          void queryClient.invalidateQueries({ queryKey: ["battle-scoreboard", battleId] });
          sock.off("submission:result", onResult);
          submitSockCleanupRef.current = null;
        };
        sock.emit("join:submission", subId);
        sock.on("submission:result", onResult);
        submitSockCleanupRef.current = () => {
          sock.off("submission:result", onResult);
        };
      }
    },
    onError: (err: any) => {
      setSubmitting(false);
      const msg = err?.response?.data?.error || err?.message || "Submission failed";
      toast.error(msg);
      setOutput((prev) => prev + (prev ? "\n" : "") + `Error: ${msg}\n`);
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
  const serverOffsetMs = useMemo(() => {
    const srv = questionsQuery.data?.serverTime || battle?.serverTime;
    if (!srv) return 0;
    const parsed = Date.parse(srv);
    return Number.isFinite(parsed) ? parsed - Date.now() : 0;
  }, [questionsQuery.data?.serverTime, battle?.serverTime]);
  const battleEndsAtMs = useMemo(() => {
    const raw = questionsQuery.data?.battleEndsAt || battle?.battleEndsAt;
    if (raw) {
      const parsed = Date.parse(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
    if (isLive && battle?.startedAt) {
      return new Date(battle.startedAt).getTime() + (battle.timeLimitMinutes || 30) * 60000;
    }
    return null;
  }, [questionsQuery.data?.battleEndsAt, battle?.battleEndsAt, isLive, battle?.startedAt, battle?.timeLimitMinutes]);
  const battleSecondsRemaining = useCountdown(isLive ? battleEndsAtMs : null, serverOffsetMs);
  const participantCompleted = Boolean(
    questionsQuery.data?.participantCompleted || myParticipant?.autoSubmittedAt
  );
  const battleTimeExpired = isLive && battleEndsAtMs !== null && battleSecondsRemaining <= 0;

  // Refetch battle state when common deadline expires so server-finalized results display automatically
  useEffect(() => {
    if (!battleTimeExpired) return;
    void queryClient.invalidateQueries({ queryKey: ["battle", battleId] });
    void queryClient.invalidateQueries({ queryKey: ["battle-scoreboard", battleId] });
  }, [battleTimeExpired, battleId, queryClient]);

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
                  Shared Battle Invitation Code • Battle ID: <span className="font-mono">{battle.id.slice(0, 8)}</span>
                </p>
                <p data-testid="battle-invitation-code" className="font-mono text-lg font-bold tracking-widest">
                  {battle.invitationCode}
                </p>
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
                { key: "A" as const, title: "Team Alpha", members: teamA },
                { key: "B" as const, title: "Team Bravo", members: teamB },
              ]).map((t) => (
                <div key={t.key} className="rounded-lg border border-border p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider">{t.title}</span>
                    <Badge variant="outline" className="text-[11px]">
                      {t.members.length}/{teamCap}
                    </Badge>
                  </div>
                  {t.members.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-2">
                      {teamCap} open slot{teamCap === 1 ? "" : "s"} — waiting for players...
                    </p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {t.members.map((p: any, mIdx: number) => (
                        <li key={p.userId} className="flex items-center justify-between gap-2 py-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold truncate">{p.user?.fullName || "Unknown"}</span>
                              {(p.userId === battle.creatorId || (t.key === "B" && mIdx === 0)) && (
                                <Badge variant="secondary" className="text-[10px]">
                                  {t.key === "A" ? "Alpha Leader" : "Bravo Leader"}
                                </Badge>
                              )}
                            </div>
                            <span className="text-[11px] text-muted-foreground font-mono">
                              {p.user?.registrationNumber || ""}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-6 px-1.5 text-[10px]"
                              onClick={() => setInspectStudentId(p.user?.registrationNumber || p.userId)}
                              title="View Student Details"
                              aria-label="View Student Details"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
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
              <div className="flex items-center gap-2">
                <Button
                  variant={myParticipant?.isReady ? "outline" : "default"}
                  size="sm"
                  disabled={!myParticipant || readyMutation.isPending}
                  onClick={handleToggleReady}
                >
                  {myParticipant?.isReady ? "I'm Not Ready" : "Enter Fullscreen & Ready"}
                </Button>
                {!isFullscreen && (
                  <Button variant="outline" size="sm" onClick={() => void requestFullscreenSafe()}>
                    <Maximize2 className="h-3.5 w-3.5 mr-1" /> Enter Fullscreen
                  </Button>
                )}
              </div>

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

        <StudentDetailsDrawer
          identifier={inspectStudentId}
          battleId={battleId}
          onClose={() => setInspectStudentId(null)}
        />
      </div>
    );
  }

  // ===========================================================================
  // RESULTS (finished)
  // ===========================================================================
  if (isFinished) {
    const winner = participants.find((p: any) => p.isWinner);
    const teamAScore = teamA.reduce((s: number, p: any) => s + (p.score || 0), 0);
    const teamBScore = teamB.reduce((s: number, p: any) => s + (p.score || 0), 0);

    return (
      <div className="p-4 md:p-6 space-y-5 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
              <Trophy className="h-5 w-5 text-yellow-500" /> Battle Results
            </h1>
            <p className="text-xs text-muted-foreground">
              {battle.title} • {battle.type} • {battle.status}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate(`/student/battles/${battleId}/details`)}>
              <Eye className="h-3.5 w-3.5 mr-1.5" /> View Detailed Results
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                try {
                  const res = await api.get(`/battles/${battleId}/result-pdf`, { responseType: "blob" });
                  const url = URL.createObjectURL(res.data);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `RGMCSE_BATTLE_RESULT_${String(battleId).slice(0, 8)}.pdf`;
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  URL.revokeObjectURL(url);
                } catch {
                  toast.error("Failed to download PDF");
                }
              }}
            >
              Download Result PDF
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/student/leaderboard")}>
              View Leaderboard
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/student/battle-history")}>
              View Battle History
            </Button>
            <Button
              variant="orange"
              size="sm"
              onClick={async () => {
                try {
                  const res = await api.post(`/battles/${battleId}/rematch`);
                  const created = res.data?.data;
                  toast.success("Rematch lobby created!");
                  if (created?.id) navigate(`/student/battles/${created.id}`);
                } catch (err: any) {
                  toast.error(err?.response?.data?.error || "Failed to request rematch");
                }
              }}
            >
              Request Rematch
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/student/battles")}>
              <ArrowLeft className="h-3.5 w-3.5 mr-1.5" /> Back to Battle Arena
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <CardContent className="py-4">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Outcome</p>
              <p className="text-base font-bold mt-1">
                {winner
                  ? `Winner: ${winner.user?.fullName || "Participant"}`
                  : battle.status === "CANCELLED"
                  ? "This battle was cancelled."
                  : battle.status === "EXPIRED"
                  ? "Expired before starting."
                  : "Completed (Draw)"}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-4">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Team Alpha</p>
              <p className="text-lg font-bold font-mono mt-1">{teamAScore} pts</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-4">
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Team Bravo</p>
              <p className="text-lg font-bold font-mono mt-1">{teamBScore} pts</p>
            </CardContent>
          </Card>
        </div>

        <ScoreboardTable rows={scoreboard} viewerId={user.id} />
      </div>
    );
  }

  // ===========================================================================
  // PROTECTED FULLSCREEN LIVE BATTLE WORKSPACE
  // ===========================================================================
  const executionLocked = !isFullscreen || isSuspended || participantCompleted || battleTimeExpired;

  return (
    <div
      data-testid="battle-protected-workspace"
      className="h-screen w-screen flex flex-col bg-background text-foreground overflow-hidden"
    >
      {/* Top Protected Bar — Single Unified Server-Authoritative Timer */}
      <div className="shrink-0 border-b border-border bg-card px-4 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Badge variant="default" className="text-[11px]">{battle.type}</Badge>
          <span className="text-sm font-bold truncate">{battle.title}</span>
          {participantCompleted && (
            <Badge variant="success" className="text-[10px]">Completed (Provisional Rank)</Badge>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="flex items-center gap-1 font-mono font-semibold" data-testid="battle-timer">
            <Timer className="h-3.5 w-3.5 text-orange-500" />
            {participantCompleted
              ? "Finished"
              : battleTimeExpired
              ? "00:00 (Finalizing)"
              : `Time Left ${formatClock(battleSecondsRemaining)}`}
          </span>
          <Separator orientation="vertical" className="h-4" />
          <Badge variant={violationCount > 0 ? "destructive" : "outline"} className="text-[11px]">
            Strikes {violationCount}/{maxViolations}
          </Badge>
          {!isFullscreen && !participantCompleted && (
            <Button size="sm" variant="orange" className="h-7 text-xs" onClick={() => void requestFullscreenSafe()}>
              <Maximize2 className="h-3 w-3 mr-1" /> Enter Fullscreen
            </Button>
          )}
        </div>
      </div>

      {/* Violation / Fullscreen / Non-Punitive Lease Recovery Banners */}
      {leaseConflict && !isSuspended && (
        <div className="shrink-0 bg-blue-500/15 border-b border-blue-500/30 px-4 py-2 text-xs text-blue-900 dark:text-blue-200 flex items-center justify-between gap-2">
          <span className="font-medium">
            This assessment session is currently active in another tab or browser. No violation was recorded.
          </span>
          <Button size="sm" variant="outline" className="h-7 text-xs shrink-0" onClick={() => void takeOverLease()}>
            Resume in this tab
          </Button>
        </div>
      )}

      {violationBanner && (
        <div className="shrink-0 bg-destructive/15 border-b border-destructive/30 px-4 py-2 text-xs text-destructive font-medium flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{violationBanner}</span>
        </div>
      )}

      {/* Participant Early Completion Banner (other teammates/opponents may keep competing) */}
      {participantCompleted && (
        <div className="shrink-0 bg-emerald-500/15 border-b border-emerald-500/30 px-4 py-2 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
          <span className="font-semibold">
            All battle questions completed! Your score is locked and finalized. Rankings are provisional until all participants finish or time expires.
          </span>
          <Button size="sm" variant="outline" className="h-7 text-xs shrink-0" onClick={() => navigate(`/student/battles/${battleId}/details`)}>
            <Eye className="h-3 w-3 mr-1" /> View Results
          </Button>
        </div>
      )}

      {!isFullscreen && !participantCompleted && (
        <div className="shrink-0 bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
          <span className="font-medium">
            Fullscreen mode is mandatory during active battles. Run and Submit are disabled until fullscreen is active.
          </span>
          <Button size="sm" variant="outline" className="h-7 text-xs shrink-0" onClick={() => void requestFullscreenSafe()}>
            <Maximize2 className="h-3 w-3 mr-1" /> Enter Fullscreen
          </Button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
        {/* Left: Question Statement (Markdown) */}
        <div className="lg:col-span-5 border-r border-border flex flex-col min-h-0 overflow-hidden">
          <div className="shrink-0 border-b border-border px-4 py-2 flex flex-wrap items-center gap-2 bg-muted/20">
            {questions.map((q: any, i: number) => (
              <button
                key={q.id}
                type="button"
                onClick={() => setSelectedQuestionId(q.id)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  currentQuestion?.id === q.id
                    ? "border-[#FF6D24] bg-[#FF6D24]/10 text-foreground"
                    : q.isCompleted
                    ? "border-emerald-500/50 text-emerald-700"
                    : "border-border text-muted-foreground hover:bg-secondary"
                }`}
              >
                Q{i + 1}
                {q.isCompleted && <CheckCircle2 className="inline ml-1 h-3 w-3" />}
                {q.isCurrent && !q.isCompleted && <Circle className="inline ml-1 h-3 w-3" />}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {currentQuestion ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-bold text-foreground">{currentQuestion.title}</h2>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge variant="outline">{currentQuestion.difficulty}</Badge>
                    <Badge variant="secondary">{currentQuestion.battlePoints ?? 10} Battle Pts</Badge>
                  </div>
                </div>

                <MarkdownContent text={currentQuestion.description} />

                {currentQuestion.inputFormat && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Input Format</h3>
                    <MarkdownContent text={currentQuestion.inputFormat} />
                  </div>
                )}

                {currentQuestion.outputFormat && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Output Format</h3>
                    <MarkdownContent text={currentQuestion.outputFormat} />
                  </div>
                )}

                {currentQuestion.constraints && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Constraints</h3>
                    <MarkdownContent text={currentQuestion.constraints} />
                  </div>
                )}

                {Array.isArray(currentQuestion.examples) && currentQuestion.examples.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Sample Test Cases
                    </h3>
                    {currentQuestion.examples.map((ex: any, idx: number) => (
                      <div key={ex.id || idx} className="rounded-md border border-border bg-muted/20 p-2.5 text-xs space-y-1.5 font-mono">
                        <div>
                          <span className="text-[11px] font-sans font-semibold text-muted-foreground">Input:</span>
                          <pre className="whitespace-pre-wrap text-[11px] mt-0.5">{ex.input || "(empty)"}</pre>
                        </div>
                        <div>
                          <span className="text-[11px] font-sans font-semibold text-muted-foreground">Expected Output:</span>
                          <pre className="whitespace-pre-wrap text-[11px] mt-0.5">{ex.expectedOutput}</pre>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Loading battle questions...</p>
            )}
          </div>
        </div>

        {/* Right: Editor + Interactive Console + Live Scoreboard */}
        <div className="lg:col-span-7 flex flex-col min-h-0 overflow-hidden">
          {/* Action Toolbar */}
          <div className="shrink-0 border-b border-border bg-muted/30 px-3 py-1.5 flex items-center justify-between gap-2">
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

            <div className="flex items-center gap-2">
              {running ? (
                <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={() => void stopInteractive()}>
                  <Square className="h-3 w-3 mr-1" /> Stop
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={executionLocked || !code.trim()}
                  onClick={() => void handleRunInteractive()}
                >
                  <Terminal className="h-3 w-3 mr-1" /> Run
                </Button>
              )}

              <Button
                size="sm"
                variant="orange"
                className="h-7 text-xs"
                disabled={executionLocked || submitting || !code.trim() || !currentQuestion || submitMutation.isPending}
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

          {/* Monaco Editor */}
          <div className="flex-1 min-h-0">
            <CodeEditorPane
              key={`${currentQuestion?.id || "none"}-${language}-${editorResetKey.current}`}
              modelPath={`file:///battle/${battleId}/${user.id}/${language}.${
                LANGUAGES.find((l) => l.id === language)?.ext || "py"
              }`}
              language={toMonacoLanguage(language)}
              value={code}
              onChange={handleCodeChange}
              themeMode="dark"
              fontSize={14}
              wordWrap={true}
              readOnly={isSuspended}
              allowClipboard={false}
              onClipboardViolation={reportClipboardViolation}
              onRunShortcut={() => void handleRunInteractive()}
              onSaveShortcut={() => {}}
            />
          </div>

          {/* Bottom Split: Test Cases / Interactive Console & Live Scoreboard */}
          <div className="h-64 shrink-0 border-t border-border grid grid-cols-1 md:grid-cols-2 min-h-0">
            <div className="border-r border-border flex flex-col min-h-0 bg-card">
              <div className="shrink-0 px-2 border-b border-border flex items-center justify-between gap-2 bg-muted/20">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setBottomTab("testcases")}
                    className={`border-b-2 px-2.5 py-1.5 text-[11px] font-medium transition ${
                      bottomTab === "testcases" ? "border-[#FF7F50] text-foreground" : "border-transparent text-muted-foreground"
                    }`}
                  >
                    Test Cases
                  </button>
                  <button
                    type="button"
                    onClick={() => setBottomTab("console")}
                    className={`border-b-2 px-2.5 py-1.5 text-[11px] font-medium transition ${
                      bottomTab === "console" ? "border-[#FF7F50] text-foreground" : "border-transparent text-muted-foreground"
                    }`}
                  >
                    Interactive Console (E2B)
                  </button>
                </div>
                {running && <span className="text-[10px] font-semibold text-emerald-500">Running</span>}
              </div>

              {bottomTab === "testcases" ? (
                <div className="flex-1 min-h-0 overflow-y-auto p-2.5">
                  <TestCasePanel
                    storageScope={`battle:${battleId}:${user.id}:${currentQuestion?.questionId || currentQuestion?.id || "none"}`}
                    publicCases={Array.isArray(currentQuestion?.examples) ? currentQuestion.examples : []}
                    code={code}
                    language={language}
                    disabled={executionLocked || running || submitting}
                    onRunInteractive={() => {
                      setBottomTab("console");
                      void handleRunInteractive();
                    }}
                  />
                </div>
              ) : (
                <div className="flex-1 flex flex-col min-h-0 bg-[#0F0F12]">
                  <div className="flex-1 min-h-0 p-1">
                    <Suspense fallback={<div className="p-2 text-xs text-zinc-400">Loading console...</div>}>
                      <InteractiveTerminal
                        outputText={output}
                        interactiveActive={running}
                        themeMode="dark"
                        onSendData={(chunk) => {
                          if (!running) return;
                          const data = String(chunk);
                          if (data === "\x04") {
                            xtermLineBufferRef.current = "";
                            void sendStdinToSession("");
                            return;
                          }
                          setOutput((prev) => prev + data);
                          xtermLineBufferRef.current += data;
                          if (data.includes("\n") || data.includes("\r")) {
                            const line = xtermLineBufferRef.current.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
                            xtermLineBufferRef.current = "";
                            void sendStdinToSession(line);
                          }
                        }}
                      />
                    </Suspense>
                  </div>
                  {running && (
                    <form
                      className="shrink-0 flex items-center gap-1 border-t border-zinc-800 px-2 py-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void sendStdinToSession(stdinLine + "\n");
                        setOutput((prev) => prev + stdinLine + "\n");
                        setStdinLine("");
                      }}
                    >
                      <input
                        value={stdinLine}
                        onChange={(e) => setStdinLine(e.target.value)}
                        onPaste={(e) => {
                          e.preventDefault();
                          reportClipboardViolation("PASTE_ATTEMPT", "Blocked paste into battle console input");
                        }}
                        onCopy={(e) => {
                          e.preventDefault();
                          reportClipboardViolation("COPY_ATTEMPT", "Blocked copy from battle console input");
                        }}
                        onCut={(e) => {
                          e.preventDefault();
                          reportClipboardViolation("CUT_ATTEMPT", "Blocked cut from battle console input");
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          reportClipboardViolation("DRAG_DROP_ATTEMPT", "Blocked drop into battle console input");
                        }}
                        onBeforeInput={(e: any) => {
                          const match = matchBlockedBeforeInputType(String(e?.nativeEvent?.inputType || ""));
                          if (match) {
                            e.preventDefault();
                            reportClipboardViolation(match.type, match.description);
                          }
                        }}
                        onKeyDown={(e) => {
                          const match = matchBlockedClipboardShortcut(e);
                          if (match) {
                            e.preventDefault();
                            e.stopPropagation();
                            reportClipboardViolation(match.type, match.description);
                          }
                        }}
                        onContextMenu={(e) => e.preventDefault()}
                        placeholder="Type runtime input and press Enter..."
                        className="flex-1 bg-transparent text-xs text-zinc-100 outline-none font-mono"
                      />
                      <Button type="submit" size="sm" variant="secondary" className="h-6 text-[11px]">
                        Send
                      </Button>
                    </form>
                  )}
                </div>
              )}
            </div>

            <div className="overflow-y-auto bg-card">
              <ScoreboardTable rows={scoreboard} viewerId={user.id} compact />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ScoreboardTable({
  rows,
  viewerId,
  compact = false,
}: {
  rows: any[];
  viewerId?: string;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "" : "rounded-lg border border-border bg-card"}>
      <div className="px-3 py-2 border-b border-border flex items-center gap-2 text-xs font-semibold">
        <Trophy className="h-3.5 w-3.5 text-yellow-500" /> Live Scoreboard
      </div>
      {rows.length === 0 ? (
        <p className="px-3 py-3 text-xs text-muted-foreground">No participants yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-[11px]">
            <thead>
              <tr className="border-b border-border text-left text-muted-foreground whitespace-nowrap">
                <th className="px-2 py-1.5 font-medium">Rank</th>
                <th className="px-2 py-1.5 font-medium">Player</th>
                <th className="px-2 py-1.5 font-medium">Reg No</th>
                <th className="px-2 py-1.5 font-medium">Team</th>
                <th className="px-2 py-1.5 font-medium text-right">Score</th>
                <th className="px-2 py-1.5 font-medium text-right">Solved</th>
                <th className="px-2 py-1.5 font-medium text-right">Time</th>
                <th className="px-2 py-1.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p: any, i: number) => {
                const rawState = p.completionStatus || p.lastSubmissionStatus || "CODING";
                const statusLabel =
                  rawState === "COMPLETED"
                    ? "Completed"
                    : rawState === "TIME_EXPIRED"
                    ? "Time Expired"
                    : rawState === "EVALUATING"
                    ? "Evaluating"
                    : rawState === "CODING"
                    ? "Coding"
                    : String(rawState).replace(/_/g, " ");
                const isAcc = rawState === "COMPLETED" || p.lastSubmissionStatus === "ACCEPTED";
                const isFail =
                  rawState === "TIME_EXPIRED" ||
                  ["WRONG_ANSWER", "COMPILATION_ERROR", "RUNTIME_ERROR", "TIME_LIMIT_EXCEEDED", "SYSTEM_ERROR"].includes(
                    String(p.lastSubmissionStatus || "")
                  );
                const displayMs = typeof p.timeTakenMs === "number" ? p.timeTakenMs : p.totalPenalty ?? 0;
                return (
                  <tr
                    key={p.userId || i}
                    className={`border-b border-border/50 whitespace-nowrap ${
                      p.userId === viewerId ? "bg-accent/40 font-semibold" : ""
                    }`}
                  >
                    <td className="px-2 py-1.5 font-mono">#{p.rank ?? i + 1}</td>
                    <td className="px-2 py-1.5 max-w-[140px] truncate" title={p.fullName || p.user?.fullName || "Unknown"}>
                      {p.fullName || p.user?.fullName || "Unknown"}
                      {p.isWinner && <Trophy className="inline ml-1 h-3 w-3 text-yellow-500" />}
                    </td>
                    <td className="px-2 py-1.5 font-mono text-muted-foreground">
                      {p.registrationNumber || p.user?.registrationNumber || "-"}
                    </td>
                    <td className="px-2 py-1.5 font-mono">{p.team || "A"}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{p.score ?? 0}</td>
                    <td className="px-2 py-1.5 text-right font-mono">
                      {p.problemsSolved ?? 0}
                      {typeof p.totalQuestions === "number" && p.totalQuestions > 0 ? `/${p.totalQuestions}` : ""}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono">
                      {displayMs ? `${(displayMs / 1000).toFixed(1)}s` : "0s"}
                    </td>
                    <td className="px-2 py-1.5">
                      <span
                        className={`text-[10px] font-medium ${
                          isAcc
                            ? "text-emerald-600 dark:text-emerald-400"
                            : isFail
                            ? "text-destructive"
                            : "text-muted-foreground"
                        }`}
                      >
                        {statusLabel}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
