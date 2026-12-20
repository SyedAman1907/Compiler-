"use client";

import {
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
} from "react";
import { useParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/services/api";
import { compilerApi, type CompilerSubmission } from "@/services/compiler.api";
import { useAuthStore } from "@/stores/authStore";
import { useThemeStore } from "@/stores/themeStore";
import { toast } from "@/components/ui/sonner";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Loader2,
  Play,
  Terminal,
  X,
  Maximize,
  Minimize,
  RotateCw,
  Save,
  Clock,
  CheckCircle2,
  AlertCircle,
  Info,
  StopCircle,
  RefreshCw,
  Eye,
  EyeOff,
} from "lucide-react";
import { cn } from "@/lib/utils";

const STARTER_CODE: Record<string, string> = {
  C: `#include <stdio.h>\nint main() {\n    // Write your code here\n    return 0;\n}`,
  CPP: `#include <iostream>\nusing namespace std;\nint main() {\n    // Write your code here\n    return 0;\n}`,
  JAVA: `import java.util.*;\npublic class Main {\n    public static void main(String[] args) {\n        // Write your code here\n    }\n}`,
  PYTHON: `# Write your code here\ndef solve():\n    pass\n\nif __name__ == "__main__":\n    solve()`,
  JAVASCRIPT: `// Write your code here\nfunction solve() {\n    // your code\n}\n\nsolve();`,
  TYPESCRIPT: `// Write your code here\nfunction solve(): void {\n    // your code\n}\n\nsolve();`,
  GO: `package main\nimport "fmt"\nfunc main() {\n    fmt.Println("Hello, RGMCSE!")\n}`,
  RUST: `fn main() {\n    println!("Hello, RGMCSE!");\n}`,
  CSHARP: `using System;\npublic class Program {\n    public static void Main() {\n        Console.WriteLine("Hello, RGMCSE!");\n    }\n}`,
  SQL: `SELECT * FROM table_name;\n-- Write your SQL query here`,
};

const LANGUAGE_LABELS: Record<string, string> = {
  C: "C",
  CPP: "C++",
  JAVA: "Java",
  PYTHON: "Python",
  JAVASCRIPT: "JavaScript",
  TYPESCRIPT: "TypeScript",
  GO: "Go",
  RUST: "Rust",
  CSHARP: "C#",
  SQL: "SQL",
};

const MONACO_LANGUAGE_MAP: Record<string, string> = {
  C: "c",
  CPP: "cpp",
  JAVA: "java",
  PYTHON: "python",
  JAVASCRIPT: "javascript",
  TYPESCRIPT: "typescript",
  GO: "go",
  RUST: "rust",
  CSHARP: "csharp",
  SQL: "sql",
};

type CompilerLanguage =
  | "C"
  | "CPP"
  | "JAVA"
  | "PYTHON"
  | "JAVASCRIPT"
  | "TYPESCRIPT"
  | "GO"
  | "RUST"
  | "CSHARP"
  | "SQL";

type ExecutionStatus = "idle" | "queued" | "compiling" | "running" | "completed" | "error";

interface TestCaseResultUI {
  name: string;
  passed: boolean;
  status: string;
  executionTime: number;
  memoryUsed: number | null;
  output: string | null;
  error: string | null;
  expectedOutput: string | null;
  actualOutput: string | null;
}

