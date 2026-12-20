import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  Expand,
  Moon,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Settings2,
  ShieldAlert,
  Square,
  Sun,
  Terminal,
  Trash2,
} from "lucide-react";
import { api } from "@/services/api";
import { useThemeStore } from "@/stores/themeStore";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/components/ui/sonner";
import { StatusBadge } from "@/components/ui/status-badge";
import { CodeEditorPane } from "./compiler/CodeEditorPane";
import { useCompilerStatus } from "./compiler/useCompilerStatus";
import { getSocket } from "@/services/socket";

const InteractiveTerminal = lazy(() =>
  import("./compiler/InteractiveTerminal").then((m) => ({ default: m.InteractiveTerminal }))
);
import { useAssessmentGuard } from "@/hooks/useAssessmentGuard";
import { FullscreenArtifactModal, type ArtifactItem } from "./compiler/FullscreenArtifactModal";
import type { ExecutionHistoryEntry } from "./compiler/ExecutionHistoryPanel";

const AiAssistantDrawer = lazy(() =>
  import("./compiler/AiAssistantDrawer").then((m) => ({ default: m.AiAssistantDrawer }))
);
const ExecutionHistoryPanel = lazy(() =>
  import("./compiler/ExecutionHistoryPanel").then((m) => ({ default: m.ExecutionHistoryPanel }))
);

type ConsoleTab = "console" | "testcases" | "results" | "problems" | "history" | "graphs";

const LANGUAGES = [
  { id: "PYTHON", label: "Python 3", ext: "py", apiLang: "PYTHON" },
  { id: "PYTHON_ML", label: "Python ML", ext: "py", apiLang: "PYTHON" },
  { id: "C", label: "C (GCC)", ext: "c", apiLang: "C" },
  { id: "CPP", label: "C++ 17", ext: "cpp", apiLang: "CPP" },
  { id: "JAVA", label: "Java 21", ext: "java", apiLang: "JAVA" },
  { id: "JAVASCRIPT", label: "JavaScript", ext: "js", apiLang: "JAVASCRIPT" },
] as const;

const LAYOUT_PREF_KEY = "rgmcse-compiler-layout-v2";

function getStarterCodeForContext(problemObj: any, lang: string, hasProblemId: boolean): string {
  if (!hasProblemId) return "";
  const sc = problemObj?.starterCode;
  if (!sc) return "";
  if (typeof sc === "string") return sc;
  if (typeof sc === "object") {
    return sc[lang] || sc[lang.toUpperCase()] || sc[lang.toLowerCase()] || "";
  }
  return "";
}

