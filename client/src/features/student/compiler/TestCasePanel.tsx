import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Clock, Loader2, Play, Plus, Terminal, Trash2, XCircle, AlertTriangle } from "lucide-react";
import { api } from "@/services/api";
import { toBackendLanguage } from "@/lib/compilerLanguages";
import { toast } from "sonner";

export interface PublicTestCase {
  id?: string;
  input?: string | null;
  expectedOutput?: string | null;
  explanation?: string | null;
  marks?: number | null;
}

interface CustomTestCase {
  id: string;
  name: string;
  input: string;
  expectedOutput: string;
  isCustom: true;
}

interface CaseExecutionResult {
  status: "IDLE" | "RUNNING" | "PASSED" | "FAILED" | "ERROR" | "COMPLETED";
  actualOutput: string;
  stderr: string;
  compileOutput: string;
  executionTimeMs: number | null;
  execStatus: string;
  ranWithCode: string;
  ranWithLanguage: string;
}

interface TestCasePanelProps {
  storageScope: string;
  publicCases: PublicTestCase[];
  code: string;
  language: string;
  disabled?: boolean;
  onRunInteractive?: () => void;
  palette?: {
    surface: string;
    editorBg: string;
    border: string;
    text: string;
    muted: string;
    accent: string;
    success: string;
    error: string;
  };
  onCaseRunComplete?: (payload: { label: string; status: string; passed: boolean | null }) => void;
}

const DEFAULT_PALETTE = {
  surface: "hsl(var(--card))",
  editorBg: "hsl(var(--background))",
  border: "hsl(var(--border))",
  text: "hsl(var(--foreground))",
  muted: "hsl(var(--muted-foreground))",
  accent: "#FF7F50",
  success: "#16A34A",
  error: "#DC2626",
};

