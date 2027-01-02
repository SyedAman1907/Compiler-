import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
  Lock,
  LogOut,
  Maximize,
  Menu,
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
  X,
} from "lucide-react";
import { api } from "@/services/api";
import { useThemeStore } from "@/stores/themeStore";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/components/ui/sonner";
import { StatusBadge } from "@/components/ui/status-badge";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useCompilerStatus } from "./compiler/useCompilerStatus";
import { WorkspaceNotificationBell } from "./compiler/WorkspaceNotificationBell";
import { TestCasePanel } from "./compiler/TestCasePanel";
import { getSocket } from "@/services/socket";

const CodeEditorPane = lazy(() =>
  import("./compiler/CodeEditorPane").then((m) => ({ default: m.CodeEditorPane }))
);

const InteractiveTerminal = lazy(() =>
  import("./compiler/InteractiveTerminal").then((m) => ({ default: m.InteractiveTerminal }))
);
import { useAssessmentGuard } from "@/hooks/useAssessmentGuard";
import { FullscreenArtifactModal, type ArtifactItem } from "./compiler/FullscreenArtifactModal";
import type { ExecutionHistoryEntry } from "./compiler/ExecutionHistoryPanel";
import { matchBlockedBeforeInputType, matchBlockedClipboardShortcut } from "./compiler/clipboardGuard";
import { toBackendLanguage, toMonacoLanguage } from "@/lib/compilerLanguages";

const AiAssistantDrawer = lazy(() =>
  import("./compiler/AiAssistantDrawer").then((m) => ({ default: m.AiAssistantDrawer }))
);
const ExecutionHistoryPanel = lazy(() =>
  import("./compiler/ExecutionHistoryPanel").then((m) => ({ default: m.ExecutionHistoryPanel }))
);
const SqlWorkspacePanel = lazy(() =>
  import("./compiler/SqlWorkspacePanel").then((m) => ({ default: m.SqlWorkspacePanel }))
);

type ConsoleTab = "console" | "testcases" | "results" | "problems" | "history" | "graphs";