export function OnlineCompiler() {
  const { problemId } = useParams();
  const { user } = useAuthStore();
  const { theme } = useThemeStore();
  const queryClient = useQueryClient();

  const editorRef = useRef<any>(null);
  const [monaco, setMonaco] = useState<any>(null);
  const [editor, setEditor] = useState<any>(null);

  const [language, setLanguage] = useState<CompilerLanguage>("PYTHON");
  const [code, setCode] = useState(STARTER_CODE.PYTHON);
  const [stdin, setStdin] = useState("");
  const [availableLanguages, setAvailableLanguages] = useState<CompilerLanguage[]>([
    "C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT",
  ]);

  // Execution state
  const [status, setStatus] = useState<ExecutionStatus>("idle");
  const [output, setOutput] = useState("");
  const [stderr, setStderr] = useState("");
  const [compileOutput, setCompileOutput] = useState("");
  const [executionTime, setExecutionTime] = useState<string>("");
  const [memoryUsed, setMemoryUsed] = useState<string>("");
  const [exitCode, setExitCode] = useState<number | null>(null);
  const [signal, setSignal] = useState<string | null>(null);

  // Test results
  const [testResults, setTestResults] = useState<TestCaseResultUI[]>([]);
  const [passedCount, setPassedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [score, setScore] = useState(0);
  const [maxScore, setMaxScore] = useState(0);

  // Timers
  const [sessionStartTime, setSessionStartTime] = useState<Date | null>(null);
  const [sessionElapsed, setSessionElapsed] = useState(0);

  // UI state
  const [fullscreen, setFullscreen] = useState(false);
  const [showHiddenResults, setShowHiddenResults] = useState(false);
  const [violationWarnings, setViolationWarnings] = useState<string[]>([]);

  // Submissions
  const [currentSubmissionId, setCurrentSubmissionId] = useState<string | null>(null);

  // Load problem and languages
  const { data: problem, isLoading: problemLoading } = useQuery({
    queryKey: ["problem", problemId],
    queryFn: async () => {
      const res = await api.get(`/problems/${problemId}`);
      return res.data.data;
    },
    enabled: !!problemId,
  });

  const { data: languagesData, refetch: refetchLanguages } = useQuery({
    queryKey: ["compiler-languages"],
    queryFn: async () => {
      const data = await compilerApi.languages();
      const codes = data.map((l) => l.code as CompilerLanguage);
      setAvailableLanguages(codes);
      return data;
    },
    refetchInterval: 60000,
  });

  // Session timer
  useEffect(() => {
    if (!sessionStartTime) {
      setSessionStartTime(new Date());
    }
    const interval = setInterval(() => {
      if (sessionStartTime) {
        setSessionElapsed(Date.now() - sessionStartTime.getTime());
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [sessionStartTime]);

  // Format session time
  const sessionTimeDisplay = useMemo(() => {
    const totalSeconds = Math.floor(sessionElapsed / 1000);
    const m = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
    const s = (totalSeconds % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  }, [sessionElapsed]);

  // Load starter code / draft on language change or mount
  useEffect(() => {
    const draftKey = `draft_${problemId || "practice"}_${language}`;
    const saved = localStorage.getItem(draftKey);
    if (saved) {
      setCode(saved);
    } else if (problem?.starterCode) {
      const sc = (problem.starterCode as any[]).find(
        (s: any) => s.language === language
      );
      setCode(sc?.code || STARTER_CODE[language] || "");
    } else {
      setCode(STARTER_CODE[language] || "");
    }
  }, [language, problemId, problem]);

  // Auto-save draft to localStorage
  useEffect(() => {
    if (!problemId) return;
    const draftKey = `draft_${problemId}_${language}`;
    localStorage.setItem(draftKey, code);
  }, [code, language, problemId]);

  // Initialize Monaco
  useEffect(() => {
    const loadMonaco = async () => {
      const monaco = await import("monaco-editor");
      setMonaco(monaco);
    };
    loadMonaco();
  }, []);

  useEffect(() => {
    if (!monaco || !editorRef.current) return;
    if (monaco.editor.getEditors().length > 0) return;
    const monacoEditor = monaco.editor.create(editorRef.current, {
      value: code,
      language: MONACO_LANGUAGE_MAP[language] || "text",
      theme: theme === "dark" ? "vs-dark" : "light",
      automaticLayout: true,
      minimap: { enabled: true },
      fontSize: 14,
      lineNumbers: "on",
      wordWrap: "on",
      scrollBeyondLastLine: false,
    });
    setEditor(monacoEditor);

    // Sync editor value with state
    monacoEditor.onDidChangeModelContent(() => {
      const val = monacoEditor.getValue();
      setCode(val);
    });
  }, [monaco, theme, language, code]);

  // Detect tab switches / visibility changes (violation tracking)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        const warning = `Tab switched at ${new Date().toLocaleTimeString()}`;
        setViolationWarnings((prev) => [...prev, warning]);
        toast.warning("Warning: Tab switch detected during active session");
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const warning = `Window close attempted at ${new Date().toLocaleTimeString()}`;
      setViolationWarnings((prev) => [...prev, warning]);
      e.preventDefault();
      e.returnValue = "";
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, []);

  const runMutation = useMutation({
    mutationFn: async (payload: {
      problemId: string;
      language: CompilerLanguage;
      code: string;
      stdin: string;
    }) => {
      const res = await compilerApi.run(payload);
      return res;
    },
    onMutate: () => {
      setStatus("running");
      setOutput("");
      setStderr("");
      setCompileOutput("");
      setTestResults([]);
      setPassedCount(0);
      setTotalCount(0);
    },
    onSuccess: (result) => {
      setOutput(result.stdout || "");
      setStderr(result.stderr || "");
      setCompileOutput(result.compileOutput || "");
      setExecutionTime(`${result.executionTime} ms`);
      setMemoryUsed(result.memoryUsed ? `${result.memoryUsed} KB` : "");
      setExitCode(result.exitCode);
      setSignal(result.signal);
      setStatus("completed");

      if (result.accepted) {
        toast.success(`Run completed: ${result.status}`);
      } else if (result.wrongAnswer) {
        toast.error(`Run completed: ${result.status}`);
      } else if (result.internalError) {
        toast.error(`Run failed: ${result.status}`);
      } else {
        toast.info(`Run completed: ${result.status}`);
      }
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Run failed");
      setStatus("error");
    },
  });

  const submitMutation = useMutation({
    mutationFn: async (payload: {
      problemId: string;
      language: CompilerLanguage;
      code: string;
      stdin?: string;
      contestId?: string;
    }) => {
      const res = await compilerApi.submit(payload);
      return res;
    },
    onMutate: () => {
      setStatus("queued");
    },
    onSuccess: (data) => {
      setCurrentSubmissionId(data.submissionId);
      queryClient.invalidateQueries({ queryKey: ["submissions"] });
      toast.success(
        `Submitted successfully! (submission: ${data.submissionId})`
      );
      setStatus("completed");
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.error || "Submit failed");
      setStatus("error");
    },
  });

  // Poll for submission result if we have a submission ID
  const {
    data: submissionData,
    isLoading: submissionLoading,
  } = useQuery({
    queryKey: ["compiler-submission", currentSubmissionId],
    queryFn: async () => {
      if (!currentSubmissionId) return null;
      const res = await compilerApi.getSubmission(currentSubmissionId);
      return res;
    },
    enabled: !!currentSubmissionId,
    refetchInterval: (query) => {
      // If submission is still queued/processing, poll every 2 seconds
      const data = query.state.data as CompilerSubmission | undefined;
      if (data && (data.status === "QUEUED" || data.status === "PROCESSING")) {
        return 2000;
      }
      return false;
    },
  });

  useEffect(() => {
    if (submissionData && submissionData.status !== "QUEUED" && submissionData.status !== "PROCESSING") {
      const results: TestCaseResultUI[] = submissionData.testResults.map((r, i) => ({
        name: `Test Case ${i + 1}`,
        passed: r.passed,
        status: r.status,
        executionTime: r.executionTime || 0,
        memoryUsed: r.memoryUsed,
        output: r.output,
        error: r.error,
        expectedOutput: null, // Hidden from client
        actualOutput: r.output,
      }));
      setTestResults(results);
      setPassedCount(submissionData.passedTestCases);
      setTotalCount(submissionData.totalTestCases);
      setScore(submissionData.score);
      setMaxScore(submissionData.totalTestCases > 0 ? 100 : 0);
      setOutput("");
      setStderr("");
      setCompileOutput("");
      setExecutionTime(
        submissionData.executionTime ? `${submissionData.executionTime} ms` : ""
      );
      setMemoryUsed(
        submissionData.memoryUsed ? `${submissionData.memoryUsed} KB` : ""
      );

      const statusMap: Record<string, ExecutionStatus> = {
        ACCEPTED: "completed",
        WRONG_ANSWER: "completed",
        COMPILATION_ERROR: "error",
        RUNTIME_ERROR: "error",
        TIME_LIMIT_EXCEEDED: "error",
        MEMORY_LIMIT_EXCEEDED: "error",
        SYSTEM_ERROR: "error",
        QUEUED: "queued",
        PROCESSING: "running",
      };
      setStatus(statusMap[submissionData.status] || "completed");

      if (submissionData.status === "ACCEPTED") {
        toast.success(`Accepted! Score: ${submissionData.score}`);
      } else if (submissionData.status === "COMPILATION_ERROR") {
        setCompileOutput(submissionData.testResults[0]?.error || "");
        toast.error("Compilation Error");
      } else if (submissionData.status === "WRONG_ANSWER") {
        toast.error(`Wrong Answer (${passedCount}/${totalCount} passed)`);
      } else if (submissionData.status === "SYSTEM_ERROR") {
        toast.error("System Error");
      }
    }
  }, [submissionData, passedCount, totalCount]);

  const handleRun = useCallback(() => {
    if (!problemId) return;
    // Get code from Monaco editor if available
    const currentCode = editor ? editor.getValue() : code;
    setStatus("running");
    runMutation.mutate({ problemId, language, code: currentCode, stdin });
  }, [problemId, language, code, stdin, editor, runMutation]);

  const handleSubmit = useCallback(() => {
    if (!problemId) return;
    const currentCode = editor ? editor.getValue() : code;
    setStatus("queued");
    submitMutation.mutate({
      problemId,
      language,
      code: currentCode,
      stdin,
    });
  }, [problemId, language, code, stdin, editor, submitMutation]);

  const resetCode = () => {
    setCode(STARTER_CODE[language] || "");
    if (editor) {
      editor.setValue(STARTER_CODE[language] || "");
    }
    setOutput("");
    setStderr("");
    setCompileOutput("");
    setTestResults([]);
    setPassedCount(0);
    setTotalCount(0);
    setScore(0);
    setMaxScore(0);
    setStatus("idle");
    setCurrentSubmissionId(null);
  };

  const clearOutput = () => {
    setOutput("");
    setStderr("");
    setCompileOutput("");
    setTestResults([]);
    setStatus("idle");
  };

  const formatTime = (ms: number) => {
    if (ms < 1000) return `${ms} ms`;
    return `${(ms / 1000).toFixed(2)} s`;
  };

  const statusBadgeVariant = (s: ExecutionStatus) => {
    switch (s) {
      case "completed":
        return "success";
      case "running":
      case "queued":
      case "compiling":
        return "secondary";
      case "error":
        return "destructive";
      default:
        return "outline";
    }
  };

  const languageOptions = useMemo(() => {
    return availableLanguages.map((l) => ({
      value: l,
      label: LANGUAGE_LABELS[l] || l,
    }));
  }, [availableLanguages]);

  return (
    <div
      className={`h-full flex flex-col ${
        fullscreen ? "fixed inset-0 z-50 bg-background" : "p-6"
      }`}
    >
      {!fullscreen && (
        <div className="flex items-center gap-2 mb-4">
          <Button variant="outline" size="sm" onClick={() => setFullscreen(true)}>
            <Maximize className="h-4 w-4" /> Fullscreen
          </Button>
        </div>
      )}

      {/* Header: Status & Session Info */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <Badge variant={statusBadgeVariant(status)} className="px-3 py-1.5">
            <span className={`flex items-center gap-1.5`}>
              {status === "running" || status === "queued" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              {status.toUpperCase()}
            </span>
          </Badge>
          <Badge variant="outline">
            {language}
          </Badge>
          <Badge variant="outline">
            {formatSessionTime(sessionElapsed)}
          </Badge>
        </div>

        <div className="flex items-center gap-4">
          {problem && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Info className="h-4 w-4" />
              <span>{problem.title}</span>
            </div>
          )}
          <Button variant="outline" size="sm" onClick={() => void refetchLanguages()}>
            <RefreshCw className="h-4 w-4" /> Refresh Languages
          </Button>
        </div>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row gap-6 min-h-[600px]">
        {/* Left: Problem statement */}
        <div className="lg:w-2/5 flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold text-dark-espresso">
                {problem?.title || "Problem"}
              </CardTitle>
              <Badge
                variant="secondary"
              className="px-2 py-1"
              data-difficulty={problem?.difficulty}
              dangerouslySetInnerHTML={{ __html: problem?.difficulty || "Medium" }}
              />
            </CardHeader>
            <CardContent className="pt-4">
              <div className="prose prose-sm max-w-none text-muted-foreground">
                {problem?.description || "No description available."}
              </div>
              <div className="mt-4">
                <div className="flex items-center gap-2 mb-2">
                  <Terminal className="h-4 w-4" /> Examples & Constraints
                </div>
                {(problem?.problemTagRelations || []).slice(0, 3).map(
                  (t: any) => (
                    <Badge key={t.tag.id} variant="outline" size="sm">
                      {t.tag.name}
                    </Badge>
                  )
                )}
              </div>
              {problem?.constraints && (
                <div className="mt-4">
                  <div className="flex items-center gap-2 mb-2">
                    <FileTextIcon className="h-4 w-4" /> Constraints
                  </div>
                  <pre className="bg-secondary p-3 rounded text-xs overflow-x-auto">
                    {problem.constraints}
                  </pre>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Violation Warnings */}
          {violationWarnings.length > 0 && (
            <Card className="border-destructive">
              <CardHeader className="flex flex-row items-center justify-between p-2">
                <CardTitle className="text-sm font-medium text-destructive flex items-center gap-2">
                  <AlertCircle className="h-4 w-4" /> Violation Warnings
                  <Badge variant="destructive">
                    {violationWarnings.length}
                  </Badge>
                </CardTitle>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setViolationWarnings([])}
                >
                  <X className="h-4 w-4" />
                </Button>
              </CardHeader>
              <CardContent className="p-3">
                <ul className="text-xs text-destructive/80 space-y-1">
                  {violationWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right: Editor + Output */}
        <div className="flex-1 flex flex-col gap-4">
          {/* Editor Toolbar */}
          <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-secondary/50">
            <div className="flex items-center gap-2">
              <Select
                value={language}
                onValueChange={(v) => setLanguage(v as CompilerLanguage)}
              >
                <SelectTrigger className="w-40">
                  <SelectValue placeholder={LANGUAGE_LABELS[language]} />
                </SelectTrigger>
                <SelectContent>
                  {languageOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" size="sm" onClick={resetCode}>
                <RotateCw className="h-4 w-4" /> Reset
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="orange"
                size="sm"
                disabled={
                  runMutation.isPending || submitMutation.isPending
                }
                onClick={handleRun}
              >
                <Play
                  className={cn(
                    runMutation.isPending ? "animate-spin" : "",
                    "h-4 w-4 mr-2"
                  )}
                />
                Run Code
              </Button>
              <Button
                variant="orange"
                size="sm"
                disabled={
                  runMutation.isPending || submitMutation.isPending
                }
                onClick={handleSubmit}
              >
                <Terminal className="h-4 w-4 mr-2" /> Submit
              </Button>
            </div>
          </div>

          {/* Editor */}
          <div className="flex-1 relative">
            <div ref={editorRef} className="absolute inset-0" />
            <div className="absolute bottom-0 right-0 p-2 text-xs text-muted-foreground">
              Auto-save: On &nbsp;|&nbsp; Theme: {theme}
            </div>
          </div>

          {/* Output Panel */}
          <Card className="h-96 flex flex-col">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4" /> Output & Results
                </div>
                <Badge variant={statusBadgeVariant(status)}>
                  {status.toUpperCase()}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="flex-1 overflow-y-auto font-mono text-sm bg-black/40 p-3 rounded-md">
              <div className="space-y-2">
                {compileOutput && (
                  <div className="text-dark-espresso">
                    <div className="text-xs font-bold mb-1">Compilation Output</div>
                    <div className="whitespace-pre-wrap">{compileOutput}</div>
                  </div>
                )}
                {stderr && (
                  <div className="text-destructive">
                    <div className="text-xs font-bold mb-1">Stderr</div>
                    <div className="whitespace-pre-wrap">{stderr}</div>
                  </div>
                )}
                {output || (
                  <div className="text-muted-foreground">
                    Output will appear here...
                  </div>
                )}
                {output && !compileOutput && !stderr && (
                  <div className="text-dark-espresso whitespace-pre-wrap">{output}</div>
                )}
                {executionTime && (
                  <div className="mt-2 text-xs text-muted-foreground border-t pt-2">
                    <Clock className="h-3 w-3 mr-1" />
                    {executionTime} &nbsp;|&nbsp;
                    <Info className="h-3 w-3 mr-1" />
                    {memoryUsed} &nbsp;|&nbsp;
                    {exitCode !== null && <span>Exit: {exitCode}</span>}
                    {signal && <span>Signal: {signal}</span>}
                  </div>
                )}
              </div>
            </CardContent>

            {/* Test Results Section */}
            {testResults.length > 0 && (
              <div className="border-t border-border p-3 bg-secondary/30">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-dark-espresso">
                    Test Cases ({passedCount}/{totalCount} passed)
                  </span>
                  {score > 0 && (
                    <span className="text-xs font-bold text-dark-espresso">
                      Score: {score}
                    </span>
                  )}
                </div>
                <div className="max-h-48 overflow-y-auto">
                  {testResults.map((tc, i) => (
                    <div
                      key={i}
                      className="flex items-center gap-2 p-1.5 rounded text-xs border border-border/30"
                    >
                      <span className="w-4 text-center">
                        {tc.passed ? (
                          <CheckCircle2 className="h-3 w-3 text-dark-espresso" />
                        ) : (
                          <X className="h-3 w-3 text-destructive" />
                        )}
                      </span>
                      <span className="flex-1 text-dark-espresso">{tc.name}</span>
                      <Badge
                        variant={
                          tc.passed ? "success" : "destructive"
                        }
                        className="text-[10px] px-2"
                      >
                        {tc.status}
                      </Badge>
                      {tc.executionTime && (
                        <span className="w-16 text-right text-muted-foreground">
                          {formatTime(tc.executionTime)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function formatSessionTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const m = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const s = (totalSeconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function FileTextIcon({ className }: { className: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
      />
    </svg>
  );
}