function normalizeOut(s: string | null | undefined): string {
  return String(s ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

export function TestCasePanel({
  storageScope,
  publicCases,
  code,
  language,
  disabled = false,
  onRunInteractive,
  palette = DEFAULT_PALETTE,
  onCaseRunComplete,
}: TestCasePanelProps) {
  const customStorageKey = `rgmcse_custom_cases:${storageScope}`;

  const [customCases, setCustomCases] = useState<CustomTestCase[]>(() => {
    try {
      const raw = localStorage.getItem(customStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(customStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setCustomCases(Array.isArray(parsed) ? parsed : []);
    } catch {
      setCustomCases([]);
    }
  }, [customStorageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(customStorageKey, JSON.stringify(customCases));
    } catch {}
  }, [customStorageKey, customCases]);

  const allCases = useMemo(() => {
    const pub = (publicCases || []).map((tc, idx) => ({
      id: String(tc.id || `pub-${idx}`),
      name: `Case ${idx + 1}`,
      input: String(tc.input ?? ""),
      expectedOutput: tc.expectedOutput !== undefined && tc.expectedOutput !== null ? String(tc.expectedOutput) : null,
      explanation: tc.explanation || null,
      isCustom: false as const,
    }));
    const cust = customCases.map((c) => ({
      ...c,
      expectedOutput: c.expectedOutput.length > 0 ? c.expectedOutput : null,
      explanation: null as string | null,
      isCustom: true as const,
    }));
    return [...pub, ...cust];
  }, [publicCases, customCases]);

  const [selectedId, setSelectedId] = useState<string>("");
  const [results, setResults] = useState<Record<string, CaseExecutionResult>>({});
  const [runningAll, setRunningAll] = useState(false);
  const runningCaseRef = useRef<boolean>(false);

  // Reset selected case & results cleanly when switching problem/storageScope
  useEffect(() => {
    setResults({});
  }, [storageScope]);

  useEffect(() => {
    if (allCases.length === 0) {
      setSelectedId("");
      return;
    }
    if (!allCases.some((c) => c.id === selectedId)) {
      setSelectedId(allCases[0].id);
    }
  }, [allCases, selectedId]);

  const activeCase = useMemo(
    () => allCases.find((c) => c.id === selectedId) || allCases[0] || null,
    [allCases, selectedId]
  );

  const activeResult = activeCase ? results[activeCase.id] : undefined;
  const isStale = Boolean(
    activeResult &&
      activeResult.status !== "RUNNING" &&
      activeResult.status !== "IDLE" &&
      (activeResult.ranWithCode !== code || activeResult.ranWithLanguage !== language)
  );

  const handleAddCustom = useCallback(() => {
    const nextIdx = customCases.length + 1;
    const created: CustomTestCase = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Custom ${nextIdx}`,
      input: "",
      expectedOutput: "",
      isCustom: true,
    };
    setCustomCases((prev) => [...prev, created]);
    setSelectedId(created.id);
  }, [customCases.length]);

  const handleUpdateCustom = useCallback(
    (id: string, patch: Partial<Pick<CustomTestCase, "name" | "input" | "expectedOutput">>) => {
      setCustomCases((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      setResults((prev) => {
        if (!prev[id]) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    },
    []
  );

  const handleDeleteCustom = useCallback(
    (id: string) => {
      setCustomCases((prev) => prev.filter((c) => c.id !== id));
      setResults((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
    },
    []
  );

  const executeSingleCase = useCallback(
    async (target: (typeof allCases)[number]) => {
      if (!code.trim()) {
        toast.error("Write your code before running test cases.");
        return;
      }
      if (target.isCustom === false && !target) return;

      setResults((prev) => ({
        ...prev,
        [target.id]: {
          status: "RUNNING",
          actualOutput: "",
          stderr: "",
          compileOutput: "",
          executionTimeMs: null,
          execStatus: "RUNNING",
          ranWithCode: code,
          ranWithLanguage: language,
        },
      }));

      try {
        const res = await api.post("/compiler/run", {
          language: toBackendLanguage(language),
          code,
          stdin: target.input,
        });
        const d = res.data?.data || {};
        const execStatus = String(d.status || "COMPLETED");
        const stdout = String(d.stdout ?? "");
        const stderr = String(d.stderr ?? "");
        const compileOutput = String(d.compileOutput ?? "");
        const execTime = typeof d.executionTime === "number" ? d.executionTime : null;

        let caseStatus: CaseExecutionResult["status"] = "COMPLETED";
        let passed: boolean | null = null;

        if (execStatus === "COMPILATION_ERROR" || execStatus === "RUNTIME_ERROR" || execStatus === "TIME_LIMIT_EXCEEDED" || execStatus === "SYSTEM_ERROR") {
          caseStatus = "ERROR";
          passed = false;
        } else if (target.expectedOutput !== null) {
          passed = normalizeOut(stdout) === normalizeOut(target.expectedOutput);
          caseStatus = passed ? "PASSED" : "FAILED";
        } else {
          caseStatus = "COMPLETED";
          passed = null;
        }

        setResults((prev) => ({
          ...prev,
          [target.id]: {
            status: caseStatus,
            actualOutput: stdout,
            stderr,
            compileOutput,
            executionTimeMs: execTime,
            execStatus,
            ranWithCode: code,
            ranWithLanguage: language,
          },
        }));
        onCaseRunComplete?.({ label: target.name, status: execStatus, passed });
      } catch (err: any) {
        const msg = err?.response?.data?.error || err?.message || "Execution failed";
        setResults((prev) => ({
          ...prev,
          [target.id]: {
            status: "ERROR",
            actualOutput: "",
            stderr: msg,
            compileOutput: "",
            executionTimeMs: null,
            execStatus: "INFRASTRUCTURE_ERROR",
            ranWithCode: code,
            ranWithLanguage: language,
          },
        }));
        toast.error(msg);
      }
    },
    [code, language, onCaseRunComplete]
  );

  const handleRunSelected = useCallback(async () => {
    if (!activeCase || disabled || runningCaseRef.current || runningAll) return;
    runningCaseRef.current = true;
    try {
      await executeSingleCase(activeCase);
    } finally {
      runningCaseRef.current = false;
    }
  }, [activeCase, disabled, runningAll, executeSingleCase]);

  const handleRunAllSamples = useCallback(async () => {
    const samples = allCases.filter((c) => !c.isCustom);
    if (samples.length === 0 || disabled || runningCaseRef.current || runningAll) return;
    setRunningAll(true);
    runningCaseRef.current = true;
    try {
      for (const s of samples) {
        setSelectedId(s.id);
        await executeSingleCase(s);
      }
    } finally {
      runningCaseRef.current = false;
      setRunningAll(false);
    }
  }, [allCases, disabled, runningAll, executeSingleCase]);

  const statusBadge = (status?: CaseExecutionResult["status"], stale?: boolean) => {
    if (!status || status === "IDLE") {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium bg-zinc-500/15 text-zinc-500 dark:text-zinc-400">
          Not Executed
        </span>
      );
    }
    if (status === "RUNNING") {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <Loader2 className="h-3 w-3 animate-spin" /> Running
        </span>
      );
    }
    if (stale) {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-3 w-3" /> Outdated (code changed)
        </span>
      );
    }
    if (status === "PASSED") {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3 w-3" /> Passed
        </span>
      );
    }
    if (status === "FAILED") {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold bg-red-500/15 text-red-700 dark:text-red-400">
          <XCircle className="h-3 w-3" /> Failed
        </span>
      );
    }
    if (status === "ERROR") {
      return (
        <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold bg-red-500/15 text-red-700 dark:text-red-400">
          <XCircle className="h-3 w-3" /> Error
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="h-3 w-3" /> Executed
      </span>
    );
  };

  const dotColor = (id: string) => {
    const r = results[id];
    if (!r || r.status === "IDLE") return "bg-zinc-400/60";
    if (r.status === "RUNNING") return "bg-amber-500 animate-pulse";
    if (r.status === "PASSED" || r.status === "COMPLETED") return "bg-emerald-500";
    return "bg-red-500";
  };

  const pubCount = allCases.filter((c) => !c.isCustom).length;

  return (
    <div className="space-y-2.5 text-xs">
      {/* Top Bar: Selectable Case Tabs + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {allCases.map((tc) => {
            const selected = tc.id === activeCase?.id;
            return (
              <button
                key={tc.id}
                type="button"
                onClick={() => setSelectedId(tc.id)}
                className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors"
                style={{
                  borderColor: selected ? palette.accent : palette.border,
                  backgroundColor: selected ? "rgba(255, 127, 80, 0.14)" : palette.surface,
                  color: palette.text,
                }}
              >
                <span className={`h-2 w-2 rounded-full ${dotColor(tc.id)}`} />
                <span>{tc.name}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={handleAddCustom}
            className="inline-flex items-center gap-1 rounded-md border border-dashed px-2 py-1 text-[11px] font-medium hover:border-[#FF7F50] hover:text-[#FF7F50] transition-colors"
            style={{ borderColor: palette.border, color: palette.muted }}
            title="Add a custom test case (does not affect marks)"
          >
            <Plus className="h-3 w-3" /> Custom
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeCase && (
            <button
              type="button"
              disabled={disabled || runningAll || activeResult?.status === "RUNNING" || !code.trim()}
              onClick={() => void handleRunSelected()}
              className="inline-flex items-center gap-1 rounded-md bg-[#FF7F50] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-45"
            >
              {activeResult?.status === "RUNNING" ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Play className="h-3 w-3" />
              )}
              Run Case
            </button>
          )}
          {pubCount > 1 && (
            <button
              type="button"
              disabled={disabled || runningAll || !code.trim()}
              onClick={() => void handleRunAllSamples()}
              className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold hover:border-[#2D493B] disabled:opacity-45"
              style={{ borderColor: palette.border, backgroundColor: palette.surface, color: palette.text }}
            >
              {runningAll ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
              Run All Samples
            </button>
          )}
          {onRunInteractive && (
            <button
              type="button"
              disabled={disabled || runningAll || !code.trim()}
              onClick={onRunInteractive}
              className="inline-flex items-center gap-1 rounded-md bg-[#2D493B] px-2.5 py-1 text-[11px] font-semibold text-[#F3EADB] hover:opacity-90 disabled:opacity-45"
              title="Run interactively with live stdin prompts in Console"
            >
              <Terminal className="h-3 w-3" />
              Run Interactive
            </button>
          )}
        </div>
      </div>

      {/* Selected Case Content */}
      {!activeCase ? (
        <div
          className="rounded-md border p-3 text-[11px]"
          style={{ borderColor: palette.border, backgroundColor: palette.surface, color: palette.muted }}
        >
          No public sample test cases configured. Click <strong>+ Custom</strong> to test your code with custom input, or{" "}
          <strong>Run Interactive</strong> for live console prompts.
        </div>
      ) : (
        <div
          className="rounded-md border p-3 space-y-2.5"
          style={{ borderColor: palette.border, backgroundColor: palette.surface }}
        >
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {activeCase.isCustom ? (
                <input
                  value={activeCase.name}
                  onChange={(e) => handleUpdateCustom(activeCase.id, { name: e.target.value })}
                  className="rounded border bg-transparent px-1.5 py-0.5 text-[11px] font-semibold outline-none focus:border-[#FF7F50] w-32"
                  style={{ borderColor: palette.border, color: palette.text }}
                  aria-label="Custom test case name"
                />
              ) : (
                <span className="text-[11px] font-semibold" style={{ color: palette.text }}>
                  {activeCase.name} (Read-only Sample)
                </span>
              )}
              {statusBadge(activeResult?.status, isStale)}
              {activeResult?.executionTimeMs !== null && activeResult?.executionTimeMs !== undefined && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px]" style={{ color: palette.muted }}>
                  <Clock className="h-3 w-3" /> {activeResult.executionTimeMs} ms
                </span>
              )}
            </div>

            {activeCase.isCustom && (
              <button
                type="button"
                onClick={() => handleDeleteCustom(activeCase.id)}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] text-red-600 hover:bg-red-500/10"
                title="Delete custom test case"
              >
                <Trash2 className="h-3 w-3" /> Delete
              </button>
            )}
          </div>

          {/* Input / Expected / Actual Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider mb-1" style={{ color: palette.muted }}>
                Input (stdin)
              </div>
              {activeCase.isCustom ? (
                <textarea
                  value={activeCase.input}
                  onChange={(e) => handleUpdateCustom(activeCase.id, { input: e.target.value })}
                  rows={3}
                  placeholder="Enter single-line or multiline input (leave empty if none)..."
                  className="w-full rounded border px-2 py-1.5 font-mono text-[11px] outline-none focus:border-[#FF7F50]"
                  style={{ borderColor: palette.border, backgroundColor: palette.editorBg, color: palette.text }}
                />
              ) : (
                <pre
                  className="whitespace-pre-wrap break-words rounded border px-2 py-1.5 font-mono text-[11px] min-h-[42px]"
                  style={{ borderColor: palette.border, backgroundColor: palette.editorBg, color: palette.text }}
                >
                  {activeCase.input.length > 0 ? activeCase.input : "(empty stdin)"}
                </pre>
              )}
            </div>

            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider mb-1" style={{ color: palette.muted }}>
                {activeCase.isCustom ? "Expected Output (Optional · Student-defined)" : "Expected Output"}
              </div>
              {activeCase.isCustom ? (
                <textarea
                  value={customCases.find((c) => c.id === activeCase.id)?.expectedOutput ?? ""}
                  onChange={(e) => handleUpdateCustom(activeCase.id, { expectedOutput: e.target.value })}
                  rows={3}
                  placeholder="Optional: supply expected output to compare..."
                  className="w-full rounded border px-2 py-1.5 font-mono text-[11px] outline-none focus:border-[#FF7F50]"
                  style={{ borderColor: palette.border, backgroundColor: palette.editorBg, color: palette.text }}
                />
              ) : (
                <pre
                  className="whitespace-pre-wrap break-words rounded border px-2 py-1.5 font-mono text-[11px] min-h-[42px]"
                  style={{ borderColor: palette.border, backgroundColor: palette.editorBg, color: palette.text }}
                >
                  {activeCase.expectedOutput ?? "(not provided)"}
                </pre>
              )}
            </div>
          </div>

          {/* Your Output */}
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider mb-1" style={{ color: palette.muted }}>
              Your Output
            </div>
            <pre
              className="whitespace-pre-wrap break-words rounded border px-2 py-1.5 font-mono text-[11px] min-h-[40px]"
              style={{
                borderColor:
                  activeResult?.status === "PASSED"
                    ? palette.success
                    : activeResult?.status === "FAILED" || activeResult?.status === "ERROR"
                    ? palette.error
                    : palette.border,
                backgroundColor: palette.editorBg,
                color: !activeResult || activeResult.status === "IDLE" ? palette.muted : palette.text,
              }}
            >
              {!activeResult || activeResult.status === "IDLE"
                ? "Not Executed"
                : activeResult.status === "RUNNING"
                ? "Executing on E2B..."
                : activeResult.compileOutput
                ? activeResult.compileOutput
                : activeResult.actualOutput || (activeResult.stderr ? "" : "(no stdout)")}
            </pre>
          </div>

          {/* Stderr / Error details when present */}
          {activeResult?.stderr && (
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider mb-1 text-red-600 dark:text-red-400">
                Error Details ({activeResult.execStatus})
              </div>
              <pre
                className="whitespace-pre-wrap break-words rounded border border-red-500/40 bg-red-500/5 px-2 py-1.5 font-mono text-[11px] text-red-700 dark:text-red-300"
              >
                {activeResult.stderr}
              </pre>
            </div>
          )}

          {activeCase.explanation && (
            <div className="text-[11px]" style={{ color: palette.muted }}>
              <span className="font-semibold">Explanation:</span> {activeCase.explanation}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