function loadLayoutPrefs() {
  try {
    const raw = localStorage.getItem(LAYOUT_PREF_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function mapExecStateLabel(status?: string): string {
  switch (status) {
    case "QUEUED":
      return "Queued";
    case "COMPILING":
      return "Compiling";
    case "PROCESSING":
    case "RUNNING":
      return "Running";
    case "WAITING_FOR_INPUT":
      return "Waiting for input";
    case "ACCEPTED":
    case "COMPLETED":
      return "Completed";
    case "CANCELLED":
    case "STOPPED":
      return "Cancelled";
    case "INFRASTRUCTURE_ERROR":
    case "SYSTEM_ERROR":
      return "Infrastructure Error";
    case "COMPILATION_ERROR":
      return "Compilation Error";
    case "RUNTIME_ERROR":
      return "Runtime Error";
    case "TIME_LIMIT_EXCEEDED":
    case "TIMED_OUT":
      return "Time Limit Exceeded";
    case "MEMORY_LIMIT_EXCEEDED":
      return "Memory Limit Exceeded";
    case "WRONG_ANSWER":
      return "Wrong Answer";
    default:
      return status || "Ready";
  }
}

export function CompilerWorkspacePage() {
  const [searchParams] = useSearchParams();
  const problemId = searchParams.get("problemId");
  const { theme, toggleTheme } = useThemeStore();
  const { student, user } = useAuthStore();
  const themeMode: "light" | "dark" = theme === "dark" ? "dark" : "light";

  const initialPrefs = useRef(loadLayoutPrefs()).current;

  const isLabModeParam = searchParams.get("labMode") === "1";
  const subjectParam = (searchParams.get("subject") || "").toUpperCase();
  const studentKey = student?.id || user?.id || "anon";
  const workspaceScope = isLabModeParam ? "lab" : "practice";
  const problemScope = problemId || "sandbox";

  const [language, setLanguage] = useState<string>(() => {
    if (subjectParam === "ML") return "PYTHON_ML";
    return initialPrefs.language || "PYTHON";
  });
  const getStorageKey = useCallback(
    (lang: string) => `rgmcse-code-${studentKey}-${workspaceScope}-${problemScope}-${lang}`,
    [studentKey, workspaceScope, problemScope]
  );
  const [code, setCode] = useState<string>(() => {
    const initLang = subjectParam === "ML" ? "PYTHON_ML" : initialPrefs.language || "PYTHON";
    const key = `rgmcse-code-${student?.id || user?.id || "anon"}-${isLabModeParam ? "lab" : "practice"}-${problemId || "sandbox"}-${initLang}`;
    return localStorage.getItem(key) ?? "";
  });
  const [batchStdin, setBatchStdin] = useState<string>("");
  const [batchInputModalOpen, setBatchInputModalOpen] = useState<boolean>(false);
  const [fontSize, setFontSize] = useState<number>(Number(initialPrefs.fontSize) || 14);
  const [wordWrap, setWordWrap] = useState<boolean>(Boolean(initialPrefs.wordWrap));
  const [leftWidthPct, setLeftWidthPct] = useState<number>(Number(initialPrefs.leftWidthPct) || 32);
  const [leftCollapsed, setLeftCollapsed] = useState<boolean>(Boolean(initialPrefs.leftCollapsed));
  const [consoleHeightPx, setConsoleHeightPx] = useState<number>(Number(initialPrefs.consoleHeightPx) || 240);
  const [consoleCollapsed, setConsoleCollapsed] = useState<boolean>(Boolean(initialPrefs.consoleCollapsed));
  const [activeTab, setActiveTab] = useState<ConsoleTab>(initialPrefs.activeTab || "console");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  // Interactive & execution state
  const [execState, setExecState] = useState<string>("Ready");
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [consoleText, setConsoleText] = useState<string>("");
  const [terminalInput, setTerminalInput] = useState<string>("");
  const [execResult, setExecResult] = useState<any>(null);
  const [execError, setExecError] = useState<string | null>(null);
  const [history, setHistory] = useState<ExecutionHistoryEntry[]>([]);
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [fullscreenModal, setFullscreenModal] = useState<{
    open: boolean;
    mode: "graph" | "text";
    title: string;
    index?: number;
  }>({ open: false, mode: "text", title: "" });

  const interactiveIdRef = useRef<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<"horizontal" | "vertical" | null>(null);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);
  const fullscreenEnteredRef = useRef<boolean>(false);

  const compilerStatus = useCompilerStatus();

  const { data: policy } = useQuery({
    queryKey: ["assessment-policy"],
    queryFn: async () => (await api.get("/portal/assessment/policy")).data?.data,
    refetchInterval: 30000,
    retry: 1,
  });

  const { data: problem } = useQuery({
    queryKey: ["problem-detail", problemId],
    queryFn: async () => (await api.get(`/problems/${problemId}`)).data?.data,
    enabled: Boolean(problemId),
    retry: 1,
  });

  const mode: "PRACTICE" | "LAB" | "CONTEST" = policy?.mode === "CONTEST" ? "CONTEST" : policy?.mode === "LAB" || isLabModeParam ? "LAB" : "PRACTICE";
  const isRestricted = mode === "LAB" || mode === "CONTEST";
  const isPracticeMonitored = mode === "PRACTICE" && Boolean(policy?.antiCheatingEnabled);
  const allowAi = !isRestricted && policy?.allowAi !== false;

  const availableLanguages = LANGUAGES.filter((l) => {
    if (Array.isArray(problem?.allowedLanguages) && problem.allowedLanguages.length > 0) {
      const allowedSet = new Set(problem.allowedLanguages.map((x: string) => x.toUpperCase()));
      if (allowedSet.has("PYTHON") && l.id === "PYTHON_ML") return subjectParam === "ML";
      return allowedSet.has(l.id) || allowedSet.has(l.apiLang);
    }
    if (subjectParam === "ML") {
      return l.id === "PYTHON_ML" || l.id === "PYTHON";
    }
    return true;
  });

  const {
    violationCount,
    maxViolations,
    isSuspended,
    violationBanner,
    isFullscreen,
    fullscreenRequired,
    reportFullscreenState,
  } = useAssessmentGuard({
    policy,
    code,
    language,
    problemId,
    isExecuting: running || submitting,
  });

  useEffect(() => {
    if (!allowAi && aiOpen) setAiOpen(false);
  }, [allowAi, aiOpen]);

  // --- Automatic Fullscreen on Entry ---
  // When the compiler page loads, immediately request fullscreen using the initial
  // user activation from the navigation click. If fullscreen is rejected or the
  // student arrives via direct URL, the Enter Fullscreen button is shown.
  useEffect(() => {
    const el = document.documentElement;
    const requestFullscreen = async () => {
      if (fullscreenEnteredRef.current) return;
      if (document.fullscreenElement) {
        fullscreenEnteredRef.current = true;
        setIsFullscreenGuard(true);
        return;
      }
      try {
        if (el.requestFullscreen) {
          await el.requestFullscreen();
        } else if ((el as any).webkitRequestFullscreen) {
          await (el as any).webkitRequestFullscreen();
        } else if ((el as any).msRequestFullscreen) {
          await (el as any).msRequestFullscreen();
        }
        fullscreenEnteredRef.current = true;
        setIsFullscreenGuard(true);
      } catch {
        // Fullscreen rejected — Enter Fullscreen button will be shown
        fullscreenEnteredRef.current = false;
      }
    };

    // Only auto-request if policy requires fullscreen and we haven't tried yet
    if (fullscreenRequired && !fullscreenEnteredRef.current && !document.fullscreenElement) {
      void requestFullscreen();
    }

    return () => {};
  }, [fullscreenRequired]);

  // Local fullscreen state guard (synced with useAssessmentGuard via reportFullscreenState)
  const [isFullscreenGuard, setIsFullscreenGuard] = useState<boolean>(Boolean(document.fullscreenElement));

  // Sync fullscreen state with the hook
  useEffect(() => {
    const onFullscreenChange = () => {
      const nowInFullscreen = Boolean(document.fullscreenElement);
      setIsFullscreenGuard(nowInFullscreen);
      void reportFullscreenState(nowInFullscreen);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    setIsFullscreenGuard(Boolean(document.fullscreenElement));
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, [reportFullscreenState]);

  // Enter fullscreen - called from mandatory Enter Fullscreen button
  const enterFullscreen = useCallback(async () => {
    const el = document.documentElement;
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if ((el as any).webkitRequestFullscreen) {
        await (el as any).webkitRequestFullscreen();
      } else if ((el as any).msRequestFullscreen) {
        await (el as any).msRequestFullscreen();
      }
      fullscreenEnteredRef.current = true;
      setIsFullscreenGuard(true);
      void reportFullscreenState(true);
    } catch (err) {
      toast.error("Failed to enter fullscreen. Please grant fullscreen permission in your browser.");
    }
  }, [reportFullscreenState]);

  // Exit fullscreen
  const exitFullscreen = useCallback(() => {
    if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    } else if ((document as any).webkitExitFullscreen) {
      (document as any).webkitExitFullscreen().catch(() => {});
    } else if ((document as any).msExitFullscreen) {
      (document as any).msExitFullscreen().catch(() => {});
    }
    fullscreenEnteredRef.current = false;
    setIsFullscreenGuard(false);
    void reportFullscreenState(false);
  }, [reportFullscreenState]);

  useEffect(() => {
    try {
      localStorage.setItem(
        LAYOUT_PREF_KEY,
        JSON.stringify({
          language,
          fontSize,
          wordWrap,
          leftWidthPct,
          leftCollapsed,
          consoleHeightPx,
          consoleCollapsed,
          activeTab,
        })
      );
    } catch {}
  }, [language, fontSize, wordWrap, leftWidthPct, leftCollapsed, consoleHeightPx, consoleCollapsed, activeTab]);

  // Code load & debounced autosave (scoped by student + workspace + problem + language)
  const storageKey = getStorageKey(language);
  useEffect(() => {
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    const saved = localStorage.getItem(storageKey);
    setCode(saved !== null ? saved : getStarterCodeForContext(problem, language, Boolean(problemId)));
  }, [storageKey, language, problem?.id, problemId]);

  useEffect(() => {
    setConsoleText("");
    setExecResult(null);
    setExecError(null);
    setExecState("Ready");
  }, [problemId]);

  const handleLanguageChange = useCallback(
    (nextLang: string) => {
      if (nextLang === language) return;
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      localStorage.setItem(getStorageKey(language), code);
      setLanguage(nextLang);
      const nextSaved = localStorage.getItem(getStorageKey(nextLang));
      setCode(
        nextSaved !== null
          ? nextSaved
          : getStarterCodeForContext(problem, nextLang, Boolean(problemId))
      );
      setConsoleText("");
      setExecResult(null);
      setExecError(null);
      setExecState("Ready");
    },
    [language, code, getStorageKey, problem, problemId]
  );

  const handleCodeChange = useCallback(
    (next: string) => {
      setCode(next);
      const targetKey = storageKey;
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = window.setTimeout(() => {
        localStorage.setItem(targetKey, next);
        setSavedAt(new Date().toLocaleTimeString());
      }, 400);
    },
    [storageKey]
  );

  const handleManualSave = useCallback(() => {
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    localStorage.setItem(storageKey, code);
    setSavedAt(new Date().toLocaleTimeString());
    toast.success("Code saved locally");
  }, [storageKey, code]);

  function handleReset() {
    const starter = getStarterCodeForContext(problem, language, Boolean(problemId));
    setCode(starter);
    localStorage.setItem(storageKey, starter);
    setConsoleText("");
    setExecResult(null);
    setExecError(null);
    setExecState("Ready");
  }

  function handleDownload() {
    if (isRestricted) return;
    const langMeta = LANGUAGES.find((l) => l.id === language) || LANGUAGES[0];
    const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `solution.${langMeta.ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const handleRun = useCallback(async (overrideStdin?: string) => {
    // Mandatory fullscreen enforcement: execution is disabled outside fullscreen
    if (fullscreenRequired && !isFullscreenGuard) {
      await enterFullscreen();
      if (!document.fullscreenElement) {
        toast.warning("Browser fullscreen is required to run code in this session.");
        return;
      }
    }
    if (running || submitting || isSuspended || !compilerStatus.canExecute) return;
    if (!compilerStatus.interactiveSupported && typeof overrideStdin !== "string") {
      setBatchInputModalOpen(true);
      return;
    }
    const langMeta = LANGUAGES.find((l) => l.id === language) || LANGUAGES[0];
    stopPolling();
    setRunning(true);
    setConsoleCollapsed(false);
    setActiveTab("console");
    setExecState("Starting");
    setConsoleText("");
    setExecError(null);
    setExecResult(null);

    const finalizeRun = (d: any, initialText = "") => {
      stopPolling();
      interactiveIdRef.current = null;
      setRunning(false);
      const mapped = mapExecStateLabel(d?.status);
      setExecState(mapped);
      setExecResult(d);
      const chunkText = Array.isArray(d?.chunks) ? d.chunks.map((c: any) => c.text).join("") : "";
      const hasExitCode = typeof d?.exitCode === "number";
      const timeSuffix = typeof d?.executionTimeMs === "number" ? ` (${d.executionTimeMs} ms)` : "";
      const footer =
        d?.status === "COMPLETED" ||
        d?.status === "RUNTIME_ERROR" ||
        d?.status === "TIME_LIMIT_EXCEEDED" ||
        d?.status === "MEMORY_LIMIT_EXCEEDED"
          ? hasExitCode
            ? `\nProcess finished (${mapped}, exit code ${d.exitCode})${timeSuffix}.`
            : `\nProcess finished (${mapped})${timeSuffix}.`
          : "";
      if (chunkText || footer) {
        setConsoleText((prev) => (prev || initialText) + chunkText + footer);
      }
      if (Array.isArray(d?.artifacts) && d.artifacts.length > 0) {
        setActiveTab("graphs");
      }
      setHistory((prev) => [
        {
          id: `${Date.now()}`,
          timestamp: new Date().toISOString(),
          language: langMeta.label,
          status: mapped,
          executionTimeMs: d?.executionTimeMs,
          stdoutPreview: (initialText + chunkText).slice(0, 100),
        },
        ...prev.slice(0, 19),
      ]);
    };

    try {
      if (!compilerStatus.interactiveSupported) {
        const runRes = await api.post("/compiler/run", {
          language: langMeta.apiLang,
          code,
          stdin: typeof overrideStdin === "string" ? overrideStdin : "",
          problemId: problemId || undefined,
        });
        const d = runRes.data?.data;
        if (d?.status === "COMPILATION_ERROR") {
          setExecState("Compilation Error");
          setExecResult({ compileOutput: d.compileOutput });
          setConsoleText(d.compileOutput || "Compilation failed");
          setRunning(false);
          return;
        }
        const out = [d?.stdout, d?.stderr].filter(Boolean).join("\n");
        finalizeRun(
          {
            ...d,
            status: d?.status === "ACCEPTED" ? "COMPLETED" : d?.status,
            executionTimeMs: d?.executionTime,
            chunks: [],
          },
          out
        );
        return;
      }

      const startRes = await api.post("/compiler/interactive/start", {
        language: langMeta.apiLang,
        code,
        stdin: batchStdin,
      });
      const data = startRes.data?.data;
      if (data?.status === "COMPILATION_ERROR") {
        setExecState("Compilation Error");
        setExecResult({ compileOutput: data.compileOutput });
        setConsoleText(data.compileOutput || "Compilation failed");
        setRunning(false);
        return;
      }

      const initialChunksText = Array.isArray(data?.chunks)
        ? data.chunks.map((c: any) => c.text).join("")
        : "";
      if (initialChunksText) {
        setConsoleText(initialChunksText);
      }

      if (data?.status && data.status !== "RUNNING" && data.status !== "COMPILING") {
        finalizeRun({ ...data, chunks: [] }, initialChunksText);
        return;
      }

      setExecState("Running");
      const sid = data?.sessionId;
      if (!sid) {
        setRunning(false);
        setExecState("Infrastructure Error");
        setExecError("Execution session failed to initialize.");
        return;
      }
      interactiveIdRef.current = sid;
      let cursor = Number(data?.nextCursor ?? data?.chunks?.length ?? 0);
      let consecutiveErrors = 0;

      // Real-time Socket.IO streaming (with polling fallback)
      const accessToken = useAuthStore.getState().token || undefined;
      const sock = accessToken ? getSocket(accessToken) : null;
      const onSockOutput = (ev: any) => {
        if (ev?.sessionId !== sid || !ev?.chunk) return;
        if (typeof ev.chunk.seq === "number" && ev.chunk.seq < cursor) return;
        cursor = Math.max(cursor, (ev.chunk.seq ?? cursor) + 1);
        setConsoleText((prev) => prev + String(ev.chunk.text || ""));
      };
      const onSockExit = (ev: any) => {
        if (ev?.sessionId !== sid) return;
        sock?.off("compiler:output", onSockOutput);
        sock?.off("compiler:exit", onSockExit);
        finalizeRun({ ...ev, chunks: [] });
      };
      if (sock) {
        sock.on("compiler:output", onSockOutput);
        sock.on("compiler:exit", onSockExit);
        sock.emit("compiler:join", { sessionId: sid, cursor });
      }

      const scheduleNextPoll = () => {
        if (!interactiveIdRef.current) return;
        pollTimerRef.current = window.setTimeout(async () => {
          const activeSid = interactiveIdRef.current;
          if (!activeSid) return;
          try {
            const outRes = await api.get(`/compiler/interactive/${activeSid}/output?cursor=${cursor}`);
            const d = outRes.data?.data;
            consecutiveErrors = 0;
            if (!d) {
              scheduleNextPoll();
              return;
            }
            if (Array.isArray(d.chunks) && d.chunks.length > 0) {
              const added = d.chunks.map((c: any) => c.text).join("");
              setConsoleText((prev) => prev + added);
              cursor = d.nextCursor;
            }
            if (d.status !== "RUNNING" && d.status !== "COMPILING") {
              finalizeRun({ ...d, chunks: [] });
              return;
            }
            scheduleNextPoll();
          } catch (pollErr: any) {
            consecutiveErrors += 1;
            if (consecutiveErrors >= 3 || pollErr?.response?.status === 403 || pollErr?.response?.status === 404) {
              stopPolling();
              interactiveIdRef.current = null;
              setRunning(false);
              setExecState("Infrastructure Error");
              setExecError(
                pollErr?.response?.data?.message ||
                  "Lost connection to compiler engine while streaming output."
              );
              return;
            }
            scheduleNextPoll();
          }
        }, 500);
      };

      scheduleNextPoll();
    } catch (err: any) {
      setRunning(false);
      if (err?.response?.status === 503) {
        setExecState("Infrastructure Error");
        setExecError("Compiler execution is temporarily unavailable. Please try again later.");
      } else {
        setExecState("Infrastructure Error");
        setExecError(err?.response?.data?.message || err?.response?.data?.error || "Execution failed.");
      }
    }
  }, [running, submitting, isSuspended, compilerStatus.canExecute, language, code, batchStdin, stopPolling, fullscreenRequired, isFullscreenGuard, enterFullscreen]);

  const handleSendTerminalInput = useCallback(
    async (eof = false) => {
      const sid = interactiveIdRef.current;
      if (!sid || !running) return;
      const line = terminalInput + (eof ? "" : "\n");
      setConsoleText((prev) => prev + line);
      setTerminalInput("");
      try {
        await api.post(`/compiler/interactive/${sid}/stdin`, { input: line, eof });
      } catch {
        toast.error("Failed to send input to running program");
      }
    },
    [running, terminalInput]
  );

  const handleStop = useCallback(async () => {
    stopPolling();
    if (interactiveIdRef.current) {
      const sid = interactiveIdRef.current;
      interactiveIdRef.current = null;
      try {
        await api.post(`/compiler/interactive/${sid}/stop`);
      } catch {}
    }
    if (activeJobIdRef.current) {
      const jid = activeJobIdRef.current;
      activeJobIdRef.current = null;
      try {
        await api.delete(`/compiler/jobs/${jid}`);
      } catch {}
    }
    setRunning(false);
    setSubmitting(false);
    setExecState("Cancelled");
  }, [stopPolling]);

  async function handleSubmit() {
    // Mandatory fullscreen enforcement: submission is disabled outside fullscreen
    if (fullscreenRequired && !isFullscreenGuard) {
      await enterFullscreen();
      if (!document.fullscreenElement) {
        toast.warning("Browser fullscreen is required to submit code in this session.");
        return;
      }
    }
    if (!problemId || isSuspended) {
      await handleRun();
      return;
    }
    if (running || submitting || !compilerStatus.canExecute) return;
    const langMeta = LANGUAGES.find((l) => l.id === language) || LANGUAGES[0];
    setSubmitting(true);
    setConsoleCollapsed(false);
    setActiveTab("results");
    setExecState("Queued");
    setExecError(null);
    setExecResult(null);
    try {
      const res = await api.post("/compiler/submit", {
        problemId,
        language: langMeta.apiLang,
        code,
        stdin: batchStdin,
      });
      const out = res.data?.data || res.data;
      activeJobIdRef.current = out?.jobId || out?.id || null;
      const subId = out?.submissionId;
      setExecResult(out);
      setExecState(mapExecStateLabel(out?.status || "QUEUED"));

      if (subId) {
        let finalSub: any = out;
        for (let attempt = 0; attempt < 30; attempt++) {
          await new Promise((r) => setTimeout(r, 700));
          const subRes = await api.get(`/compiler/submissions/${subId}`);
          finalSub = subRes.data?.data || finalSub;
          if (finalSub?.status && finalSub.status !== "QUEUED" && finalSub.status !== "PROCESSING") {
            break;
          }
        }
        setExecResult(finalSub);
        setExecState(mapExecStateLabel(finalSub?.status));
        if (finalSub?.status === "ACCEPTED") {
          toast.success(
            `Accepted! Obtained ${finalSub.obtainedMarks ?? finalSub.score ?? 0}/${
              finalSub.maxMarks ?? problem?.maxMarks ?? problem?.marks ?? 100
            } marks`
          );
        } else if (finalSub?.status === "SYSTEM_ERROR") {
          toast.error("Compiler infrastructure error — submission not penalized.");
        } else {
          toast.info(
            `Evaluated: ${finalSub.passedTestCases ?? 0}/${finalSub.totalTestCases ?? 0} passed (${
              finalSub.obtainedMarks ?? finalSub.score ?? 0
            } marks)`
          );
        }
      } else {
        toast.success("Submission queued for evaluation");
      }
    } catch (err: any) {
      setExecState("Submission Failed");
      setExecError(err?.response?.data?.message || err?.response?.data?.error || "Submission failed.");
    } finally {
      setSubmitting(false);
    }
  }

  const palette =
    themeMode === "dark"
      ? {
          appBg: "#141414",
          editorBg: "#1C1C1C",
          surface: "#242424",
          border: "#333333",
          text: "#F5F5F5",
          muted: "#A3A3A3",
          accent: "#FF6D24",
          success: "#22C55E",
          error: "#EF4444",
        }
      : {
          appBg: "#F7F6F3",
          editorBg: "#FFFFFF",
          surface: "#F0EFEB",
          border: "#E2DED3",
          text: "#292524",
          muted: "#857671",
          accent: "#FF6D24",
          success: "#15803D",
          error: "#DC2626",
        };

  const statusColor =
    compilerStatus.state === "Online"
      ? palette.success
      : compilerStatus.state === "Offline" || compilerStatus.state === "Unauthorized"
      ? palette.error
      : palette.accent;

  const regNo = student?.registrationNumber || user?.registrationNumber || "";
  const artifacts: ArtifactItem[] = Array.isArray(execResult?.artifacts) ? execResult.artifacts : [];

  // Fullscreen UI mode: when in browser fullscreen, hide sidebar and use full screen
  const isFullscreenUI = isFullscreenGuard;

  return (
    <div
      ref={rootRef}
      className={`flex min-h-[580px] flex-col overflow-hidden border ${isFullscreenUI ? "h-screen w-screen fixed inset-0 z-50" : "h-[calc(100vh-4.25rem)]"}`}
      style={{
        backgroundColor: palette.appBg,
        borderColor: palette.border,
        color: palette.text,
        position: isFullscreenUI ? "fixed" : "static",
        top: isFullscreenUI ? 0 : undefined,
        left: isFullscreenUI ? 0 : undefined,
        right: isFullscreenUI ? 0 : undefined,
        bottom: isFullscreenUI ? 0 : undefined,
        zIndex: isFullscreenUI ? 50 : undefined,
        overflow: isFullscreenUI ? "hidden" : "hidden",
      }}
    >
      {/* Watermark during monitored session */}
      {(isRestricted || isPracticeMonitored) && policy?.showWatermark && regNo && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 flex flex-wrap items-center justify-around gap-24 overflow-hidden select-none opacity-[0.04]"
        >
          {Array.from({ length: 12 }).map((_, i) => (
            <span key={i} className="text-2xl font-bold tracking-widest -rotate-45">
              {regNo}
            </span>
          ))}
        </div>
      )}

      {violationBanner && (
        <div
          className="flex items-center gap-2 border-b px-3 py-1.5 text-xs font-medium"
          style={{ borderColor: palette.error, color: palette.error, backgroundColor: palette.surface }}
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>{violationBanner}</span>
        </div>
      )}

      {fullscreenRequired && !isFullscreenGuard && (
        <div
          className="flex items-center gap-2 border-b px-3 py-1.5 text-xs font-medium"
          style={{ borderColor: palette.accent, color: palette.accent, backgroundColor: palette.surface }}
        >
          <span>⛶</span>
          <span>Browser fullscreen is required to run or submit code in this session.</span>
        </div>
      )}

      {/* Compact Top Toolbar */}
      <div
        className={`relative flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1.5 text-xs ${isFullscreenUI ? "px-4" : "px-2.5"}`}
        style={{ borderColor: palette.border, backgroundColor: palette.surface }}
      >
        {!isFullscreenUI && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setLeftCollapsed((c) => !c)}
              className="hidden lg:inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:border-[#FF6D24]"
              style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
              title="Toggle problem panel"
            >
              {leftCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
              <span>Problem</span>
            </button>

            <select
              aria-label="Programming language"
              value={language}
              onChange={(e) => handleLanguageChange(e.target.value)}
              className="rounded border px-2 py-1 text-xs font-medium outline-none focus:border-[#FF6D24]"
              style={{ borderColor: palette.border, backgroundColor: palette.editorBg, color: palette.text }}
            >
              {availableLanguages.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>

            <div
              className="inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium"
              style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
              title={compilerStatus.message}
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: statusColor }} />
              <span>{compilerStatus.state}</span>
              {(compilerStatus.state === "Offline" || compilerStatus.state === "Reconnecting") && (
                <button type="button" onClick={compilerStatus.retryNow} className="ml-1 hover:text-[#FF6D24]">
                  <RefreshCw className="h-3 w-3" />
                </button>
              )}
            </div>

            <span
              className="rounded border px-2 py-1 text-[11px] font-semibold uppercase"
              style={{ borderColor: palette.border, color: palette.muted }}
            >
              {mode}
            </span>

            {(isRestricted || isPracticeMonitored || violationCount > 0) && (
              <span
                className="rounded border px-2 py-1 text-[11px] font-semibold"
                style={{
                  borderColor: isSuspended ? palette.error : palette.border,
                  color: isSuspended ? palette.error : palette.text,
                  backgroundColor: palette.editorBg,
                }}
              >
                Violations: {violationCount}/{maxViolations}
              </span>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleManualSave}
            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            title="Save (Ctrl+S)"
          >
            <Save className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Save</span>
          </button>
          {!isRestricted && !isFullscreenUI && (
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:border-[#FF6D24]"
              style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
              title="Download source"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            title="Reset code"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          {fullscreenRequired && (
            <button
              type="button"
              onClick={() => (isFullscreenGuard ? exitFullscreen() : enterFullscreen())}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-semibold ${isFullscreenGuard ? "border-[#FF6D24] text-[#FF6D24]" : "hover:border-[#FF6D24]"}`}
              style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
              title={isFullscreenGuard ? "Exit Fullscreen" : "Enter Fullscreen (Mandatory)"}
              aria-label={isFullscreenGuard ? "Exit Fullscreen" : "Enter Fullscreen (Mandatory)"}
            >
              {isFullscreenGuard ? (
                <>
                  <span className="mr-1">□</span>
                  <span className="hidden md:inline">Restore</span>
                </>
              ) : (
                <>
                  <span className="mr-1">⛶</span>
                  <span className="hidden md:inline">Enter Fullscreen</span>
                </>
              )}
            </button>
          )}
          {!fullscreenRequired && (
            <button
              type="button"
              onClick={() => (isFullscreenGuard ? exitFullscreen() : enterFullscreen())}
              className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:border-[#FF6D24]"
              style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
              title={isFullscreenGuard ? "Exit Fullscreen" : "Enter Fullscreen"}
              aria-label={isFullscreenGuard ? "Exit Fullscreen" : "Enter Fullscreen"}
            >
              {isFullscreenGuard ? (
                <>
                  <span className="mr-1">□</span>
                  <span className="hidden md:inline">Restore</span>
                </>
              ) : (
                <>
                  <span className="mr-1">⛶</span>
                  <span className="hidden md:inline">Fullscreen</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={
              !compilerStatus.canExecute ||
              running ||
              submitting ||
              isSuspended ||
              (fullscreenRequired && !isFullscreenGuard)
            }
            className="inline-flex items-center gap-1 rounded bg-[#FF6D24] px-3 py-1 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            title={
              fullscreenRequired && !isFullscreenGuard
                ? "Enter Fullscreen before running (Ctrl+Enter)"
                : "Run Interactive Console (Ctrl+Enter)"
            }
          >
            {fullscreenRequired && !isFullscreenGuard ? (
              <>
                <span className="mr-1">⛶</span>
                <span className="hidden md:inline">Enter Fullscreen</span>
              </>
            ) : running ? (
              "Running..."
            ) : (
              <><Play className="h-3.5 w-3.5" /> <span className="hidden md:inline">Run</span></>
            )}
          </button>
          {(running || submitting) && (
            <button
              type="button"
              onClick={() => void handleStop()}
              className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-semibold"
              style={{ borderColor: palette.error, color: palette.error, backgroundColor: palette.editorBg }}
            >
              <Square className="h-3 w-3 fill-current" />
              Stop
            </button>
          )}
          {problemId && (
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={
                !compilerStatus.canExecute ||
                running ||
                submitting ||
                isSuspended ||
                (fullscreenRequired && !isFullscreenGuard)
              }
              className="inline-flex items-center gap-1 rounded px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
              style={{ backgroundColor: palette.success }}
              title={
                fullscreenRequired && !isFullscreenGuard
                  ? "Enter Fullscreen before submitting"
                  : "Submit for evaluation"
              }
            >
              {fullscreenRequired && !isFullscreenGuard ? (
                <>
                  <span className="mr-1">⛶</span>
                  <span className="hidden md:inline">Enter Fullscreen</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Submit</span>
                </>
              )}
            </button>
          )}
          {allowAi && (
            <button
              type="button"
              onClick={() => setAiOpen((o) => !o)}
              className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:border-[#FF6D24]"
              style={{ borderColor: aiOpen ? palette.accent : palette.border, backgroundColor: palette.editorBg }}
            >
              <Bot className="h-3.5 w-3.5 text-[#FF6D24]" />
              <span className="hidden lg:inline">AI</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex items-center rounded border p-1.5 hover:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            aria-label="Toggle theme"
          >
            {themeMode === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen((o) => !o)}
            className="inline-flex items-center rounded border p-1.5 hover:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            aria-label="Settings"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {settingsOpen && (
          <div
            className="absolute right-2 top-10 z-30 w-56 space-y-2 rounded border p-3 text-xs shadow-lg"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
          >
            <div className="flex items-center justify-between">
              <span>Font Size</span>
              <select
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="rounded border px-1.5 py-0.5 text-xs"
                style={{ borderColor: palette.border, backgroundColor: palette.surface }}
              >
                {[12, 13, 14, 15, 16, 18, 20].map((s) => (
                  <option key={s} value={s}>{s}px</option>
                ))}
              </select>
            </div>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Word Wrap</span>
              <input type="checkbox" checked={wordWrap} onChange={(e) => setWordWrap(e.target.checked)} />
            </label>
          </div>
        )}
      </div>

      {/* Main Layout: Left Problem Panel + Right Editor/Console */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {!isFullscreenUI && !leftCollapsed && (
          <>
            <aside
              className="hidden lg:flex flex-col overflow-y-auto border-r p-3 text-xs"
              style={{
                width: `${leftWidthPct}%`,
                borderColor: palette.border,
                backgroundColor: palette.editorBg,
              }}
            >
              {problem ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold">{problem.title}</h2>
                    <StatusBadge label={problem.difficulty || "MEDIUM"} variant="accent" />
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed" style={{ color: palette.muted }}>
                    {problem.description}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <h2 className="text-sm font-bold">RGMCSE Interactive Sandbox</h2>
                  <p style={{ color: palette.muted }}>
                    Write C, C++, Java 21, Python 3, JavaScript, or Python ML programs. Click <strong>Run</strong> to interact live with standard input and output in the bottom console.
                  </p>
                  <div className="space-y-1.5 pt-2">
                    <Link to="/student/labs" className="block font-semibold text-[#FF6D24] hover:underline">
                      Open My Laboratories (ML & CNS) →
                    </Link>
                    <Link to="/student/practice" className="block font-semibold text-[#FF6D24] hover:underline">
                      Browse Practice Problems →
                    </Link>
                  </div>
                </div>
              )}
            </aside>
            <div
              onMouseDown={() => {
                dragModeRef.current = "horizontal";
              }}
              className="hidden lg:block w-1 cursor-col-resize hover:bg-[#FF6D24]"
              style={{ backgroundColor: palette.border }}
              aria-hidden="true"
            />
          </>
        )}

        {/* Right Side: Monaco Editor + Bottom Execution Console */}
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="min-h-[200px] flex-1 overflow-hidden">
            <CodeEditorPane
              modelPath={`file:///rgmcse/${studentKey}/${workspaceScope}/${problemScope}/${language}.${(LANGUAGES.find((l) => l.id === language) || LANGUAGES[0]).ext}`}
              language={language}
              value={code}
              onChange={handleCodeChange}
              themeMode={themeMode}
              fontSize={fontSize}
              wordWrap={wordWrap}
              readOnly={isSuspended}
              allowClipboard={policy?.allowClipboard !== false}
              onRunShortcut={() => void handleRun()}
              onSaveShortcut={handleManualSave}
            />
          </div>

          {/* Vertical Resize Handle */}
          {!isFullscreenUI && !consoleCollapsed && (
            <div
              onMouseDown={() => {
                dragModeRef.current = "vertical";
              }}
              className="h-1 cursor-row-resize hover:bg-[#FF6D24]"
              style={{ backgroundColor: palette.border }}
              aria-hidden="true"
            />
          )}

          {/* Bottom Execution Console */}
          <div
            className="flex flex-col border-t"
            style={{
              height: isFullscreenUI ? "40vh" : consoleCollapsed ? "36px" : `${consoleHeightPx}px`,
              borderColor: palette.border,
              backgroundColor: palette.editorBg,
            }}
          >
            {/* Console Tabs Header */}
            <div
              className="flex items-center justify-between border-b px-2"
              style={{ borderColor: palette.border, backgroundColor: palette.surface }}
            >
              <div className="flex flex-wrap items-center gap-1 text-xs">
                {(
                  [
                    { id: "console", label: "Console" },
                    { id: "results", label: "Test Results" },
                    { id: "problems", label: "Problems" },
                    { id: "history", label: "Execution History" },
                    { id: "graphs", label: `Graphs${artifacts.length ? ` (${artifacts.length})` : ""}` },
                  ] as { id: ConsoleTab; label: string }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(t.id);
                      setConsoleCollapsed(false);
                    }}
                    className="border-b-2 px-2.5 py-1.5 text-[11px] font-medium transition"
                    style={{
                      borderColor: activeTab === t.id ? palette.accent : "transparent",
                      color: activeTab === t.id ? palette.text : palette.muted,
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <span className="hidden sm:inline font-mono text-[10px] mr-2" style={{ color: palette.muted }}>
                  {execState}
                </span>
                {!isFullscreenUI && (
                  <button
                    type="button"
                    onClick={() =>
                      setFullscreenModal({
                        open: true,
                        mode: activeTab === "graphs" && artifacts.length > 0 ? "graph" : "text",
                        title: activeTab === "graphs" ? "RGMCSE Visualization Viewer" : "RGMCSE Console Output",
                      })
                    }
                    className="rounded p-1 hover:text-[#FF6D24]"
                    aria-label="Expand output fullscreen"
                    title="Fullscreen Output"
                  >
                    <Expand className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const txt = consoleText || execError || execResult?.compileOutput || "";
                    if (!txt) return;
                    void navigator.clipboard.writeText(txt);
                    setCopiedOutput(true);
                    window.setTimeout(() => setCopiedOutput(false), 1200);
                  }}
                  className="rounded p-1 hover:text-[#FF6D24]"
                  aria-label="Copy output"
                >
                  {copiedOutput ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConsoleText("");
                    setExecResult(null);
                    setExecError(null);
                    setExecState("Ready");
                  }}
                  className="rounded p-1 hover:text-[#FF6D24]"
                  aria-label="Clear console"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setConsoleCollapsed((c) => !c)}
                  className="rounded p-1 hover:text-[#FF6D24]"
                  aria-label="Collapse or expand console"
                >
                  {consoleCollapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            {!consoleCollapsed && (
              <div className="flex-1 overflow-y-auto p-3 text-xs">
                {activeTab === "console" && (
                  <div className="flex h-full flex-col justify-between gap-2">
                    <div className="flex-1 min-h-[150px] overflow-hidden">
                      <Suspense fallback={<div className="p-2 text-xs font-mono">Loading terminal...</div>}>
                        <InteractiveTerminal
                          outputText={
                            [execError, consoleText].filter(Boolean).join("\n") ||
                            (compilerStatus.interactiveSupported
                              ? "Click Run (Ctrl+Enter) and type input directly here when prompted.\r\n"
                              : "Click Run (Ctrl+Enter) to execute. Batch Input dialog opens on Run in Judge0 mode.\r\n")
                          }
                          interactiveActive={running && compilerStatus.interactiveSupported}
                          themeMode={themeMode}
                          onSendData={(chunk) => {
                            const sid = interactiveIdRef.current;
                            if (!sid || !running) return;
                            const accessToken = useAuthStore.getState().token || undefined;
                            const sock = accessToken ? getSocket(accessToken) : null;
                            if (sock?.connected) {
                              sock.emit("compiler:stdin", { sessionId: sid, input: chunk, eof: chunk === "\x04" });
                            } else {
                              void api.post(`/compiler/interactive/${sid}/stdin`, { input: chunk, eof: chunk === "\x04" });
                            }
                          }}
                          onResize={(cols, rows) => {
                            const sid = interactiveIdRef.current;
                            if (!sid || !running) return;
                            const accessToken = useAuthStore.getState().token || undefined;
                            const sock = accessToken ? getSocket(accessToken) : null;
                            sock?.emit("compiler:resize", { sessionId: sid, cols, rows });
                          }}
                        />
                      </Suspense>
                    </div>
                    {running && compilerStatus.interactiveSupported && (
                      <div className="flex items-center justify-between gap-2 border-t pt-1.5" style={{ borderColor: palette.border }}>
                        <span className="text-[11px]" style={{ color: palette.muted }}>
                          Type directly in the terminal above (Enter to submit, Ctrl+D for EOF).
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const sid = interactiveIdRef.current;
                            if (!sid) return;
                            void api.post(`/compiler/interactive/${sid}/stdin`, { input: "", eof: true });
                          }}
                          className="rounded border px-2 py-0.5 text-[11px]"
                          style={{ borderColor: palette.border }}
                        >
                          Send EOF
                        </button>
                      </div>
                    )}
                    {!compilerStatus.interactiveSupported && !running && (
                      <div className="flex items-center justify-end gap-2 border-t pt-1.5" style={{ borderColor: palette.border }}>
                        <button
                          type="button"
                          onClick={() => setBatchInputModalOpen(true)}
                          className="rounded border px-2.5 py-1 text-[11px] font-medium hover:border-[#FF6D24] hover:text-[#FF6D24]"
                          style={{ borderColor: palette.border }}
                        >
                          Run with Batch Input
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "results" && (
                  <div className="space-y-2">
                    {execResult && (typeof execResult.totalTestCases === "number" || execResult.status) && (
                      <div
                        className="rounded border p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        style={{ borderColor: palette.border, backgroundColor: palette.surface }}
                      >
                        {execResult.status === "SYSTEM_ERROR" ? (
                          <div className="w-full text-amber-600 dark:text-amber-400 font-medium">
                            Evaluation Pending — Compiler temporarily unavailable. Your submission has been safely saved for automatic retry.
                          </div>
                        ) : (
                          <>
                            <div>
                              <span className="font-semibold">Status: </span>
                              <span
                                style={{
                                  color:
                                    execResult.status === "ACCEPTED" ? palette.success : palette.error,
                                }}
                              >
                                {mapExecStateLabel(execResult.status)}
                              </span>
                            </div>
                            <div>
                              <span className="font-semibold">Passed: </span>
                              {execResult.passedTestCases ?? 0} / {execResult.totalTestCases ?? 0}
                              {" • "}
                              <span className="font-semibold">Failed: </span>
                              {Math.max(0, (execResult.totalTestCases ?? 0) - (execResult.passedTestCases ?? 0))}
                            </div>
                            <div>
                              <span className="font-semibold">Marks: </span>
                              {execResult.obtainedMarks ?? execResult.score ?? 0} /{" "}
                              {execResult.maxMarks ?? problem?.maxMarks ?? problem?.marks ?? 100}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                    {Array.isArray(execResult?.testResults) && execResult.testResults.length > 0 ? (
                      execResult.testResults.map((tr: any, i: number) => (
                        <div
                          key={i}
                          className="rounded border p-2 flex items-center justify-between text-xs"
                          style={{ borderColor: palette.border, backgroundColor: palette.surface }}
                        >
                          <span>
                            {tr.isHidden ? `Hidden Test Case #${i + 1}` : `Public Test Case #${i + 1}`}
                            {typeof tr.marks === "number" && tr.marks > 0 ? ` (${tr.marks} marks)` : ""}
                          </span>
                          <span style={{ color: tr.passed ? palette.success : palette.error }}>
                            {tr.passed ? "Passed" : tr.status || "Failed"}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p style={{ color: palette.muted }}>Submit a problem solution to view test case evaluation results.</p>
                    )}
                  </div>
                )}

                {activeTab === "problems" && (
                  <div className="space-y-2">
                    <Link to="/student/labs" className="block font-semibold text-[#FF6D24] hover:underline">
                      My Laboratories (ML & CNS) →
                    </Link>
                    <Link to="/student/practice" className="block font-semibold text-[#FF6D24] hover:underline">
                      Practice Problem Bank →
                    </Link>
                  </div>
                )}

                {activeTab === "history" && (
                  <Suspense fallback={<p>Loading history...</p>}>
                    <ExecutionHistoryPanel entries={history} themeMode={themeMode} />
                  </Suspense>
                )}

                {activeTab === "graphs" && (
                  <div className="flex flex-wrap gap-3">
                    {artifacts.length === 0 ? (
                      <p style={{ color: palette.muted }}>
                        Save plots with <code>plt.savefig("plot.png")</code> in Python ML to view and zoom graphs here.
                      </p>
                    ) : (
                      artifacts.map((art, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() =>
                            setFullscreenModal({
                              open: true,
                              mode: "graph",
                              title: art.filename || `Graph ${i + 1}`,
                              index: i,
                            })
                          }
                          className="group relative rounded border bg-white p-1.5 hover:border-[#FF6D24]"
                          style={{ borderColor: palette.border }}
                        >
                          <img
                            src={`data:${art.mimeType || "image/png"};base64,${art.base64}`}
                            alt={art.filename || `Graph ${i + 1}`}
                            loading="lazy"
                            decoding="async"
                            className="max-h-40 object-contain"
                          />
                          <span className="mt-1 block text-[10px] text-stone-600">Click to zoom fullscreen</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Status Strip */}
      {(isSuspended || violationCount > 0 || policy?.lastViolation?.reviewStatus === "DISMISSED") && (
        <div
          className="border-t px-4 py-3 text-xs space-y-1.5"
          style={{
            borderColor: policy?.lastViolation?.reviewStatus === "DISMISSED" && !isSuspended ? palette.success : palette.error,
            backgroundColor: palette.surface,
            color: palette.text,
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-sm flex items-center gap-2" style={{ color: policy?.lastViolation?.reviewStatus === "DISMISSED" && !isSuspended ? palette.success : palette.error }}>
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {policy?.compilerAccessStatus === "SUSPENDED"
                ? "COMPILER ACCESS SUSPENDED"
                : policy?.lastViolation?.reviewStatus === "DISMISSED" && !isSuspended
                ? "VIOLATION DENIED"
                : "ANTI-CHEATING VIOLATION DETECTED"}
            </div>
            <span className="font-mono font-semibold">
              Violations: {violationCount}/{maxViolations} • Status: {policy?.compilerAccessStatus || (isSuspended ? "REVIEW_LOCKED" : "ACTIVE")}
            </span>
          </div>
          <p className="text-xs">
            {policy?.compilerAccessStatus === "SUSPENDED"
              ? "Your violation has been approved. Compiler access will automatically resume after 24 hours."
              : policy?.lastViolation?.reviewStatus === "DISMISSED" && !isSuspended
              ? "Your compiler access has been restored. You can continue coding."
              : "Your compiler access is temporarily locked while your violation is being reviewed. Your latest code has been saved."}
          </p>
          <div className="flex flex-wrap gap-4 text-[11px]" style={{ color: palette.muted }}>
            {policy?.lastViolation?.type && <span>Type: {policy.lastViolation.type}</span>}
            {policy?.lastViolation?.timestamp && (
              <span>Recorded: {new Date(policy.lastViolation.timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</span>
            )}
            {policy?.suspensionStartAt && (
              <span>Suspended: {new Date(policy.suspensionStartAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</span>
            )}
            {policy?.suspensionExpiresAt && (
              <span>Expires: {new Date(policy.suspensionExpiresAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</span>
            )}
            {policy?.lastViolation?.reviewNotes && <span>Reviewer Note: {policy.lastViolation.reviewNotes}</span>}
          </div>
        </div>
      )}

      {(execResult?.compileOutput || execError || (execResult?.status && execResult.status !== "COMPLETED" && execResult.status !== "ACCEPTED")) && (
        <div
          className="border-t px-4 py-2.5 text-xs space-y-1"
          style={{ borderColor: palette.border, backgroundColor: palette.editorBg, color: palette.text }}
        >
          <div className="font-semibold text-xs">Compiler Suggestions &amp; Diagnostics</div>
          <div className="text-[11px] space-y-1" style={{ color: palette.muted }}>
            {(() => {
              const raw = String(execResult?.compileOutput || execError || consoleText || "");
              const lineMatch = raw.match(/(?:line\s+|:)(\d+)(?::|\b)/i);
              const lineRef = lineMatch ? `Line ${lineMatch[1]}: ` : "";
              const tips: string[] = [];
              if (/ValueError|InputMismatchException/i.test(raw)) {
                tips.push(`${lineRef}Invalid input type provided. Ensure numeric inputs match the expected integer/float format.`);
              }
              if (/NameError|undeclared|cannot find symbol/i.test(raw)) {
                tips.push(`${lineRef}Undefined variable or symbol referenced. Check variable spelling and scope.`);
              }
              if (/NoSuchElementException|EOFError|EOF when reading/i.test(raw)) {
                tips.push(`${lineRef}Program expected standard input (stdin). Provide input lines when prompted or in Batch Input.`);
              }
              if (/expected ['"]?;['"]?|SyntaxError/i.test(raw)) {
                tips.push(`${lineRef}Syntax error: check missing semicolons, indentation, or unmatched brackets.`);
              }
              if (/ModuleNotFoundError|No module named/i.test(raw)) {
                tips.push(`${lineRef}Missing import or unsupported Python package. Supported ML packages: NumPy, Pandas, Scikit-learn, Matplotlib, Seaborn, SciPy, OpenPyXL, Joblib.`);
              }
              if (execResult?.status === "TIME_LIMIT_EXCEEDED" || execResult?.status === "TIMED_OUT") {
                tips.push("Execution exceeded the time limit. Check for infinite loops or optimize time complexity.");
              }
              if (tips.length === 0 && raw) {
                tips.push(`${lineRef}${raw.split("\n").slice(0, 2).join(" • ")}`);
              }
              return tips.map((t, idx) => <div key={idx}>• {t}</div>);
            })()}
          </div>
        </div>
      )}

      <div
        className={`flex items-center justify-between border-t px-3 py-1 text-[11px] ${isFullscreenUI ? "px-4" : "px-3"}`}
        style={{ borderColor: palette.border, backgroundColor: palette.surface, color: palette.muted }}
      >
        <div className="flex items-center gap-3">
          <span>RGMCSE Compiler • {execState}</span>
          {savedAt && <span>Autosaved {savedAt}</span>}
        </div>
        <div className="flex items-center gap-3 font-mono">
          <span>
            {compilerStatus.interactiveSupported
              ? `Containers: ${compilerStatus.activeContainers}/${compilerStatus.maxConcurrentContainers}`
              : "Judge0 Cloud Batch"}
          </span>
          <span>Ctrl+Enter: Run</span>
          <span>Ctrl+S: Save</span>
          {isFullscreenUI && <span>Fullscreen Mode</span>}
        </div>
      </div>

      {batchInputModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            className="w-full max-w-md rounded-xl border p-4 shadow-xl space-y-3"
            style={{ backgroundColor: palette.surface, borderColor: palette.border, color: palette.text }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Batch Standard Input (Judge0 Fallback)</h3>
              <button
                type="button"
                onClick={() => setBatchInputModalOpen(false)}
                className="text-xs opacity-70 hover:opacity-100"
              >
                Close
              </button>
            </div>
            <p className="text-xs" style={{ color: palette.muted }}>
              Batch Mode (Judge0): Interactive streaming requires E2B. Enter standard input lines below if your program reads stdin, or continue without input.
            </p>
            <textarea
              value={batchStdin}
              onChange={(e) => setBatchStdin(e.target.value)}
              rows={5}
              placeholder="Enter stdin lines (optional)..."
              className="w-full rounded border p-2 font-mono text-xs outline-none focus:border-[#FF6D24]"
              style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchInputModalOpen(false)}
                className="rounded border px-3 py-1.5 text-xs"
                style={{ borderColor: palette.border }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setBatchInputModalOpen(false);
                  void handleRun("");
                }}
                className="rounded border px-3 py-1.5 text-xs font-medium"
                style={{ borderColor: palette.border }}
              >
                Run without Input
              </button>
              <button
                type="button"
                onClick={() => {
                  setBatchInputModalOpen(false);
                  void handleRun(batchStdin);
                }}
                className="rounded bg-[#FF6D24] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Run with Input
              </button>
            </div>
          </div>
        </div>
      )}

      <FullscreenArtifactModal
        open={fullscreenModal.open}
        mode={fullscreenModal.mode}
        title={fullscreenModal.title}
        textContent={consoleText || execError || execResult?.compileOutput || ""}
        artifacts={artifacts}
        initialIndex={fullscreenModal.index || 0}
        allowDownload={!isRestricted}
        themeMode={themeMode}
        onClose={() => setFullscreenModal((m) => ({ ...m, open: false }))}
      />
    </div>
  );
}
