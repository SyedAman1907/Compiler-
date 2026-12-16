import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import Editor from "@monaco-editor/react";
import {
  AlertTriangle,
  Bot,
  Check,
  Clock,
  Copy,
  Maximize2,
  MessageSquare,
  Minimize2,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api } from "@/services/api";
import { useThemeStore } from "@/stores/themeStore";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { StatusBadge } from "@/components/ui/status-badge";
import { Textarea } from "@/components/ui/textarea";
import { CompilerSkeleton } from "@/components/skeletons/Skeletons";

const STARTER_CODE: Record<string, string> = {
  PYTHON: `# CYNEX CodeArena - Python 3\ndef main():\n    print("Hello, CYNEX CodeArena!")\n\nif __name__ == "__main__":\n    main()\n`,
  CPP: `// CYNEX CodeArena - C++17\n#include <iostream>\nusing namespace std;\n\nint main() {\n    cout << "Hello, CYNEX CodeArena!" << endl;\n    return 0;\n}\n`,
  C: `// CYNEX CodeArena - C\n#include <stdio.h>\n\nint main() {\n    printf("Hello, CYNEX CodeArena!\\n");\n    return 0;\n}\n`,
  JAVA: `// CYNEX CodeArena - Java\npublic class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello, CYNEX CodeArena!");\n    }\n}\n`,
  JAVASCRIPT: `// CYNEX CodeArena - JavaScript (Node.js)\nconsole.log("Hello, CYNEX CodeArena!");\n`,
};

const MONACO_LANG_MAP: Record<string, string> = {
  PYTHON: "python",
  CPP: "cpp",
  C: "c",
  JAVA: "java",
  JAVASCRIPT: "javascript",
};

const AI_QUICK_ACTIONS = [
  { label: "Explain My Code", prompt: "Explain what this code does concisely." },
  { label: "Find the Bug", prompt: "Identify any bugs or edge cases in this code." },
  { label: "Suggest an Approach", prompt: "Suggest a clean algorithmic approach." },
  { label: "Time Complexity", prompt: "Analyze the time complexity concisely." },
  { label: "Space Complexity", prompt: "Analyze the space complexity concisely." },
  { label: "Improve Code", prompt: "Suggest cleaner, more idiomatic improvements." },
  { label: "Explain Execution Error", prompt: "Explain why this code produced an error and how to fix it." },
];

interface AiMessage {
  role: "user" | "assistant";
  text: string;
}

function formatStatusLabel(status?: string): string {
  switch (status) {
    case "QUEUED":
      return "Queued";
    case "PROCESSING":
      return "Running";
    case "ACCEPTED":
      return "Execution Successful";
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
    default:
      return status || "Ready";
  }
}