const LANGUAGES = [
  { id: "PYTHON", label: "Python 3", ext: "py", apiLang: "PYTHON" },
  { id: "PYTHON_ML", label: "Python ML", ext: "py", apiLang: "PYTHON" },
  { id: "C", label: "C (GCC)", ext: "c", apiLang: "C" },
  { id: "CPP", label: "C++ 17", ext: "cpp", apiLang: "CPP" },
  { id: "JAVA", label: "Java 21", ext: "java", apiLang: "JAVA" },
  { id: "JAVASCRIPT", label: "JavaScript", ext: "js", apiLang: "JAVASCRIPT" },
  { id: "SQL", label: "SQL (PostgreSQL)", ext: "sql", apiLang: "SQL" },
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
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const problemId = searchParams.get("problemId");
  const { theme, toggleTheme } = useThemeStore();
  const { student, user, clearAuth } = useAuthStore();
  const themeMode: "light" | "dark" = theme === "dark" ? "dark" : "light";

  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const [labProgramsOpen, setLabProgramsOpen] = useState(true);
  const [isSwitchingProgram, setIsSwitchingProgram] = useState(false);
  const [pendingNavHref, setPendingNavHref] = useState<string | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [isAuthorizedExit, setIsAuthorizedExit] = useState(false);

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
  const [activeTab, setActiveTab] = useState<ConsoleTab>(initialPrefs.activeTab || "testcases");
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

  // --- Mandatory Fullscreen State ---
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState<boolean>(
    Boolean(document.fullscreenElement)
  );
  const fullscreenEnteredRef = useRef<boolean>(false);
  const interactiveIdRef = useRef<string | null>(null);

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
    } catch {
      toast.error("Failed to enter fullscreen. Please grant fullscreen permission in your browser.");
    }
  }, []);

  const exitFullscreen = useCallback(() => {
    if (document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    } else if ((document as any).webkitExitFullscreen) {
      (document as any).webkitExitFullscreen().catch(() => {});
    } else if ((document as any).msExitFullscreen) {
      (document as any).msExitFullscreen().catch(() => {});
    }
    fullscreenEnteredRef.current = false;
  }, []);

  // Track fullscreen changes & safely stop active interactive execution on exit
  useEffect(() => {
    const onFullscreenChange = () => {
      const inFs = Boolean(document.fullscreenElement);
      setIsBrowserFullscreen(inFs);
      if (!inFs && interactiveIdRef.current) {
        const sid = interactiveIdRef.current;
        interactiveIdRef.current = null;
        void api.post(`/compiler/interactive/${sid}/stop`).catch(() => {});
        setRunning(false);
        setExecState("Paused (Fullscreen Exited)");
      }
    };
    const onFullscreenError = () => {
      setIsBrowserFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("fullscreenerror", onFullscreenError);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("fullscreenerror", onFullscreenError);
    };
  }, []);

  const pollTimerRef = useRef<number | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<"horizontal" | "vertical" | null>(null);
  const terminalEndRef = useRef<HTMLDivElement | null>(null);
  const terminalInputElRef = useRef<HTMLInputElement | null>(null);
  // Prevents overlapping polls while a session is active.
  const pollingActiveRef = useRef<boolean>(false);
  const socketConnectedRef = useRef<boolean>(false);
  // Buffers xterm keystrokes into complete lines before sending to the running
  // process (programs read line-by-line; sending every keystroke + "\n" breaks
  // scanf/input() style programs).
  const xtermLineBufferRef = useRef<string>("");

  const compilerStatus = useCompilerStatus();

  const { data: policy } = useQuery({
    queryKey: ["assessment-policy"],
    queryFn: async () => (await api.get("/portal/assessment/policy")).data?.data,
    refetchInterval: 30000,
    retry: 1,
  });

  const { data: problem, error: problemError } = useQuery({
    queryKey: ["problem-detail", problemId],
    queryFn: async () => (await api.get(`/problems/${problemId}`)).data?.data,
    enabled: Boolean(problemId),
    retry: (failureCount, err: any) => err?.response?.status !== 403 && failureCount < 1,
  });

  const { data: labSequence, error: labSeqError, refetch: refetchLabSequence } = useQuery({
    queryKey: ["lab-sequence", subjectParam, problemId],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (subjectParam) p.set("subjectCode", subjectParam);
      if (problemId) p.set("problemId", problemId);
      return (await api.get(`/portal/student/lab-sequence?${p.toString()}`)).data?.data;
    },
    enabled: isLabModeParam || Boolean(subjectParam) || Boolean(problemId),
    retry: (failureCount, err: any) => err?.response?.status !== 403 && failureCount < 1,
    staleTime: 10000,
  });

  const isUnauthorizedLabAccess =
    (problemError as any)?.response?.status === 403 ||
    (labSeqError as any)?.response?.status === 403;

  const isOfficialLabLocked = Boolean(
    isLabModeParam && labSequence?.labAccess?.isLocked
  );
  const labLockReason: string | null = isOfficialLabLocked
    ? labSequence?.labAccess?.lockReason ||
      "Your laboratory session has ended. This experiment will unlock during your next authorized laboratory session."
    : null;

  // Real-time Socket.IO sync for laboratory session start/pause/resume/end/cancel
  useEffect(() => {
    const token = useAuthStore.getState().token;
    if (!token || (!isLabModeParam && !subjectParam && !problemId)) return;
    const sock = getSocket(token);
    const onLabSessionUpdated = (ev: any) => {
      const evSubj = String(ev?.subjectCode || "").toUpperCase();
      const mySubj = String(subjectParam || labSequence?.subjectCode || "").toUpperCase();
      if (mySubj && evSubj && evSubj !== mySubj) return;
      void refetchLabSequence();
      if (isLabModeParam && ev?.isLocked) {
        // Immediately stop any active run and preserve current draft in localStorage
        if (interactiveIdRef.current) {
          const sid = interactiveIdRef.current;
          interactiveIdRef.current = null;
          void api.post(`/compiler/interactive/${sid}/stop`).catch(() => {});
          setRunning(false);
          setExecState("Session Locked");
        }
        toast.warning(
          ev.event === "PAUSED"
            ? "Your laboratory session was paused. Code editor is now read-only and your draft is saved."
            : "Your laboratory session has ended. Code editor is now read-only and your draft is saved."
        );
      } else if (isLabModeParam && ev?.isLocked === false) {
        toast.success("Laboratory session is now active — eligible experiments are unlocked!");
      }
    };
    const onReconnect = () => {
      void refetchLabSequence();
    };
    sock.on("lab:session:updated", onLabSessionUpdated);
    sock.on("connect", onReconnect);
    return () => {
      sock.off("lab:session:updated", onLabSessionUpdated);
      sock.off("connect", onReconnect);
    };
  }, [isLabModeParam, subjectParam, problemId, labSequence?.subjectCode, refetchLabSequence]);

  // Prefetch next authorized program's public metadata (no hidden test cases / reference solutions!)
  const nextLabProgram = labSequence?.nextProgram || null;
  const prevLabProgram = labSequence?.previousProgram || null;
  const labProgramsList: any[] = Array.isArray(labSequence?.programs) ? labSequence.programs : [];
  const labProgress = labSequence?.progress || null;
  const isFinalLabProgram =
    Boolean(labSequence?.allocated) &&
    labProgramsList.length > 0 &&
    labSequence?.currentIndex === labProgramsList.length - 1;

  useEffect(() => {
    if (nextLabProgram?.id && !isUnauthorizedLabAccess) {
      void queryClient.prefetchQuery({
        queryKey: ["problem-detail", nextLabProgram.id],
        queryFn: async () => (await api.get(`/problems/${nextLabProgram.id}`)).data?.data,
        staleTime: 60000,
      });
    }
  }, [nextLabProgram?.id, isUnauthorizedLabAccess, queryClient]);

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
    leaseConflict,
    reportClipboardViolation,
    takeOverLease,
  } = useAssessmentGuard({
    policy,
    code,
    language,
    problemId,
    isExecuting: running || submitting,
    requireFullscreenViolation: Boolean(policy?.antiCheatingEnabled),
    isCompleted: isAuthorizedExit,
    suppressBlur:
      navDrawerOpen ||
      settingsOpen ||
      aiOpen ||
      batchInputModalOpen ||
      Boolean(pendingNavHref) ||
      logoutConfirmOpen ||
      fullscreenModal.open ||
      isSwitchingProgram,
  });

  const isWorkspaceLocked = isSuspended || isOfficialLabLocked;

  useEffect(() => {
    if (!allowAi && aiOpen) setAiOpen(false);
  }, [allowAi, aiOpen]);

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

  // Seamless in-place program switching (preserves fullscreen, Monaco instance & violation counters!)
  const switchToLabProgram = useCallback(
    async (targetId: string, targetSubject?: string) => {
      if (!targetId || targetId === problemId) {
        setNavDrawerOpen(false);
        return;
      }
      if (submitting) {
        toast.info("Please wait for your current submission to finish saving.");
        return;
      }
      setIsSwitchingProgram(true);
      try {
        // 1. Autosave current source code immediately
        if (autosaveTimerRef.current) {
          window.clearTimeout(autosaveTimerRef.current);
          autosaveTimerRef.current = null;
        }
        localStorage.setItem(getStorageKey(language), code);
        if (problemId && code.trim().length > 0) {
          api
            .post(`/drafts/${problemId}`, { language: toBackendLanguage(language), code })
            .catch(() => {});
        }
        // 2. Stop any running execution session safely
        if (interactiveIdRef.current) {
          const sid = interactiveIdRef.current;
          interactiveIdRef.current = null;
          if (pollTimerRef.current) {
            window.clearTimeout(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          pollingActiveRef.current = false;
          socketCleanupRef.current?.();
          socketCleanupRef.current = null;
          runInFlightRef.current = false;
          setRunning(false);
          void api.post(`/compiler/interactive/${sid}/stop`).catch(() => {});
        }
        // 3. Switch params in-place (never reloads page, never exits fullscreen!)
        const nextSubject = (targetSubject || subjectParam || labSequence?.subjectCode || "").toUpperCase();
        const nextParams = new URLSearchParams(searchParams);
        nextParams.set("problemId", targetId);
        nextParams.set("labMode", "1");
        if (nextSubject) nextParams.set("subject", nextSubject);
        setNavDrawerOpen(false);
        setConsoleText("");
        setExecResult(null);
        setExecError(null);
        setExecState("Ready");
        setSearchParams(nextParams, { replace: false });
      } finally {
        window.setTimeout(() => setIsSwitchingProgram(false), 300);
      }
    },
    [
      problemId,
      submitting,
      language,
      code,
      getStorageKey,
      subjectParam,
      labSequence?.subjectCode,
      searchParams,
      setSearchParams,
    ]
  );

  // Code load & debounced autosave (scoped by student + workspace + problem + language)
  const storageKey = getStorageKey(language);
  useEffect(() => {
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    const saved = localStorage.getItem(storageKey);
    if (saved !== null) {
      setCode(saved);
    } else {
      // Unattempted program: empty editor or essential non-solution scaffold (never carry previous program's code!)
      setCode(getStarterCodeForContext(problem, language, Boolean(problemId)));
    }
  }, [storageKey, language, problem?.id, problemId]);

  useEffect(() => {
    setConsoleText("");
    setExecResult(null);
    setExecError(null);
    setExecState("Ready");
  }, [problemId]);

  // Auto-focus the runtime input field when a session is running so the
  // student can type immediately without clicking the field.
  useEffect(() => {
    if (running && compilerStatus.interactiveSupported && terminalInputElRef.current) {
      terminalInputElRef.current.focus();
    }
  }, [running, compilerStatus.interactiveSupported]);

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
    pollingActiveRef.current = false;
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const renderedSeqRef = useRef<number>(-1);
  const runInFlightRef = useRef<boolean>(false);
  const socketCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (running && compilerStatus.interactiveSupported) {
      window.setTimeout(() => terminalInputElRef.current?.focus(), 60);
    }
  }, [running, compilerStatus.interactiveSupported]);

  // Append each chunk strictly once by sequence number (never drop short chunks).
  const appendServerChunks = useCallback(
    (chunks: Array<{ seq?: number; text?: string }>) => {
      if (!Array.isArray(chunks) || chunks.length === 0) return;
      let added = "";
      for (const c of chunks) {
        const seq = typeof c.seq === "number" ? c.seq : renderedSeqRef.current + 1;
        if (seq <= renderedSeqRef.current) continue;
        renderedSeqRef.current = seq;
        added += String(c.text || "");
      }
      if (added) {
        setConsoleText((p) => p + added);
      }
    },
    []
  );

  const resetRenderedOutput = useCallback(() => {
    renderedSeqRef.current = -1;
  }, []);

  const handleRun = useCallback(async (overrideStdin?: string) => {
    // Strict mandatory fullscreen enforcement using authoritative document.fullscreenElement
    if (!document.fullscreenElement) {
      toast.warning("Enter fullscreen mode to run code.");
      return;
    }
    if (
      runInFlightRef.current ||
      running ||
      submitting ||
      isWorkspaceLocked ||
      leaseConflict ||
      violationCount >= maxViolations ||
      !compilerStatus.canExecute
    ) {
      if (isOfficialLabLocked && labLockReason) toast.warning(labLockReason);
      return;
    }
    if (!compilerStatus.interactiveSupported && typeof overrideStdin !== "string") {
      setBatchInputModalOpen(true);
      return;
    }
    runInFlightRef.current = true;
    const langMeta = LANGUAGES.find((l) => l.id === language) || LANGUAGES[0];
    stopPolling();
    socketCleanupRef.current?.();
    socketCleanupRef.current = null;
    setRunning(true);
    setConsoleCollapsed(false);
    setActiveTab("console");
    setExecState("Starting");
    setConsoleText("");
    setExecError(null);
    setExecResult(null);
    resetRenderedOutput();

    const finalizeRun = (d: any, initialText = "") => {
      stopPolling();
      socketCleanupRef.current?.();
      socketCleanupRef.current = null;
      interactiveIdRef.current = null;
      runInFlightRef.current = false;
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
          language: toBackendLanguage(langMeta.apiLang),
          code,
          stdin: typeof overrideStdin === "string" ? overrideStdin : "",
          problemId: problemId || undefined,
          labMode: isLabModeParam || undefined,
          subjectCode: subjectParam || undefined,
        });
        const d = runRes.data?.data;
        if (d?.status === "COMPILATION_ERROR") {
          runInFlightRef.current = false;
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
        language: toBackendLanguage(langMeta.apiLang),
        code,
        stdin: batchStdin,
        problemId: problemId || undefined,
        labMode: isLabModeParam || undefined,
        subjectCode: subjectParam || undefined,
      });
      const data = startRes.data?.data;
      if (data?.status === "COMPILATION_ERROR") {
        runInFlightRef.current = false;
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
        runInFlightRef.current = false;
        setRunning(false);
        setExecState("Infrastructure Error");
        setExecError(data?.compileOutput || "Execution session failed to initialize.");
        return;
      }
      interactiveIdRef.current = sid;
      let cursor = Number(data?.nextCursor ?? data?.chunks?.length ?? 0);
      let consecutiveErrors = 0;

      // Real-time Socket.IO streaming (primary), polling (fallback only when
      // the socket is unavailable). Running both simultaneously caused duplicate
      // output; we now stream through one channel at a time.
      const accessToken = useAuthStore.getState().token || undefined;
      const sock = accessToken ? getSocket(accessToken) : null;

      const onSockOutput = (ev: any) => {
        if (ev?.sessionId !== sid || !ev?.chunk) return;
        if (typeof ev.chunk.seq === "number" && ev.chunk.seq < cursor) return;
        cursor = Math.max(cursor, (ev.chunk.seq ?? cursor) + 1);
        appendServerChunks([ev.chunk]);
      };
      const onSockExit = (ev: any) => {
        if (ev?.sessionId !== sid) return;
        stopSocketStreaming();
        finalizeRun({ ...ev, chunks: [] });
      };
      const onSockError = (ev: any) => {
        if (ev?.sessionId !== sid) return;
        const msg = ev?.message || "Interactive compiler stream error";
        toast.error(msg);
        setExecError(msg);
      };
      const onSockConnect = () => {
        socketConnectedRef.current = true;
        if (interactiveIdRef.current === sid) {
          sock?.emit("compiler:join", { sessionId: sid, cursor });
        }
      };
      const onSockDisconnect = () => {
        socketConnectedRef.current = false;
        if (interactiveIdRef.current === sid) {
          scheduleNextPoll();
        }
      };
      const startSocketStreaming = () => {
        if (!sock) return;
        socketConnectedRef.current = Boolean(sock.connected);
        sock.on("compiler:output", onSockOutput);
        sock.on("compiler:exit", onSockExit);
        sock.on("compiler:error", onSockError);
        sock.on("connect", onSockConnect);
        sock.on("disconnect", onSockDisconnect);
        if (sock.connected) {
          sock.emit("compiler:join", { sessionId: sid, cursor });
        }
      };
      const stopSocketStreaming = () => {
        socketConnectedRef.current = false;
        if (!sock) return;
        sock.off("compiler:output", onSockOutput);
        sock.off("compiler:exit", onSockExit);
        sock.off("compiler:error", onSockError);
        sock.off("connect", onSockConnect);
        sock.off("disconnect", onSockDisconnect);
        sock.emit("compiler:leave", sid);
      };
      socketCleanupRef.current = stopSocketStreaming;

      if (sock) {
        startSocketStreaming();
      }

      const scheduleNextPoll = () => {
        if (!interactiveIdRef.current || pollingActiveRef.current || socketConnectedRef.current) return;
        pollTimerRef.current = window.setTimeout(async () => {
          const activeSid = interactiveIdRef.current;
          if (!activeSid) return;
          pollingActiveRef.current = true;
          try {
            const outRes = await api.get(`/compiler/interactive/${activeSid}/output?cursor=${cursor}`);
            const d = outRes.data?.data;
            consecutiveErrors = 0;
            if (!d) {
              pollingActiveRef.current = false;
              scheduleNextPoll();
              return;
            }
            if (Array.isArray(d.chunks) && d.chunks.length > 0) {
              appendServerChunks(d.chunks);
              cursor = d.nextCursor;
            }
            if (d.status !== "RUNNING" && d.status !== "COMPILING") {
              pollingActiveRef.current = false;
              finalizeRun({ ...d, chunks: [] });
              return;
            }
            pollingActiveRef.current = false;
            scheduleNextPoll();
          } catch (pollErr: any) {
            pollingActiveRef.current = false;
            consecutiveErrors += 1;
            if (consecutiveErrors >= 3 || pollErr?.response?.status === 403 || pollErr?.response?.status === 404) {
              stopPolling();
              stopSocketStreaming();
              interactiveIdRef.current = null;
              setRunning(false);
              setExecState("Infrastructure Error");
              setExecError(
                pollErr?.response?.data?.error ||
                  pollErr?.response?.data?.message ||
                  "Lost connection to compiler engine while streaming output."
              );
              return;
            }
            scheduleNextPoll();
          }
        }, 500);
      };

      // Poll whenever Socket.IO is not actively connected (or as reconnect fallback)
      if (!sock?.connected) {
        scheduleNextPoll();
      }
    } catch (err: any) {
      runInFlightRef.current = false;
      setRunning(false);
      if (err?.response?.status === 503) {
        setExecState("Infrastructure Error");
        setExecError("Compiler execution is temporarily unavailable. Please try again later.");
      } else {
        setExecState("Infrastructure Error");
        setExecError(err?.response?.data?.message || err?.response?.data?.error || "Execution failed.");
      }
    }
  }, [running, submitting, isWorkspaceLocked, isOfficialLabLocked, labLockReason, isLabModeParam, subjectParam, problemId, compilerStatus.canExecute, language, code, batchStdin, stopPolling]);

  // Send runtime input to the live E2B process. Prefers the Socket.IO stream
  // (lower latency) and falls back to the REST endpoint. `text` must be a
  // complete line ending with "\n" (or empty for EOF). This only SENDS; echoing
  // to the console is handled by the caller to avoid duplicating xterm echo.
  const sendInputToSession = useCallback(
    async (text: string, eof = false) => {
      const sid = interactiveIdRef.current;
      if (!sid || !running) {
        toast.warning("No active running process to receive input.");
        return;
      }
      const accessToken = useAuthStore.getState().token || undefined;
      const sock = accessToken ? getSocket(accessToken) : null;
      try {
        if (sock?.connected) {
          sock.emit("compiler:stdin", { sessionId: sid, input: text, eof });
        } else {
          await api.post(`/compiler/interactive/${sid}/stdin`, { input: text, eof });
        }
      } catch (err: any) {
        const msg =
          err?.response?.data?.error ||
          err?.response?.data?.message ||
          err?.message ||
          "Failed to send input to running program";
        toast.error(msg);
      }
    },
    [running]
  );

  const handleSendTerminalInput = useCallback(
    async (eof = false) => {
      const line = terminalInput + (eof ? "" : "\n");
      setConsoleText((p) => p + line);
      setTerminalInput("");
      await sendInputToSession(line, eof);
    },
    [terminalInput, sendInputToSession]
  );

  const handleStop = useCallback(async () => {
    stopPolling();
    socketCleanupRef.current?.();
    socketCleanupRef.current = null;
    runInFlightRef.current = false;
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
    if (!problemId || isSuspended) {
      await handleRun();
      return;
    }
    // Strict mandatory fullscreen enforcement
    if (!document.fullscreenElement) {
      toast.warning("Enter fullscreen mode to submit code.");
      return;
    }
    if (
      running ||
      submitting ||
      isWorkspaceLocked ||
      leaseConflict ||
      violationCount >= maxViolations ||
      !compilerStatus.canExecute
    ) {
      if (isOfficialLabLocked && labLockReason) toast.warning(labLockReason);
      return;
    }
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
        labMode: isLabModeParam || undefined,
        subjectCode: subjectParam || undefined,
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
        // Refresh progress, lab records, faculty reviews & placement caches immediately
        void Promise.all([
          refetchLabSequence(),
          queryClient.invalidateQueries({ queryKey: ["lab-sequence"] }),
          queryClient.invalidateQueries({ queryKey: ["student-lab-records"] }),
          queryClient.invalidateQueries({ queryKey: ["student-dashboard"] }),
          queryClient.invalidateQueries({ queryKey: ["placement-leaderboard"] }),
        ]);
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

  // Auto-request fullscreen on mount if policy requires it
  useEffect(() => {
    if (policy?.antiCheatingEnabled && !fullscreenEnteredRef.current && !document.fullscreenElement) {
      enterFullscreen();
    }
  }, [policy, enterFullscreen]);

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

  return (
    <div
      ref={rootRef}
      className="flex h-[calc(100vh-4.25rem)] min-h-[580px] flex-col overflow-hidden border"
      style={{ backgroundColor: palette.appBg, borderColor: palette.border, color: palette.text }}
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

      {leaseConflict && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-xs font-medium"
          style={{ borderColor: palette.accent, color: palette.text, backgroundColor: palette.surface }}
        >
          <span>Concurrent coding session detected in another tab or device. Drafts and violations are preserved.</span>
          <button
            type="button"
            onClick={() => void takeOverLease()}
            className="rounded bg-[#FF6D24] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
          >
            Continue Here (Take Over Session)
          </button>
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

      {/* Compact Top Toolbar */}
      <div
        className="relative flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1.5 text-xs"
        style={{ borderColor: palette.border, backgroundColor: palette.surface }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setNavDrawerOpen((o) => !o);
            }}
            className="inline-flex h-10 w-10 min-h-[40px] min-w-[40px] items-center justify-center rounded-md border hover:border-[#FF7F50] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7F50]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            aria-label="Open navigation menu"
            title="Navigation Menu"
          >
            <Menu className="h-6 w-6" />
          </button>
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

          {labSequence?.allocated && labProgramsList.length > 0 && labProgress && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!prevLabProgram || submitting}
                onClick={() => prevLabProgram && void switchToLabProgram(prevLabProgram.id)}
                className="inline-flex items-center gap-0.5 rounded border px-2 py-1 text-[11px] font-medium hover:border-[#FF7F50] disabled:opacity-40"
                style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
                title={prevLabProgram ? `Previous: ${prevLabProgram.title}` : "First program"}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Prev</span>
              </button>
              <span
                className="inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-semibold"
                style={{ borderColor: "#2D493B", backgroundColor: palette.editorBg }}
              >
                <span className="text-[#2D493B] dark:text-[#F3EADB]">
                  {labSequence.subjectCode} • Program {labSequence.currentNumber || 1} of {labProgress.totalPrograms}
                </span>
                <span className="hidden md:inline font-normal" style={{ color: palette.muted }}>
                  | Submitted: {labProgress.submittedCount}/{labProgress.totalPrograms} | Approved: {labProgress.facultyApprovedCount}
                </span>
              </span>
              {isFinalLabProgram ? (
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem(getStorageKey(language), code);
                    setIsAuthorizedExit(true);
                    exitFullscreen();
                    navigate("/student/labs");
                  }}
                  className="inline-flex items-center gap-1 rounded bg-[#2D493B] px-2.5 py-1 text-[11px] font-semibold text-[#F3EADB] hover:opacity-90"
                >
                  View Progress
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!nextLabProgram || submitting || Boolean(labSequence?.requireApprovalToAdvance)}
                  onClick={() => nextLabProgram && void switchToLabProgram(nextLabProgram.id)}
                  className="inline-flex items-center gap-0.5 rounded border px-2 py-1 text-[11px] font-medium hover:border-[#FF7F50] disabled:opacity-40"
                  style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
                  title={nextLabProgram ? `Next: ${nextLabProgram.title}` : "Final program"}
                >
                  <span className="hidden sm:inline">Next</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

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
          {!isRestricted && (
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
          <button
            type="button"
            onClick={enterFullscreen}
            disabled={isBrowserFullscreen || running || submitting || isSuspended}
            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            title="Enter Fullscreen"
          >
            <Maximize className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Fullscreen</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={!compilerStatus.canExecute || !isBrowserFullscreen || isUnauthorizedLabAccess || isWorkspaceLocked || running || submitting || violationCount >= maxViolations}
            className="inline-flex items-center gap-1 rounded bg-[#FF6D24] px-3 py-1 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            title={isOfficialLabLocked ? (labLockReason || "Laboratory session locked") : "Run Interactive Console (Ctrl+Enter)"}
          >
            <Play className="h-3.5 w-3.5" />
            {running ? "Running..." : "Run"}
          </button>
          {(running || submitting) && (
            <>
              <button
                type="button"
                onClick={() => void handleStop()}
                className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-semibold"
                style={{ borderColor: palette.error, color: palette.error, backgroundColor: palette.editorBg }}
              >
                <Square className="h-3 w-3 fill-current" />
                Stop
              </button>
              <button
                type="button"
                onClick={async () => {
                  await handleStop();
                  await handleRun();
                }}
                className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-semibold"
                style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
                title="Restart Execution"
              >
                Restart
              </button>
            </>
          )}
          {problemId && (
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={!compilerStatus.canExecute || !isBrowserFullscreen || isUnauthorizedLabAccess || isWorkspaceLocked || running || submitting || violationCount >= maxViolations}
              className="inline-flex items-center gap-1 rounded px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
              style={{ backgroundColor: palette.success }}
              title={isOfficialLabLocked ? (labLockReason || "Laboratory session locked") : "Submit solution"}
            >
              <Send className="h-3.5 w-3.5" />
              Submit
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
          <WorkspaceNotificationBell
            blockNavigation={true}
            buttonStyle={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
          />
          <button
            type="button"
            onClick={() => setSettingsOpen((o) => !o)}
            className="inline-flex items-center rounded border p-1.5 hover:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            aria-label="Settings"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLogoutConfirmOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium hover:border-[#FF7F50]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg, color: palette.error }}
            aria-label="Logout"
            title="Logout"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Logout</span>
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

      {/* Main LeetCode-style Horizontal Split: Left Problem Panel + Right Editor/Console */}
      <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
        {!leftCollapsed && (
          <>
            <aside
              className="hidden lg:flex flex-col overflow-y-auto border-r p-3 text-xs"
              style={{
                width: `${leftWidthPct}%`,
                borderColor: palette.border,
                backgroundColor: palette.editorBg,
              }}
            >
              {isUnauthorizedLabAccess ? (
                <div className="rounded-lg border border-red-300 bg-red-50/70 p-4 space-y-2 text-red-800">
                  <h2 className="text-sm font-bold">Access Denied</h2>
                  <p>
                    You are not allocated to this laboratory subject. Ask your assigned faculty to confirm your laboratory mapping first.
                  </p>
                  <Link to="/student/labs" className="inline-block font-semibold text-[#2D493B] underline">
                    Return to My Laboratories →
                  </Link>
                </div>
              ) : problem ? (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-bold">{problem.title}</h2>
                    <StatusBadge label={problem.difficulty || "MEDIUM"} variant="accent" />
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px]" style={{ color: palette.muted }}>
                    <span>Marks: <strong style={{ color: palette.text }}>{problem.maxMarks ?? problem.marks ?? 10}</strong></span>
                    {labSequence?.allocated && labSequence?.facultyName && (
                      <span>Faculty: <strong style={{ color: palette.text }}>{labSequence.facultyName}</strong></span>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed" style={{ color: palette.muted }}>
                    {problem.description}
                  </p>
                  {problem.inputFormat && (
                    <div>
                      <p className="font-semibold mb-0.5">Input Format</p>
                      <p className="whitespace-pre-wrap" style={{ color: palette.muted }}>{problem.inputFormat}</p>
                    </div>
                  )}
                  {problem.outputFormat && (
                    <div>
                      <p className="font-semibold mb-0.5">Output Format</p>
                      <p className="whitespace-pre-wrap" style={{ color: palette.muted }}>{problem.outputFormat}</p>
                    </div>
                  )}
                  {problem.constraints && (
                    <div>
                      <p className="font-semibold mb-0.5">Constraints</p>
                      <p className="whitespace-pre-wrap font-mono text-[11px]" style={{ color: palette.muted }}>{problem.constraints}</p>
                    </div>
                  )}
                  {Array.isArray(problem.testCases) && problem.testCases.length > 0 && (
                    <div className="space-y-2.5">
                      <p className="font-semibold text-[#2D493B] dark:text-[#F3EADB]">
                        Sample Test Cases ({problem.testCases.length})
                      </p>
                      {problem.testCases.map((tc: any, idx: number) => (
                        <div
                          key={tc.id || idx}
                          className="rounded-md border p-2.5 text-[11px] space-y-2"
                          style={{ borderColor: palette.border, backgroundColor: palette.surface }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#2D493B] dark:text-[#F3EADB]">
                              Sample Test Case {idx + 1}
                              {typeof tc.marks === "number" && tc.marks > 0 ? (
                                <span className="ml-1.5 font-normal" style={{ color: palette.muted }}>
                                  ({tc.marks} {tc.marks === 1 ? "mark" : "marks"})
                                </span>
                              ) : null}
                            </span>
                            <button
                              type="button"
                              disabled={
                                !compilerStatus.canExecute ||
                                !isBrowserFullscreen ||
                                isUnauthorizedLabAccess ||
                                running ||
                                submitting ||
                                isSuspended
                              }
                              onClick={() => {
                                const sampleIn = String(tc.input ?? "");
                                setBatchStdin(sampleIn);
                                void handleRun(sampleIn);
                              }}
                              className="inline-flex items-center gap-1 rounded bg-[#FF7F50] px-2 py-1 text-[10px] font-semibold text-white hover:opacity-90 disabled:opacity-45"
                              title="Run your current code against this public sample input (does not award marks)"
                            >
                              <Play className="h-2.5 w-2.5" />
                              Run Sample
                            </button>
                          </div>
                          <div>
                            <div className="font-semibold text-[10px] uppercase tracking-wider mb-0.5" style={{ color: palette.muted }}>
                              Sample Input
                            </div>
                            <pre
                              className="whitespace-pre-wrap break-words rounded border px-2 py-1.5 font-mono text-[11px]"
                              style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
                            >
                              {tc.input !== undefined && String(tc.input).length > 0 ? String(tc.input) : "(no input)"}
                            </pre>
                          </div>
                          {tc.expectedOutput !== undefined && (
                            <div>
                              <div className="font-semibold text-[10px] uppercase tracking-wider mb-0.5" style={{ color: palette.muted }}>
                                Sample Output
                              </div>
                              <pre
                                className="whitespace-pre-wrap break-words rounded border px-2 py-1.5 font-mono text-[11px]"
                                style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
                              >
                                {String(tc.expectedOutput)}
                              </pre>
                            </div>
                          )}
                          {tc.explanation && (
                            <div>
                              <div className="font-semibold text-[10px] uppercase tracking-wider mb-0.5" style={{ color: palette.muted }}>
                                Explanation
                              </div>
                              <p className="whitespace-pre-wrap leading-relaxed" style={{ color: palette.muted }}>
                                {String(tc.explanation)}
                              </p>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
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

        {/* Right Side: Monaco Editor + Bottom Execution Console (or Isolated PostgreSQL SQL Workspace) */}
        <div className="flex flex-1 flex-col overflow-hidden">
          {language === "SQL" ? (
            <ErrorBoundary fallback={<div className="p-6 text-sm text-red-600">SQL Workspace failed to load.</div>}>
              <Suspense fallback={<div className="p-6 text-sm opacity-70">Loading isolated PostgreSQL SQL workspace...</div>}>
                <SqlWorkspacePanel
                  themeMode={themeMode}
                  workspaceKey={problemId ? `problem-${problemId}` : "default"}
                />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <>
          <div className="min-h-[200px] flex-1 overflow-hidden">
            {isOfficialLabLocked && (
              <div className="mb-2 mx-2 mt-2 rounded-lg border border-[#2D493B]/30 bg-[#F3EADB] px-3 py-2 text-xs text-[#2D493B] flex items-start gap-2">
                <Lock className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Read-Only Mode — {labSequence?.labAccess?.statusLabel || "Session Locked"}</div>
                  <div className="text-[11px] opacity-90">{labLockReason} Your code draft and previous submissions are preserved.</div>
                </div>
              </div>
            )}
            {(() => {
              const editorFallback = (
                <div className="relative flex h-full w-full flex-col">
                  <div className="pointer-events-none absolute right-3 top-2 z-10 rounded border border-border bg-card/90 px-2 py-0.5 text-[11px] text-muted-foreground shadow-sm">
                    Loading IDE editor...
                  </div>
                  <textarea
                    value={code}
                    onChange={(e) => handleCodeChange(e.target.value)}
                    readOnly={isSuspended}
                    spellCheck={false}
                    aria-label="Code editor"
                    className="h-full w-full flex-1 resize-none border-0 p-4 font-mono outline-none"
                    style={{
                      fontSize: `${fontSize}px`,
                      lineHeight: 1.55,
                      backgroundColor: palette.editorBg,
                      color: themeMode === "dark" ? "#F8FAFC" : "#0F172A",
                    }}
                  />
                </div>
              );
              return (
                <ErrorBoundary fallback={editorFallback}>
                  <Suspense fallback={editorFallback}>
                    <CodeEditorPane
                      modelPath={`file:///rgmcse/${studentKey}/${workspaceScope}/${problemScope}/${language}.${(LANGUAGES.find((l) => l.id === language) || LANGUAGES[0]).ext}`}
                      language={toMonacoLanguage(language)}
                      value={code}
                      onChange={handleCodeChange}
                      themeMode={themeMode}
                      fontSize={fontSize}
                      wordWrap={wordWrap}
                      readOnly={isWorkspaceLocked}
                      allowClipboard={false}
                      onClipboardViolation={reportClipboardViolation}
                      onRunShortcut={() => void handleRun()}
                      onSaveShortcut={handleManualSave}
                    />
                  </Suspense>
                </ErrorBoundary>
              );
            })()}
          </div>

          {/* Vertical Resize Handle */}
          {!consoleCollapsed && (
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
              height: consoleCollapsed ? "36px" : `${consoleHeightPx}px`,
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
                    { id: "testcases", label: "Test Cases" },
                    { id: "results", label: "Test Results" },
                    { id: "console", label: "Interactive Console" },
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
                    xtermLineBufferRef.current = "";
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
                {activeTab === "testcases" && (
                  <TestCasePanel
                    storageScope={`${user?.id || "anon"}:${problemId || "free"}`}
                    publicCases={Array.isArray(problem?.testCases) ? problem.testCases : []}
                    code={code}
                    language={language}
                    disabled={
                      !compilerStatus.canExecute ||
                      !isBrowserFullscreen ||
                      isUnauthorizedLabAccess ||
                      running ||
                      submitting ||
                      isSuspended ||
                      violationCount >= maxViolations
                    }
                    onRunInteractive={() => {
                      setActiveTab("console");
                      setConsoleCollapsed(false);
                      void handleRun();
                    }}
                    palette={palette}
                  />
                )}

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
                            if (!running) return;
                            const data = String(chunk);
                            // EOF (Ctrl+D): flush any buffered line, then signal EOF.
                            if (data === "\x04") {
                              if (xtermLineBufferRef.current) {
                                setConsoleText((p) => p + xtermLineBufferRef.current);
                                xtermLineBufferRef.current = "";
                              }
                              void sendInputToSession("", true);
                              return;
                            }
                            // Echo the keystroke immediately so the student sees
                            // their typing (PTY runs with echo disabled).
                            setConsoleText((p) => p + data);
                            xtermLineBufferRef.current += data;
                            if (data.includes("\n") || data.includes("\r")) {
                              const line = xtermLineBufferRef.current
                                .replace(/\r\n/g, "\n")
                                .replace(/\r/g, "\n");
                              xtermLineBufferRef.current = "";
                              // Line is already echoed above; just deliver it.
                              void sendInputToSession(line, false);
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
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleSendTerminalInput(false);
                        }}
                        className="flex items-center gap-2 border-t pt-1.5"
                        style={{ borderColor: palette.border }}
                      >
                        <Terminal className="h-3.5 w-3.5 text-[#FF6D24] shrink-0" />
                        <input
                          ref={terminalInputElRef}
                          autoFocus
                          value={terminalInput}
                          onChange={(e) => setTerminalInput(e.target.value)}
                          onPaste={(e) => {
                            e.preventDefault();
                            reportClipboardViolation("PASTE_ATTEMPT", "Blocked paste into interactive console input");
                          }}
                          onCopy={(e) => {
                            e.preventDefault();
                            reportClipboardViolation("COPY_ATTEMPT", "Blocked copy from interactive console input");
                          }}
                          onCut={(e) => {
                            e.preventDefault();
                            reportClipboardViolation("CUT_ATTEMPT", "Blocked cut from interactive console input");
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            reportClipboardViolation("DRAG_DROP_ATTEMPT", "Blocked drop into interactive console input");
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
                          placeholder="Enter runtime input and press Enter..."
                          className="flex-1 rounded border bg-transparent px-2 py-1 font-mono text-xs outline-none focus:border-[#FF6D24]"
                          style={{ borderColor: palette.border }}
                        />
                        <button
                          type="button"
                          onClick={() => void handleSendTerminalInput(true)}
                          className="rounded border px-2 py-1 text-[11px]"
                          style={{ borderColor: palette.border }}
                          title="Send EOF (Ctrl+D)"
                        >
                          EOF
                        </button>
                      </form>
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
                              <span className="font-semibold">Verdict: </span>
                              <span
                                style={{
                                  color:
                                    execResult.status === "ACCEPTED" ? palette.success : palette.error,
                                }}
                              >
                                {mapExecStateLabel(execResult.evaluationVerdict || execResult.status)}
                              </span>
                              {execResult.errorCategory && execResult.errorCategory !== execResult.status && (
                                <span className="ml-1 text-[10px] opacity-80">({execResult.errorCategory})</span>
                              )}
                            </div>
                            {(execResult.publicTotal != null || execResult.hiddenTotal != null) && (
                              <>
                                <div>
                                  <span className="font-semibold">Public: </span>
                                  {execResult.publicPassed ?? 0} / {execResult.publicTotal ?? 0}
                                </div>
                                <div>
                                  <span className="font-semibold">Hidden: </span>
                                  {execResult.hiddenPassed ?? 0} / {execResult.hiddenTotal ?? 0}
                                </div>
                              </>
                            )}
                            <div>
                              <span className="font-semibold">Total Passed: </span>
                              {execResult.passedTestCases ?? 0} / {execResult.totalTestCases ?? 0}
                              {" • "}
                              <span className="font-semibold">Failed: </span>
                              {Math.max(0, (execResult.totalTestCases ?? 0) - (execResult.passedTestCases ?? 0))}
                            </div>
                            {execResult.executionTime != null && (
                              <div>
                                <span className="font-semibold">Duration: </span>
                                {Math.round(Number(execResult.executionTime))} ms
                              </div>
                            )}
                            <div>
                              <span className="font-semibold">Marks: </span>
                              {execResult.obtainedMarks ?? execResult.score ?? 0} /{" "}
                              {execResult.maxMarks ?? problem?.maxMarks ?? problem?.marks ?? 100}
                            </div>
                            <div>
                              <span className="font-semibold">Program Status: </span>
                              <span style={{ color: execResult.status === "ACCEPTED" ? palette.success : palette.accent }}>
                                {execResult.status === "ACCEPTED" ? "Completed" : "Submitted"}
                              </span>
                            </div>
                            <div>
                              <span className="font-semibold">Faculty Marks: </span>
                              <span style={{ color: execResult.facultyMarksStatus === "PUBLISHED" ? palette.success : palette.muted }}>
                                {execResult.facultyMarksStatus === "PUBLISHED"
                                  ? `${execResult.facultyAwardedMarks ?? 0}`
                                  : "Not Assigned"}
                              </span>
                            </div>
                            <div className="w-full mt-1">
                              <div className="h-1.5 w-full rounded-full overflow-hidden bg-zinc-200 dark:bg-zinc-800">
                                <div
                                  className="h-full transition-all"
                                  style={{
                                    width: `${(execResult.totalTestCases ?? 0) > 0 ? Math.round(((execResult.passedTestCases ?? 0) / (execResult.totalTestCases ?? 1)) * 100) : 0}%`,
                                    backgroundColor: execResult.status === "ACCEPTED" ? palette.success : palette.error,
                                  }}
                                />
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                    {execResult && execResult.status === "ACCEPTED" && labSequence?.allocated && (
                      <div
                        className="rounded-lg border-2 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        style={{ borderColor: "#2D493B", backgroundColor: "rgba(45,73,59,0.08)" }}
                      >
                        <div className="space-y-0.5 flex-1 min-w-[200px]">
                          <p className="font-bold text-[#2D493B] dark:text-[#F3EADB]">
                            Laboratory experiment completed successfully.
                          </p>
                          <p className="text-[11px] opacity-85">
                            Use your remaining laboratory time to solve approved practice problems.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              localStorage.setItem(getStorageKey(language), code);
                              setIsAuthorizedExit(true);
                              exitFullscreen();
                              navigate("/student/practice");
                            }}
                            className="inline-flex items-center rounded bg-[#2D493B] px-2.5 py-1.5 text-[11px] font-semibold text-[#F3EADB] hover:opacity-90"
                          >
                            Open Practice Problems
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              localStorage.setItem(getStorageKey(language), code);
                              setIsAuthorizedExit(true);
                              exitFullscreen();
                              navigate("/student/labs");
                            }}
                            className="inline-flex items-center rounded border border-[#2D493B]/40 px-2.5 py-1.5 text-[11px] font-semibold text-[#2D493B] dark:text-[#F3EADB] hover:bg-[#2D493B]/10"
                          >
                            View Laboratory Record
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveTab("testcases")}
                            className="inline-flex items-center rounded border px-2.5 py-1.5 text-[11px] font-medium hover:bg-muted"
                          >
                            Continue Later
                          </button>
                        </div>
                      </div>
                    )}
                    {execResult && execResult.status && execResult.status !== "QUEUED" && execResult.status !== "PROCESSING" && labSequence?.allocated && (
                      <div
                        className="rounded border p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        style={{ borderColor: "#2D493B", backgroundColor: palette.surface }}
                      >
                        {isFinalLabProgram ? (
                          <>
                            <span className="font-semibold text-[#2D493B] dark:text-[#F3EADB]">
                              Final program completed ({labProgress?.submittedCount ?? 0}/{labProgress?.totalPrograms ?? 0} submitted • {labProgress?.facultyApprovedCount ?? 0} approved)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                localStorage.setItem(getStorageKey(language), code);
                                setIsAuthorizedExit(true);
                                exitFullscreen();
                                navigate("/student/labs");
                              }}
                              className="inline-flex items-center gap-1.5 rounded bg-[#2D493B] px-3 py-1.5 text-xs font-semibold text-[#F3EADB] hover:opacity-90"
                            >
                              View Laboratory Progress →
                            </button>
                          </>
                        ) : nextLabProgram ? (
                          <>
                            <div>
                              <span className="text-[11px] uppercase tracking-wider font-semibold" style={{ color: palette.muted }}>
                                Next Assigned Program
                              </span>
                              <p className="font-bold">{nextLabProgram.title}</p>
                            </div>
                            <button
                              type="button"
                              disabled={Boolean(labSequence?.requireApprovalToAdvance)}
                              onClick={() => void switchToLabProgram(nextLabProgram.id)}
                              className="inline-flex items-center gap-1.5 rounded bg-[#FF7F50] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                            >
                              Next Program <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : null}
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
            </>
          )}
        </div>
      </div>

      {/* Blocking Mandatory Fullscreen Overlay */}
      {!isBrowserFullscreen && !isSuspended && !leaseConflict && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="relative w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-2xl space-y-4">
            <div className="absolute right-4 top-4 z-50 flex items-center gap-1.5">
              <WorkspaceNotificationBell blockNavigation={true} />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLogoutConfirmOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1.5 text-xs font-medium text-destructive hover:bg-muted"
                aria-label="Logout"
                title="Logout"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-[#064E3B]">
              <Maximize className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-bold text-foreground">
              {violationCount > 0 ? "Re-enter Fullscreen Required" : "Mandatory Fullscreen Mode"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {violationCount > 0
                ? `Fullscreen was exited (${violationCount}/${maxViolations} violations). Your code is preserved. Re-enter fullscreen to resume Run and Submit.`
                : "Run and Submit are enabled only inside active browser fullscreen mode. Your code is preserved."}
            </p>
            <button
              type="button"
              onClick={() => void enterFullscreen()}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#F58220] px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90"
            >
              <Maximize className="h-4 w-4" />
              {violationCount > 0 ? "Re-enter Fullscreen" : "Enter Fullscreen"}
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Sliding Navigation Drawer */}
      {navDrawerOpen && (
        <div
          className="fixed inset-0 z-[80] flex bg-black/50"
          onClick={() => setNavDrawerOpen(false)}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div
            role="navigation"
            aria-label="Fullscreen Navigation Menu"
            className="h-full w-64 bg-[#2D493B] text-white shadow-2xl flex flex-col p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <span className="text-sm font-bold tracking-tight">RGMCSE Navigation</span>
              <button
                type="button"
                onClick={() => setNavDrawerOpen(false)}
                className="rounded p-1 text-white/80 hover:bg-white/10 hover:text-white"
                aria-label="Close navigation menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2 text-xs">
              {labSequence?.allocated && labProgramsList.length > 0 && (
                <div className="rounded-lg bg-white/10 p-2 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setLabProgramsOpen((o) => !o)}
                    className="flex w-full items-center justify-between text-left font-bold text-[#F3EADB]"
                  >
                    <span>Current Laboratory Programs ({labSequence.subjectCode})</span>
                    {labProgramsOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </button>
                  {labProgress && (
                    <p className="text-[10px] text-white/75">
                      Submitted: {labProgress.submittedCount}/{labProgress.totalPrograms} • Approved: {labProgress.facultyApprovedCount}
                    </p>
                  )}
                  {labProgramsOpen && (
                    <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
                      {labProgramsList.map((lp: any) => {
                        const isActive = lp.id === problemId;
                        const statusLabel =
                          lp.status === "APPROVED" || lp.status === "PENDING_FACULTY_REVIEW" || lp.status === "COMPLETED"
                            ? "Completed"
                            : lp.status === "REJECTED"
                            ? "Needs Revision"
                            : lp.status === "SUBMITTED"
                            ? "Submitted"
                            : lp.status === "IN_PROGRESS"
                            ? "In Progress"
                            : "Not Attempted";
                        return (
                          <button
                            key={lp.id}
                            type="button"
                            onClick={() => void switchToLabProgram(lp.id, labSequence.subjectCode)}
                            className={`w-full text-left rounded-md px-2 py-1.5 transition-colors border ${
                              isActive
                                ? "bg-[#FF7F50] border-[#FF7F50] text-white font-semibold"
                                : "bg-white/5 border-white/10 text-white/90 hover:bg-white/15"
                            }`}
                          >
                            <div className="truncate text-[11px]">{lp.experimentNumber}. {lp.title}</div>
                            <div className={`text-[10px] ${isActive ? "text-white/90" : "text-white/65"}`}>
                              {statusLabel}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              <div className="space-y-1">
              {[
                { label: "Dashboard", href: "/student/dashboard" },
                { label: "My Laboratories", href: "/student/labs" },
                { label: "Laboratory Records", href: "/student/labs#records" },
                { label: "Practice Problems", href: "/student/practice" },
                { label: "Coding Contests", href: "/student/contests" },
                { label: "Coding Battles", href: "/student/battles" },
                { label: "Unified Leaderboard", href: "/student/leaderboard" },
                { label: "Community", href: "/discussions" },
                { label: "Feedback", href: "/student/feedback" },
                { label: "My Profile", href: "/student/profile" },
              ].map((item) => (
                <button
                  key={item.href}
                  type="button"
                  onClick={() => {
                    localStorage.setItem(getStorageKey(language), code);
                    setNavDrawerOpen(false);
                    if (isRestricted || isBrowserFullscreen) {
                      setPendingNavHref(item.href);
                    } else {
                      navigate(item.href);
                    }
                  }}
                  className="w-full text-left rounded-lg px-3 py-2 font-medium text-white/90 hover:bg-[#FF7F50] hover:text-white transition-colors"
                >
                  {item.label}
                </button>
              ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Navigation Confirmation Dialog inside Fullscreen */}
      {pendingNavHref && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-5 text-foreground shadow-2xl space-y-3">
            <h3 className="text-sm font-bold">Leave Compiler Workspace?</h3>
            <p className="text-xs text-muted-foreground">
              Your current code has been saved locally. Leaving exits fullscreen mode; any active assessment restrictions or violation counts remain enforced.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingNavHref(null)}
                className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
              >
                Stay in Compiler
              </button>
              <button
                type="button"
                onClick={() => {
                  const dest = pendingNavHref;
                  setIsAuthorizedExit(true);
                  setPendingNavHref(null);
                  exitFullscreen();
                  navigate(dest);
                }}
                className="rounded-md bg-[#FF7F50] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
              >
                Save &amp; Navigate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Logout Confirmation Dialog inside Fullscreen */}
      {logoutConfirmOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-5 text-foreground shadow-2xl space-y-3">
            <h3 className="text-sm font-bold">Confirm Sign Out</h3>
            <p className="text-xs text-muted-foreground">
              Your current code will be saved, active execution will stop, and existing assessment violations or suspensions will be preserved.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => setLogoutConfirmOpen(false)}
                className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={loggingOut}
                onClick={async () => {
                  setLoggingOut(true);
                  setIsAuthorizedExit(true);
                  try {
                    localStorage.setItem(getStorageKey(language), code);
                    await api.post("/auth/logout", { emergency: false }).catch(() => {});
                  } finally {
                    exitFullscreen();
                    await queryClient.cancelQueries().catch(() => {});
                    queryClient.clear();
                    clearAuth();
                    setLogoutConfirmOpen(false);
                    setLoggingOut(false);
                    navigate("/login", { replace: true });
                  }
                }}
                className="rounded-md bg-destructive px-3 py-1.5 text-xs font-semibold text-destructive-foreground hover:opacity-90 disabled:opacity-50"
              >
                {loggingOut ? "Signing Out..." : "Sign Out"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Status Strip */}
      {(policy?.compilerAccessStatus === "SUSPENDED" || isSuspended || violationCount > 0) && (
        <div
          className="border-t px-4 py-3 text-xs space-y-1.5"
          style={{
            borderColor: palette.error,
            backgroundColor: palette.surface,
            color: palette.text,
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-sm flex items-center gap-2" style={{ color: palette.error }}>
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {policy?.compilerAccessStatus === "SUSPENDED"
                ? "COMPILER ACCESS SUSPENDED"
                : isSuspended || policy?.compilerAccessStatus === "REVIEW_LOCKED"
                ? "COMPILER LOCKED — PENDING FACULTY REVIEW"
                : `ANTI-CHEATING WARNING (${violationCount}/${maxViolations})`}
            </div>
            <span className="font-mono font-semibold">
              Violations: {violationCount}/{maxViolations} • Status: {policy?.compilerAccessStatus === "SUSPENDED" ? "SUSPENDED" : isSuspended ? "REVIEW_LOCKED" : "WARNING"}
            </span>
          </div>
          <p className="text-xs">
            {policy?.compilerAccessStatus === "SUSPENDED"
              ? "Your violation has been approved by faculty. Compiler access will automatically resume after 24 hours."
              : isSuspended || policy?.compilerAccessStatus === "REVIEW_LOCKED"
              ? "Your compiler access is temporarily locked while your violation is being reviewed by your assigned faculty. Your latest code has been saved."
              : violationBanner || "Stay in fullscreen and avoid switching tabs. Reaching 3 violations locks execution."}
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
        className="flex items-center justify-between border-t px-3 py-1 text-[11px]"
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
