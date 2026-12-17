import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Maximize2,
  Minimize2,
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
import type { ExecutionHistoryEntry } from "./compiler/ExecutionHistoryPanel";

const AiAssistantDrawer = lazy(() =>
  import("./compiler/AiAssistantDrawer").then((m) => ({ default: m.AiAssistantDrawer }))
);
const ExecutionHistoryPanel = lazy(() =>
  import("./compiler/ExecutionHistoryPanel").then((m) => ({ default: m.ExecutionHistoryPanel }))
);

type ExecTab = "output" | "input" | "tests" | "problems" | "history" | "graphs";

const LANGUAGES = [
  { id: "PYTHON", label: "Python 3", ext: "py", apiLang: "PYTHON" },
  { id: "PYTHON_ML", label: "Python ML", ext: "py", apiLang: "PYTHON" },
  { id: "C", label: "C (GCC)", ext: "c", apiLang: "C" },
  { id: "CPP", label: "C++ 17", ext: "cpp", apiLang: "CPP" },
  { id: "JAVA", label: "Java 21", ext: "java", apiLang: "JAVA" },
  { id: "JAVASCRIPT", label: "JavaScript", ext: "js", apiLang: "JAVASCRIPT" },
] as const;

const STARTER_CODE: Record<string, string> = {
  PYTHON: `# CYNEX CodeArena - Python 3\ndef main():\n    print("Hello, CYNEX CodeArena!")\n\nif __name__ == "__main__":\n    main()\n`,
  PYTHON_ML: `# CYNEX CodeArena - Python Machine Learning (NumPy, Pandas, Matplotlib)\nimport numpy as np\nimport pandas as pd\nimport matplotlib\nmatplotlib.use("Agg")\nimport matplotlib.pyplot as plt\n\nx = np.array([1, 2, 3, 4, 5])\ndf = pd.DataFrame({"x": x, "y": x ** 2})\nprint(df.to_string(index=False))\n\nplt.figure(figsize=(5, 3))\nplt.plot(df["x"], df["y"], marker="o")\nplt.title("y = x^2")\nplt.tight_layout()\nplt.savefig("plot.png")\n`,
  CPP: `// CYNEX CodeArena - C++17\n#include <iostream>\nusing namespace std;\n\nint main() {\n    cout << "Hello, CYNEX CodeArena!" << endl;\n    return 0;\n}\n`,
  C: `// CYNEX CodeArena - C\n#include <stdio.h>\n\nint main() {\n    printf("Hello, CYNEX CodeArena!\\n");\n    return 0;\n}\n`,
  JAVA: `// CYNEX CodeArena - Java 21\npublic class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello, CYNEX CodeArena!");\n    }\n}\n`,
  JAVASCRIPT: `// CYNEX CodeArena - JavaScript (Node.js)\nconsole.log("Hello, CYNEX CodeArena!");\n`,
};