export function CompilerWorkspacePage() {
  const [searchParams] = useSearchParams();
  const problemId = searchParams.get("problemId");
  const { theme } = useThemeStore();
  const { student, user } = useAuthStore();

  const [language, setLanguage] = useState<string>("PYTHON");
  const [code, setCode] = useState<string>(STARTER_CODE.PYTHON);
  const [stdin, setStdin] = useState<string>("");
  const [fontSize, setFontSize] = useState<number>(14);
  const [fullscreen, setFullscreen] = useState(false);

  // Execution state
  const [execState, setExecState] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [execResult, setExecResult] = useState<any>(null);
  const [execError, setExecError] = useState<string | null>(null);

  // Collapsible AI Assistant state (Practice Mode only)
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInput, setAiInput] = useState("");
  const [aiMessages, setAiMessages] = useState<AiMessage[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  // Assessment security state (LAB / CONTEST only)
  const [violationCount, setViolationCount] = useState(0);
  const [isSuspended, setIsSuspended] = useState(false);
  const [violationBanner, setViolationBanner] = useState<string | null>(null);
  const lastViolationTsRef = useRef<number>(0);

  const { data: policy } = useQuery({
    queryKey: ["assessment-policy"],
    queryFn: async () => {
      const res = await api.get("/portal/assessment/policy");
      return res.data?.data;
    },
    refetchInterval: 30000,
  });

  const { data: healthData, refetch: refetchHealth } = useQuery({
    queryKey: ["compiler-health"],
    queryFn: async () => {
      try {
        const res = await api.get("/compiler/health");
        return res.data?.data || res.data;
      } catch (err: any) {
        return {
          healthy: false,
          provider: "docker",
          executionEnabled: false,
          statusLabel: "Compiler Offline",
          message: err?.response?.data?.error || "Docker compiler engine unreachable",
        };
      }
    },
    refetchInterval: 10000,
  });

  const { data: problem, isLoading: problemLoading } = useQuery({
    queryKey: ["problem-detail", problemId],
    queryFn: async () => {
      const res = await api.get(`/problems/${problemId}`);
      return res.data?.data;
    },
    enabled: Boolean(problemId),
  });

  const mode: "PRACTICE" | "LAB" | "CONTEST" = policy?.mode || "PRACTICE";
  const isRestricted = mode === "LAB" || mode === "CONTEST";
  const allowAi = !isRestricted && policy?.allowAi !== false;

  useEffect(() => {
    if (policy) {
      setViolationCount(policy.violationCount || 0);
      setIsSuspended(Boolean(policy.isSuspended));
    }
  }, [policy]);

  // Ensure AI panel is closed if assessment becomes restricted
  useEffect(() => {
    if (!allowAi && aiOpen) {
      setAiOpen(false);
    }
  }, [allowAi, aiOpen]);

  // Anti-cheating listeners ONLY active in restricted LAB/CONTEST mode
  useEffect(() => {
    if (!isRestricted || !policy?.antiCheatingEnabled || isSuspended) return;

    const reportViolation = async (type: string, description: string) => {
      const now = Date.now();
      if (now - lastViolationTsRef.current < 3000) return; // client-side dedupe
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
      } catch {
        // Never treat network errors as cheating
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        reportViolation("TAB_SWITCH", "Switched browser tab during restricted assessment");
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

  // Code autosave in localStorage
  const storageKey = `cynex-code-${problemId || "sandbox"}-${language}`;
  useEffect(() => {
    const saved = localStorage.getItem(storageKey);
    if (saved !== null) {
      setCode(saved);
    } else {
      setCode(STARTER_CODE[language] || "");
    }
  }, [storageKey, language]);

  function handleCodeChange(val: string | undefined) {
    const next = val ?? "";
    setCode(next);
    localStorage.setItem(storageKey, next);
  }

  function handleReset() {
    const starter = STARTER_CODE[language] || "";
    setCode(starter);
    localStorage.setItem(storageKey, starter);
    setExecResult(null);
    setExecError(null);
    setExecState(null);
  }

  async function handleRun() {
    if (isSuspended) return;
    setRunning(true);
    setExecState("Running");
    setExecError(null);
    setExecResult(null);
    try {
      const res = await api.post("/compiler/run", {
        ...(problemId ? { problemId } : {}),
        language,
        code,
        stdin,
      });
      const out = res.data?.data || res.data;
      setExecResult(out);
      setExecState(formatStatusLabel(out?.status));
    } catch (err: any) {
      setExecState("Execution Failed");
      setExecError(
        err?.response?.data?.error ||
          "Compiler execution is temporarily unavailable. Please try again later."
      );
    } finally {
      setRunning(false);
    }
  }

  async function handleSubmit() {
    if (!problemId || isSuspended) {
      await handleRun();
      return;
    }
    setSubmitting(true);
    setExecState("Queued");
    setExecError(null);
    setExecResult(null);
    try {
      const res = await api.post("/compiler/submit", {
        problemId,
        language,
        code,
      });
      const out = res.data?.data || res.data;
      setExecResult(out);
      setExecState(formatStatusLabel(out?.status || "QUEUED"));
      toast.success("Submission queued for evaluation");
    } catch (err: any) {
      setExecState("Submission Failed");
      setExecError(err?.response?.data?.error || "Submission failed.");
    } finally {
      setSubmitting(false);
    }
  }

  async function sendAiPrompt(promptText: string) {
    if (!allowAi || !promptText.trim() || aiLoading) return;
    const userMsg: AiMessage = { role: "user", text: promptText.trim() };
    setAiMessages((prev) => [...prev.slice(-6), userMsg]);
    setAiInput("");
    setAiLoading(true);
    try {
      const errContext = execError || execResult?.stderr || execResult?.compileOutput || "";
      const fullQuestion = errContext
        ? `${promptText.trim()}\n\nExecution error:\n${String(errContext).slice(0, 600)}`
        : promptText.trim();
      const res = await api.post("/ai/explain", {
        question: fullQuestion,
        code,
        language,
      });
      const reply =
        res.data?.data?.explanation ||
        res.data?.data?.review ||
        "No explanation returned.";
      setAiMessages((prev) => [...prev, { role: "assistant", text: String(reply) }]);
    } catch (err: any) {
      const msg = err?.response?.data?.error || "AI assistant is temporarily unavailable.";
      setAiMessages((prev) => [...prev, { role: "assistant", text: `Error: ${msg}` }]);
    } finally {
      setAiLoading(false);
    }
  }

  if (problemId && problemLoading) {
    return <CompilerSkeleton />;
  }

  const statusLabel: string =
    healthData?.statusLabel ||
    (!healthData?.healthy
      ? "Compiler Offline"
      : healthData?.paused
      ? "Compiler Paused"
      : !healthData?.executionEnabled
      ? "Compiler Disabled"
      : "Docker Compiler Online");
  const canExecute = statusLabel === "Docker Compiler Online" || statusLabel === "Compiler Busy";
  const statusVariant =
    statusLabel === "Docker Compiler Online"
      ? "success"
      : statusLabel === "Compiler Offline"
      ? "danger"
      : "warning";
  const regNo = student?.registrationNumber || user?.registrationNumber || "";

  return (
    <div className="space-y-3 relative">
      {/* Registration Number Watermark ONLY in restricted LAB / CONTEST mode */}
      {isRestricted && policy?.showWatermark && regNo && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 overflow-hidden select-none opacity-[0.06] flex flex-wrap items-center justify-around gap-24"
        >
          {Array.from({ length: 12 }).map((_, i) => (
            <span key={i} className="text-2xl font-bold -rotate-45 tracking-widest">
              {regNo}
            </span>
          ))}
        </div>
      )}

      {/* Restricted Assessment Header */}
      {isRestricted && (
        <div className="rounded-2xl border border-accent/50 bg-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <StatusBadge label={`${mode} ASSESSMENT`} variant="accent" dot />
            <span className="font-semibold">{policy?.title || "Active Assessment"}</span>
            {regNo && <span className="font-mono text-muted-foreground">{regNo}</span>}
          </div>
          <div className="flex items-center gap-4">
            {typeof policy?.remainingSeconds === "number" && (
              <span className="flex items-center gap-1 font-mono font-semibold">
                <Clock className="h-3.5 w-3.5 text-accent" />
                {Math.floor(policy.remainingSeconds / 60)}m {policy.remainingSeconds % 60}s
              </span>
            )}
            <StatusBadge
              label={`Violations: ${violationCount} / ${policy?.maxViolations || 3}`}
              variant={violationCount >= 2 ? "danger" : violationCount === 1 ? "warning" : "neutral"}
            />
          </div>
        </div>
      )}

      {violationBanner && (
        <Alert variant={isSuspended ? "destructive" : "warning"} title="Assessment Integrity Notice">
          {violationBanner}
        </Alert>
      )}

      {!canExecute && (
        <Alert variant="warning" title={statusLabel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {healthData?.message ||
                "Compiler execution is temporarily unavailable. You can still write, edit, and autosave code."}
            </span>
            <Button type="button" size="sm" variant="outline" onClick={() => refetchHealth()}>
              Retry Check
            </Button>
          </div>
        </Alert>
      )}

      {/* Main Workspace */}
      <div
        className={
          fullscreen
            ? "fixed inset-0 z-50 bg-background p-4 flex flex-col gap-3"
            : "flex flex-col lg:flex-row gap-4 min-h-[calc(100vh-11rem)]"
        }
      >
        {/* Left Problem Panel (ONLY when problemId is present; removed in standalone compiler!) */}
        {!fullscreen && problemId && problem && (
          <div className="lg:w-[38%] shrink-0 rounded-2xl border border-border bg-card p-5 overflow-y-auto space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-base font-bold">{problem.title}</h1>
              <StatusBadge label={problem.difficulty || "MEDIUM"} variant="accent" />
            </div>
            <div className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">
              {problem.description}
            </div>
            {problem.constraints && (
              <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs">
                <p className="font-semibold mb-1">Constraints</p>
                <pre className="whitespace-pre-wrap font-mono">{problem.constraints}</pre>
              </div>
            )}
            {!isRestricted && (
              <div className="pt-2 border-t border-border">
                <Button asChild variant="outline" size="sm">
                  <Link to="/discussions">
                    <MessageSquare className="h-3.5 w-3.5 mr-1.5" />
                    Open Discussions
                  </Link>
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Center / Full-Width Editor + Input/Output */}
        <div className="flex-1 min-w-0 flex flex-col gap-3">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                aria-label="Programming language"
                className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-medium"
              >
                <option value="PYTHON">Python 3 (ML Ready)</option>
                <option value="CPP">C++17 (GCC)</option>
                <option value="C">C (GCC)</option>
                <option value="JAVA">Java (JDK)</option>
                <option value="JAVASCRIPT">JavaScript (Node.js)</option>
              </select>

              <select
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                aria-label="Editor font size"
                className="h-9 rounded-xl border border-input bg-background px-2.5 text-xs"
              >
                <option value={12}>12px</option>
                <option value={14}>14px</option>
                <option value={16}>16px</option>
              </select>

              <StatusBadge
                label={statusLabel}
                variant={statusVariant}
                dot
              />

              {mode === "PRACTICE" && (
                <StatusBadge label="Practice Mode" variant="info" />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleReset}>
                <RotateCcw className="h-3.5 w-3.5 mr-1" />
                Reset
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleRun}
                disabled={running || submitting || isSuspended || !canExecute}
              >
                <Play className="h-3.5 w-3.5 mr-1" />
                {running ? "Running..." : "Run Code"}
              </Button>
              {problemId && (
                <Button
                  type="button"
                  variant="orange"
                  size="sm"
                  onClick={handleSubmit}
                  disabled={running || submitting || isSuspended || !canExecute}
                >
                  <Send className="h-3.5 w-3.5 mr-1" />
                  {submitting ? "Submitting..." : "Submit"}
                </Button>
              )}
              {allowAi && (
                <Button
                  type="button"
                  variant={aiOpen ? "orange" : "outline"}
                  size="sm"
                  onClick={() => setAiOpen((v) => !v)}
                >
                  <Sparkles className="h-3.5 w-3.5 mr-1" />
                  AI Assistant
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                onClick={() => setFullscreen((f) => !f)}
                aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen editor"}
              >
                {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          {/* Monaco Editor */}
          <div className="flex-1 min-h-[360px] rounded-2xl border border-border overflow-hidden bg-card">
            <Editor
              height="100%"
              language={MONACO_LANG_MAP[language] || "python"}
              value={code}
              onChange={handleCodeChange}
              theme={theme === "dark" ? "vs-dark" : "light"}
              options={{
                minimap: { enabled: false },
                fontSize,
                scrollBeyondLastLine: false,
                automaticLayout: true,
                tabSize: 4,
                readOnly: isSuspended,
              }}
            />
          </div>

          {/* Stdin & Execution Output */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-2xl border border-border bg-card p-3.5 space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground">Custom Input (stdin)</p>
              <Textarea
                value={stdin}
                onChange={(e) => setStdin(e.target.value)}
                placeholder="Enter standard input..."
                rows={4}
                className="font-mono text-xs rounded-xl"
              />
            </div>

            <div className="rounded-2xl border border-border bg-card p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-muted-foreground">Execution Output</p>
                <div className="flex items-center gap-2">
                  {typeof execResult?.executionTime === "number" && (
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {execResult.executionTime} ms
                    </span>
                  )}
                  {execState && (
                    <StatusBadge
                      label={execState}
                      variant={
                        execState === "Execution Successful" || execState === "Accepted"
                          ? "success"
                          : execState.includes("Error") || execState.includes("Failed")
                          ? "danger"
                          : "info"
                      }
                    />
                  )}
                </div>
              </div>
              {execError ? (
                <div className="flex items-start gap-2 text-xs text-destructive bg-destructive/10 p-3 rounded-xl">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{execError}</span>
                </div>
              ) : execResult ? (
                <div className="space-y-2">
                  <pre className="text-xs font-mono whitespace-pre-wrap bg-muted/30 p-3 rounded-xl max-h-36 overflow-y-auto">
                    {execResult.compileOutput ||
                      execResult.stderr ||
                      execResult.stdout ||
                      "Program exited with no output."}
                  </pre>
                  {Array.isArray(execResult.artifacts) && execResult.artifacts.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {execResult.artifacts.map((art: any, i: number) => (
                        <img
                          key={i}
                          src={`data:${art.mimeType || "image/png"};base64,${art.base64}`}
                          alt={art.filename || `Graph ${i + 1}`}
                          className="max-h-48 rounded-xl border border-border bg-white p-1"
                        />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground py-4">
                  Click Run Code to execute in an isolated sandbox.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Collapsible AI Assistant Drawer (ONLY in authorized PRACTICE mode, 0px when closed) */}
        {allowAi && aiOpen && !fullscreen && (
          <aside className="lg:w-[340px] shrink-0 rounded-2xl border border-border bg-card flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Bot className="h-4 w-4 text-accent" />
                Practice AI Assistant
              </div>
              <div className="flex items-center gap-1">
                {aiMessages.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => setAiMessages([])}
                    title="Clear conversation"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() => setAiOpen(false)}
                  aria-label="Close AI Assistant"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="p-3 border-b border-border flex flex-wrap gap-1.5">
              {AI_QUICK_ACTIONS.map((qa) => (
                <button
                  key={qa.label}
                  type="button"
                  disabled={aiLoading}
                  onClick={() => sendAiPrompt(qa.prompt)}
                  className="rounded-xl border border-border bg-background px-2.5 py-1 text-[11px] font-medium hover:bg-secondary/70 transition-colors"
                >
                  {qa.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-[200px] max-h-[420px]">
              {aiMessages.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-8">
                  Use a quick action above or ask a programming question below.
                </p>
              ) : (
                aiMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xl p-3 text-xs whitespace-pre-wrap ${
                      m.role === "user"
                        ? "bg-accent/15 text-foreground ml-6"
                        : "bg-muted/40 border border-border mr-2"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-[10px] uppercase tracking-wider text-muted-foreground">
                        {m.role === "user" ? "You" : "AI Tutor"}
                      </span>
                      {m.role === "assistant" && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(m.text);
                            setCopiedIdx(idx);
                            setTimeout(() => setCopiedIdx(null), 1500);
                          }}
                          className="text-muted-foreground hover:text-foreground"
                          title="Copy response"
                        >
                          {copiedIdx === idx ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    </div>
                    {m.text}
                  </div>
                ))
              )}
              {aiLoading && (
                <p className="text-xs text-muted-foreground animate-pulse">Generating response...</p>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendAiPrompt(aiInput);
              }}
              className="border-t border-border p-3 flex gap-2"
            >
              <Textarea
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                placeholder="Ask about your code or error..."
                rows={2}
                className="text-xs rounded-xl resize-none"
              />
              <Button type="submit" variant="orange" size="sm" disabled={aiLoading || !aiInput.trim()}>
                Ask
              </Button>
            </form>
          </aside>
        )}
      </div>

      {isSuspended && (
        <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-4 flex items-center gap-3 text-xs text-destructive">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <span>
            This assessment session is suspended due to repeated integrity violations. Only authorized Faculty or HOD can reactivate your session.
          </span>
        </div>
      )}
    </div>
  );
}