const LAYOUT_PREF_KEY = "cynex-compiler-layout-v1";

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
      return "Running";
    case "ACCEPTED":
      return "Completed";
    case "COMPILATION_ERROR":
      return "Compilation Error";
    case "RUNTIME_ERROR":
      return "Runtime Error";
    case "TIME_LIMIT_EXCEEDED":
      return "Time Limit Exceeded";
    case "MEMORY_LIMIT_EXCEEDED":
      return "Memory Limit Exceeded";
    case "WRONG_ANSWER":
      return "Wrong Answer";
    case "CANCELLED":
      return "Cancelled";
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

  const [language, setLanguage] = useState<string>(initialPrefs.language || "PYTHON");
  const [code, setCode] = useState<string>(() => {
    const key = `cynex-code-${problemId || "sandbox"}-${initialPrefs.language || "PYTHON"}`;
    return localStorage.getItem(key) ?? STARTER_CODE[initialPrefs.language || "PYTHON"] ?? "";
  });
  const stdinStorageKey = `cynex-stdin-${problemId || "sandbox"}`;
  const [stdin, setStdin] = useState<string>(() => localStorage.getItem(stdinStorageKey) ?? "");
  useEffect(() => {
    try {
      localStorage.setItem(stdinStorageKey, stdin);
    } catch {}
  }, [stdinStorageKey, stdin]);
  const [fontSize, setFontSize] = useState<number>(Number(initialPrefs.fontSize) || 14);
  const [wordWrap, setWordWrap] = useState<boolean>(Boolean(initialPrefs.wordWrap));
  const [panelWidthPct, setPanelWidthPct] = useState<number>(Number(initialPrefs.panelWidthPct) || 40);
  const [activeTab, setActiveTab] = useState<ExecTab>(initialPrefs.activeTab || "output");
  const [bottomBarOpen, setBottomBarOpen] = useState<boolean>(initialPrefs.bottomBarOpen !== false);
  const [fullscreen, setFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  // Execution state
  const [execState, setExecState] = useState<string>("Ready");
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [execResult, setExecResult] = useState<any>(null);
  const [execError, setExecError] = useState<string | null>(null);
  const [history, setHistory] = useState<ExecutionHistoryEntry[]>([]);
  const [copiedOutput, setCopiedOutput] = useState(false);

  const runAbortRef = useRef<AbortController | null>(null);
  const activeJobIdRef = useRef<string | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  // Centralized compiler status manager (independent of editor mounting)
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

  const mode: "PRACTICE" | "LAB" | "CONTEST" = policy?.mode || "PRACTICE";
  const isRestricted = mode === "LAB" || mode === "CONTEST";
  const allowAi = !isRestricted && policy?.allowAi !== false;

  // Assessment security state (LAB / CONTEST only)
  const [violationCount, setViolationCount] = useState(0);
  const [isSuspended, setIsSuspended] = useState(false);
  const [violationBanner, setViolationBanner] = useState<string | null>(null);
  const lastViolationTsRef = useRef<number>(0);

  useEffect(() => {
    if (policy) {
      setViolationCount(policy.violationCount || 0);
      setIsSuspended(Boolean(policy.isSuspended));
    }
  }, [policy]);

  useEffect(() => {
    if (!allowAi && aiOpen) setAiOpen(false);
  }, [allowAi, aiOpen]);

  // Persist layout preferences
  useEffect(() => {
    try {
      localStorage.setItem(
        LAYOUT_PREF_KEY,
        JSON.stringify({ language, fontSize, wordWrap, panelWidthPct, activeTab, bottomBarOpen })
      );
    } catch {}
  }, [language, fontSize, wordWrap, panelWidthPct, activeTab, bottomBarOpen]);

  // Anti-cheating listeners ONLY in restricted LAB/CONTEST mode
  useEffect(() => {
    if (!isRestricted || !policy?.antiCheatingEnabled || isSuspended) return;

    const reportViolation = async (type: string, description: string) => {
      const now = Date.now();
      if (now - lastViolationTsRef.current < 3000) return;
      lastViolationTsRef.current = now;
      try {
        const res = await api.post("/portal/assessment/violation", {
          eventId: `${policy.sessionId}-${now}`,
          type,
          description,
        });
        const d = res.data?.data;
        if (d) {
          setViolationCount(d.violationCount);
          if (d.isSuspended) {
            setIsSuspended(true);
            setViolationBanner("Session suspended after 3 confirmed violations. Contact faculty to reactivate.");
          } else if (d.action === "FINAL_WARNING") {
            setViolationBanner("Final Warning (2/3): One more violation will suspend this assessment session.");
          } else if (d.action === "WARNING") {
            setViolationBanner("Warning (1/3): Tab switching is restricted during this assessment.");
          }
        }
      } catch {}
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        void reportViolation("TAB_SWITCH", "Switched browser tab during restricted assessment");
      }
    };
    const onClipboard = (e: ClipboardEvent) => {
      if (!policy.allowClipboard) {
        e.preventDefault();
        toast.warning("Copy/Paste is disabled during this restricted assessment.");
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("copy", onClipboard);
    document.addEventListener("paste", onClipboard);
    document.addEventListener("cut", onClipboard);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("copy", onClipboard);
      document.removeEventListener("paste", onClipboard);
      document.removeEventListener("cut", onClipboard);
    };
  }, [isRestricted, policy, isSuspended]);

  // Load saved code when switching language or problem
  const storageKey = `cynex-code-${problemId || "sandbox"}-${language}`;
  useEffect(() => {
    const saved = localStorage.getItem(storageKey);
    setCode(saved !== null ? saved : STARTER_CODE[language] || "");
  }, [storageKey, language]);

  // Debounced autosave
  const handleCodeChange = useCallback(
    (next: string) => {
      setCode(next);
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = window.setTimeout(() => {
        localStorage.setItem(storageKey, next);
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
    const starter = STARTER_CODE[language] || "";
    setCode(starter);
    localStorage.setItem(storageKey, starter);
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

  // Resizable split drag handlers
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingRef.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      const rightPct = ((rect.right - e.clientX) / rect.width) * 100;
      setPanelWidthPct(Math.max(25, Math.min(60, Math.round(rightPct))));
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const handleRun = useCallback(async () => {
    if (running || submitting || isSuspended || !compilerStatus.canExecute) return;
    const langMeta = LANGUAGES.find((l) => l.id === language) || LANGUAGES[0];
    const controller = new AbortController();
    runAbortRef.current = controller;

    setRunning(true);
    setExecState("Running");
    setExecError(null);
    setExecResult(null);
    setActiveTab("output");

    try {
      const res = await api.post(
        "/compiler/run",
        {
          ...(problemId ? { problemId } : {}),
          language: langMeta.apiLang,
          code,
          stdin,
        },
        { signal: controller.signal }
      );
      const out = res.data?.data || res.data;
      setExecResult(out);
      const mapped = mapExecStateLabel(out?.status);
      setExecState(mapped);
      if (Array.isArray(out?.artifacts) && out.artifacts.length > 0) {
        setActiveTab("graphs");
      }
      setHistory((prev) => [
        {
          id: `${Date.now()}`,
          timestamp: new Date().toISOString(),
          language: langMeta.label,
          status: mapped,
          executionTimeMs: out?.executionTimeMs,
          stdoutPreview: (out?.stdout || out?.stderr || "").trim().slice(0, 100),
          stdinPreview: stdin.slice(0, 80),
        },
        ...prev.slice(0, 19),
      ]);
    } catch (err: any) {
      if (controller.signal.aborted) {
        setExecState("Cancelled");
        setExecError("Execution cancelled by user.");
      } else if (err?.response?.status === 503) {
        setExecState("Compiler Unavailable");
        setExecError("Compiler execution is temporarily unavailable. Please try again later.");
      } else {
        setExecState("Execution Failed");
        setExecError(
          err?.response?.data?.message ||
            err?.response?.data?.error ||
            "Compiler execution failed."
        );
      }
    } finally {
      if (runAbortRef.current === controller) runAbortRef.current = null;
      setRunning(false);
    }
  }, [running, submitting, isSuspended, compilerStatus.canExecute, language, problemId, code, stdin]);

  const handleStop = useCallback(async () => {
    if (runAbortRef.current) {
      runAbortRef.current.abort();
      runAbortRef.current = null;
    }
    if (activeJobIdRef.current) {
      const jobId = activeJobIdRef.current;
      activeJobIdRef.current = null;
      try {
        await api.delete(`/compiler/jobs/${jobId}`);
      } catch {}
    }
    setRunning(false);
    setSubmitting(false);
    setExecState("Cancelled");
  }, []);

  async function handleSubmit() {
    if (!problemId || isSuspended) {
      await handleRun();
      return;
    }
    if (running || submitting || !compilerStatus.canExecute) return;
    const langMeta = LANGUAGES.find((l) => l.id === language) || LANGUAGES[0];
    setSubmitting(true);
    setExecState("Queued");
    setExecError(null);
    setExecResult(null);
    setActiveTab("output");
    try {
      const res = await api.post("/compiler/submit", {
        problemId,
        language: langMeta.apiLang,
        code,
      });
      const out = res.data?.data || res.data;
      activeJobIdRef.current = out?.jobId || out?.id || null;
      setExecResult(out);
      setExecState(mapExecStateLabel(out?.status || "QUEUED"));
      toast.success("Submission queued for evaluation");
    } catch (err: any) {
      setExecState("Submission Failed");
      setExecError(err?.response?.data?.message || err?.response?.data?.error || "Submission failed.");
    } finally {
      setSubmitting(false);
    }
  }

  // Color system tokens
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
  const artifacts: any[] = Array.isArray(execResult?.artifacts) ? execResult.artifacts : [];

  return (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-50 flex flex-col overflow-hidden"
          : "flex h-[calc(100vh-4.5rem)] min-h-[560px] flex-col overflow-hidden border"
      }
      style={{
        backgroundColor: palette.appBg,
        borderColor: palette.border,
        color: palette.text,
      }}
    >
      {/* Watermark in restricted LAB/CONTEST mode */}
      {isRestricted && policy?.showWatermark && regNo && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 flex flex-wrap items-center justify-around gap-24 overflow-hidden select-none opacity-[0.05]"
        >
          {Array.from({ length: 12 }).map((_, i) => (
            <span key={i} className="text-2xl font-bold tracking-widest -rotate-45">
              {regNo}
            </span>
          ))}
        </div>
      )}

      {/* Restricted Assessment Banner */}
      {isRestricted && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
          style={{ borderColor: palette.border, backgroundColor: palette.surface }}
        >
          <div className="flex items-center gap-2">
            <StatusBadge label={`${mode} ASSESSMENT`} variant="accent" dot />
            <span className="font-semibold">{policy?.title || "Active Assessment"}</span>
          </div>
          <div className="flex items-center gap-3">
            {typeof policy?.remainingSeconds === "number" && (
              <span className="flex items-center gap-1 font-mono font-semibold">
                <Clock className="h-3.5 w-3.5 text-[#FF6D24]" />
                {Math.floor(policy.remainingSeconds / 60)}m {policy.remainingSeconds % 60}s
              </span>
            )}
            <span>
              Violations: <strong>{violationCount}</strong> / {policy?.maxViolations || 3}
            </span>
          </div>
        </div>
      )}

      {violationBanner && (
        <div
          className="flex items-center gap-2 border-b px-3 py-1.5 text-xs"
          style={{ borderColor: palette.error, color: palette.error, backgroundColor: palette.surface }}
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          <span>{violationBanner}</span>
        </div>
      )}

      {/* Compact IDE Toolbar */}
      <div
        className="relative flex flex-wrap items-center justify-between gap-2 border-b px-2.5 py-1.5 text-xs"
        style={{ borderColor: palette.border, backgroundColor: palette.surface }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Programming language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="rounded border px-2 py-1 text-xs font-medium outline-none focus:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg, color: palette.text }}
          >
            {LANGUAGES.map((l) => (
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
              <button
                type="button"
                onClick={compilerStatus.retryNow}
                className="ml-1 hover:text-[#FF6D24]"
                aria-label="Retry compiler health check"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
            )}
          </div>

          <span
            className="rounded border px-2 py-1 text-[11px] font-semibold uppercase tracking-wide"
            style={{ borderColor: palette.border, color: palette.muted }}
          >
            {mode}
          </span>

          <select
            aria-label="Font size"
            value={fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
            className="hidden sm:inline-block rounded border px-1.5 py-1 text-xs outline-none"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg, color: palette.text }}
          >
            {[12, 13, 14, 15, 16, 18, 20].map((s) => (
              <option key={s} value={s}>
                {s}px
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleManualSave}
            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            title="Save locally (Ctrl+S)"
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
              title="Download source file"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            title="Reset to template"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={!compilerStatus.canExecute || running || submitting || isSuspended}
            className="inline-flex items-center gap-1 rounded bg-[#FF6D24] px-3 py-1 text-xs font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            title="Run Code (Ctrl+Enter)"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? "Running..." : "Run Code"}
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
              disabled={!compilerStatus.canExecute || running || submitting || isSuspended}
              className="inline-flex items-center gap-1 rounded px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
              style={{ backgroundColor: palette.success }}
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
              style={{
                borderColor: aiOpen ? palette.accent : palette.border,
                backgroundColor: palette.editorBg,
              }}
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
            aria-label="Toggle light/dark theme"
          >
            {themeMode === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen((o) => !o)}
            className="inline-flex items-center rounded border p-1.5 hover:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            aria-label="Editor settings"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className="inline-flex items-center rounded border p-1.5 hover:border-[#FF6D24]"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
            aria-label="Toggle fullscreen"
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>

        {settingsOpen && (
          <div
            className="absolute right-2 top-10 z-30 w-56 space-y-2 rounded border p-3 text-xs shadow-lg"
            style={{ borderColor: palette.border, backgroundColor: palette.editorBg }}
          >
            <label className="flex items-center justify-between cursor-pointer">
              <span>Word Wrap</span>
              <input
                type="checkbox"
                checked={wordWrap}
                onChange={(e) => setWordWrap(e.target.checked)}
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Status Bar</span>
              <input
                type="checkbox"
                checked={bottomBarOpen}
                onChange={(e) => setBottomBarOpen(e.target.checked)}
              />
            </label>
          </div>
        )}
      </div>

      {/* Non-blocking compiler status notice when unavailable */}
      {!compilerStatus.canExecute && compilerStatus.state !== "Checking" && (
        <div
          className="flex items-center justify-between gap-2 border-b px-3 py-1 text-[11px]"
          style={{ borderColor: palette.border, backgroundColor: palette.surface, color: palette.muted }}
        >
          <span>{compilerStatus.message}</span>
          <button
            type="button"
            onClick={compilerStatus.retryNow}
            className="font-semibold text-[#FF6D24] hover:underline"
          >
            Retry
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div
        ref={splitContainerRef}
        className="flex flex-1 flex-col overflow-hidden lg:flex-row"
      >
        {/* Editor Pane */}
        <div className="min-h-[260px] flex-1 overflow-hidden">
          <CodeEditorPane
            language={language}
            value={code}
            onChange={handleCodeChange}
            themeMode={themeMode}
            fontSize={fontSize}
            wordWrap={wordWrap}
            readOnly={isSuspended}
            allowClipboard={!isRestricted || policy?.allowClipboard !== false}
            onRunShortcut={() => void handleRun()}
            onSaveShortcut={handleManualSave}
          />
        </div>

        {/* Desktop Drag Handle */}
        <div
          onMouseDown={() => {
            draggingRef.current = true;
          }}
          className="hidden w-1 cursor-col-resize transition hover:bg-[#FF6D24] lg:block"
          style={{ backgroundColor: palette.border }}
          aria-hidden="true"
        />

        {/* Execution Panel */}
        <div
          className="flex h-[42%] flex-col border-t lg:h-auto lg:border-t-0"
          style={{
            borderColor: palette.border,
            backgroundColor: palette.editorBg,
            width: typeof window !== "undefined" && window.innerWidth >= 1024 ? `${panelWidthPct}%` : "100%",
          }}
        >
          {/* Execution Tabs */}
          <div
            className="flex items-center justify-between border-b px-2"
            style={{ borderColor: palette.border, backgroundColor: palette.surface }}
          >
            <div className="flex overflow-x-auto text-xs">
              {(
                [
                  { id: "output", label: "Output" },
                  { id: "input", label: stdin.length > 0 ? "Custom Input •" : "Custom Input" },
                  { id: "tests", label: "Test Cases" },
                  { id: "problems", label: "Problems" },
                  { id: "history", label: "History" },
                  { id: "graphs", label: `Graphs${artifacts.length ? ` (${artifacts.length})` : ""}` },
                ] as { id: ExecTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className="whitespace-nowrap border-b-2 px-2.5 py-2 text-[11px] font-medium transition"
                  style={{
                    borderColor: activeTab === tab.id ? palette.accent : "transparent",
                    color: activeTab === tab.id ? palette.text : palette.muted,
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab === "output" && (
              <div className="flex items-center gap-1 pl-2">
                <button
                  type="button"
                  onClick={() => {
                    const textToCopy = [execResult?.stdout, execResult?.stderr, execResult?.compileOutput, execError]
                      .filter(Boolean)
                      .join("\n");
                    if (!textToCopy) return;
                    void navigator.clipboard.writeText(textToCopy);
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
                    setExecResult(null);
                    setExecError(null);
                    setExecState("Ready");
                  }}
                  className="rounded p-1 hover:text-[#FF6D24]"
                  aria-label="Clear terminal"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Tab Body */}
          <div className="flex-1 overflow-y-auto p-3 text-xs">
            {activeTab === "output" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2" style={{ borderColor: palette.border }}>
                  <span className="font-semibold" style={{ color: execError ? palette.error : palette.text }}>
                    {execState}
                  </span>
                  <div className="flex items-center gap-3 font-mono text-[11px]" style={{ color: palette.muted }}>
                    {typeof execResult?.executionTimeMs === "number" && <span>{execResult.executionTimeMs} ms</span>}
                    {typeof execResult?.memoryUsedKb === "number" && execResult.memoryUsedKb > 0 && (
                      <span>{execResult.memoryUsedKb} KB</span>
                    )}
                    {typeof execResult?.exitCode === "number" && <span>exit {execResult.exitCode}</span>}
                    {typeof execResult?.queuePosition === "number" && <span>queue #{execResult.queuePosition}</span>}
                  </div>
                </div>

                {execError && (
                  <pre className="whitespace-pre-wrap rounded border p-2.5 font-mono text-xs" style={{ borderColor: palette.error, color: palette.error }}>
                    {execError}
                  </pre>
                )}

                {execResult?.compileOutput && (
                  <div>
                    <div className="mb-1 text-[11px] font-semibold" style={{ color: palette.error }}>
                      Compilation Output
                    </div>
                    <pre className="whitespace-pre-wrap rounded border p-2.5 font-mono text-xs" style={{ borderColor: palette.border, backgroundColor: palette.surface }}>
                      {execResult.compileOutput}
                    </pre>
                  </div>
                )}

                {execResult?.stdout && (
                  <div>
                    <div className="mb-1 text-[11px] font-semibold" style={{ color: palette.muted }}>
                      Standard Output
                    </div>
                    <pre className="whitespace-pre-wrap rounded border p-2.5 font-mono text-xs" style={{ borderColor: palette.border, backgroundColor: palette.surface }}>
                      {execResult.stdout}
                    </pre>
                  </div>
                )}

                {execResult?.stderr && (
                  <div>
                    <div className="mb-1 text-[11px] font-semibold" style={{ color: palette.error }}>
                      Standard Error
                    </div>
                    <pre className="whitespace-pre-wrap rounded border p-2.5 font-mono text-xs" style={{ borderColor: palette.error, backgroundColor: palette.surface }}>
                      {execResult.stderr}
                    </pre>
                    {execResult?.status === "RUNTIME_ERROR" &&
                      /(NoSuchElementException|EOFError|EOF when reading a line|unexpected end of input)/i.test(
                        execResult.stderr
                      ) && (
                        <div
                          className="mt-2 rounded border px-2.5 py-2 text-[11px]"
                          style={{ borderColor: palette.accent, backgroundColor: palette.surface, color: palette.text }}
                        >
                          Your program may require additional input. Enter the required values in the{" "}
                          <button
                            type="button"
                            onClick={() => setActiveTab("input")}
                            className="font-semibold text-[#FF6D24] underline"
                          >
                            Custom Input
                          </button>{" "}
                          tab and run the program again.
                        </div>
                      )}
                  </div>
                )}

                {!execResult && !execError && (
                  <p style={{ color: palette.muted }}>
                    Press <strong>Run Code</strong> or <kbd className="rounded border px-1 py-0.5 text-[10px]">Ctrl+Enter</kbd> to execute.
                  </p>
                )}
              </div>
            )}

            {activeTab === "input" && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: palette.text }}>
                      Standard Input (stdin)
                    </label>
                    <p className="text-[11px]" style={{ color: palette.muted }}>
                      Supplied directly to your running program (spaces, newlines, and UTF-8 preserved).
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]" style={{ color: palette.muted }}>
                    <span>{stdin === "" ? 0 : stdin.split("\n").length} lines</span>
                    <span>•</span>
                    <span>{stdin.length} chars</span>
                    {stdin.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setStdin("")}
                        className="rounded border px-2 py-0.5 text-[11px] font-medium hover:border-[#FF6D24]"
                        style={{ borderColor: palette.border, color: palette.text }}
                      >
                        Clear Input
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  value={stdin}
                  onChange={(e) => setStdin(e.target.value)}
                  rows={9}
                  placeholder="Enter program input here, one value per line where required."
                  className="w-full rounded border p-2.5 font-mono text-xs outline-none focus:border-[#FF6D24]"
                  style={{ borderColor: palette.border, backgroundColor: palette.surface, color: palette.text }}
                />
              </div>
            )}

            {activeTab === "tests" && (
              <div className="space-y-2">
                {Array.isArray(execResult?.testResults) && execResult.testResults.length > 0 ? (
                  execResult.testResults.map((tr: any, i: number) => (
                    <div key={i} className="rounded border p-2.5" style={{ borderColor: palette.border, backgroundColor: palette.surface }}>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">Test Case #{i + 1}</span>
                        <span style={{ color: tr.passed ? palette.success : palette.error }}>
                          {tr.passed ? "Passed" : tr.status || "Failed"}
                        </span>
                      </div>
                    </div>
                  ))
                ) : (
                  <p style={{ color: palette.muted }}>
                    {problemId
                      ? "Submit your solution to evaluate sample and hidden test cases."
                      : "Open a practice or lab problem to run structured test cases."}
                  </p>
                )}
              </div>
            )}

            {activeTab === "problems" && (
              <div className="space-y-2">
                {problem ? (
                  <>
                    <h3 className="text-sm font-semibold">{problem.title}</h3>
                    <p className="whitespace-pre-wrap leading-relaxed" style={{ color: palette.muted }}>
                      {problem.description}
                    </p>
                  </>
                ) : (
                  <div className="space-y-2">
                    <p style={{ color: palette.muted }}>
                      You are in free Practice Sandbox mode.
                    </p>
                    <Link
                      to="/student/practice"
                      className="inline-block font-semibold text-[#FF6D24] hover:underline"
                    >
                      Browse Practice Problems →
                    </Link>
                  </div>
                )}
              </div>
            )}

            {activeTab === "history" && (
              <Suspense fallback={<p style={{ color: palette.muted }}>Loading history...</p>}>
                <ExecutionHistoryPanel entries={history} themeMode={themeMode} />
              </Suspense>
            )}

            {activeTab === "graphs" && (
              <div className="space-y-3">
                {artifacts.length === 0 ? (
                  <p style={{ color: palette.muted }}>
                    Save a plot using <code>plt.savefig("plot.png")</code> in Python ML to render graphs here.
                  </p>
                ) : (
                  artifacts.map((art, i) => (
                    <div key={i} className="rounded border p-2" style={{ borderColor: palette.border, backgroundColor: "#FFFFFF" }}>
                      <img
                        src={`data:${art.mimeType || "image/png"};base64,${art.base64}`}
                        alt={art.filename || `Graph ${i + 1}`}
                        className="max-h-72 w-full object-contain"
                      />
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Lazy AI Assistant Drawer */}
        {allowAi && aiOpen && (
          <div className="h-[40%] w-full lg:h-auto lg:w-80">
            <Suspense fallback={<div className="p-3 text-xs">Loading AI Assistant...</div>}>
              <AiAssistantDrawer
                language={language}
                code={code}
                errorContext={execError || execResult?.stderr || execResult?.compileOutput || ""}
                themeMode={themeMode}
                onClose={() => setAiOpen(false)}
              />
            </Suspense>
          </div>
        )}
      </div>

      {/* Collapsible Bottom Terminal / Status Strip */}
      <div
        className="flex items-center justify-between border-t px-3 py-1 text-[11px]"
        style={{ borderColor: palette.border, backgroundColor: palette.surface, color: palette.muted }}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setBottomBarOpen((o) => !o)}
            className="inline-flex items-center gap-1 font-medium hover:text-[#FF6D24]"
          >
            <Terminal className="h-3 w-3" />
            <span>{execState}</span>
            {bottomBarOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
          </button>
          {bottomBarOpen && savedAt && <span>Autosaved {savedAt}</span>}
        </div>
        {bottomBarOpen && (
          <div className="flex items-center gap-3 font-mono">
            <span>
              Containers: {compilerStatus.activeContainers}/{compilerStatus.maxConcurrentContainers}
            </span>
            <span>Ctrl+Enter: Run</span>
            <span>Ctrl+S: Save</span>
          </div>
        )}
      </div>
    </div>
  );
}
