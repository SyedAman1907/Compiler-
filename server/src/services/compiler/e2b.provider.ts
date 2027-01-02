import crypto from "crypto";
import { Language, SubmissionStatus } from "@prisma/client";
import type { Server as IOServer } from "socket.io";
import { ApiError } from "../../middleware/error";
import { logger } from "../../lib/logger";
import type {
  CodeExecutionProvider,
  ExecutionOutcome,
  ExecutionRequest,
  ProviderHealth,
} from "./provider";
import { normalizeStdin } from "./outputComparator";

const SUPPORTED_LANGUAGES = ["c", "c++", "java", "python", "javascript"];

function getE2bApiKey(): string {
  return (process.env.E2B_API_KEY || "").trim();
}

function getMaxConcurrentSessions(): number {
  const n = Number(process.env.COMPILER_MAX_CONCURRENT_SESSIONS || 25);
  return Number.isFinite(n) && n > 0 ? n : 25;
}

function getSessionTimeoutMs(): number {
  const n = Number(process.env.COMPILER_SESSION_TIMEOUT_MS || 120_000);
  return Number.isFinite(n) && n >= 10_000 ? n : 120_000;
}

function getMaxOutputBytes(): number {
  const n = Number(process.env.COMPILER_MAX_OUTPUT_BYTES || 65_536);
  return Number.isFinite(n) && n >= 4096 ? n : 65_536;
}

interface E2bInteractiveChunk {
  seq: number;
  stream: "stdout" | "stderr";
  text: string;
}

interface E2bInteractiveSession {
  sessionId: string;
  userId: string;
  language: Language;
  sandbox: any;
  ptyHandle: any;
  status: "RUNNING" | "COMPLETED" | "RUNTIME_ERROR" | "TIMED_OUT" | "STOPPED";
  chunks: E2bInteractiveChunk[];
  outputBytes: number;
  exitCode: number | null;
  startedAt: number;
  lastActivityAt: number;
  timeoutTimer: NodeJS.Timeout;
  disconnectGraceTimer?: NodeJS.Timeout;
  finalized: boolean;
  socketIds: Set<string>;
}

interface CompletedSessionSnapshot {
  userId: string;
  status: E2bInteractiveSession["status"];
  chunks: E2bInteractiveChunk[];
  exitCode: number | null;
  executionTimeMs: number;
}

const activeSessions = new Map<string, E2bInteractiveSession>();
const completedSessions = new Map<string, CompletedSessionSnapshot>();
const COMPLETED_SESSION_TTL_MS = 5 * 60_000;
const SOCKET_DISCONNECT_GRACE_MS = 25_000;
let socketIoRef: IOServer | null = null;
let totalCompletedSessions = 0;
let totalFailedSessions = 0;
let totalStartupMs = 0;
let totalDurationMs = 0;
let totalStartedSessions = 0;

export function setE2bCompilerIo(io: IOServer | null) {
  socketIoRef = io;
}

function buildSourceAndCommand(language: Language, code: string): {
  filename: string;
  compileCmd?: string;
  runCmd: string;
} {
  switch (language) {
    case Language.C:
      return {
        filename: "main.c",
        compileCmd: "gcc main.c -O2 -lm -o main",
        runCmd: "stdbuf -o0 -e0 ./main",
      };
    case Language.CPP:
      return {
        filename: "main.cpp",
        compileCmd: "g++ main.cpp -std=c++17 -O2 -o main",
        runCmd: "stdbuf -o0 -e0 ./main",
      };
    case Language.JAVA: {
      const match = code.match(/public\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/);
      const className = match?.[1] || "Main";
      return {
        filename: `${className}.java`,
        compileCmd: `PATH="/opt/java/openjdk/bin:$PATH" javac ${className}.java`,
        runCmd: `PATH="/opt/java/openjdk/bin:$PATH" java ${className}`,
      };
    }
    case Language.JAVASCRIPT:
      return {
        filename: "main.js",
        runCmd: "node main.js",
      };
    case Language.PYTHON:
    default:
      return {
        filename: "main.py",
        runCmd: "python3 -u main.py",
      };
  }
}

async function loadE2bSandboxClass(): Promise<any> {
  const mod: any = await import("e2b");
  return mod.Sandbox || mod.default?.Sandbox || mod.default;
}

function resolveE2bTemplate(language: Language, isMlHint = false): string {
  const base = (process.env.E2B_TEMPLATE || "base").trim();
  if (language === Language.JAVA) {
    return (process.env.E2B_JAVA_TEMPLATE || "rgmcse-java21").trim();
  }
  if (isMlHint && process.env.E2B_ML_TEMPLATE?.trim()) {
    return process.env.E2B_ML_TEMPLATE.trim();
  }
  return base;
}

function detectPythonMlImport(language: Language, code: string): boolean {
  if (language !== Language.PYTHON) return false;
  return /\b(?:import|from)\s+(?:numpy|pandas|sklearn|matplotlib|seaborn|scipy|joblib|openpyxl)\b/.test(code);
}

/**
 * E2B v2 throws `CommandExitError` whenever a command exits with non-zero
 * status. Catch it so compilation errors and runtime exits are returned cleanly
 * instead of bubbling up as HTTP 500 Internal Server Error.
 */
async function runCommandSafe(
  sandbox: any,
  cmd: string,
  opts: { cwd?: string; timeoutMs?: number }
): Promise<{ exitCode: number; stdout: string; stderr: string; timedOut: boolean }> {
  try {
    const res = await sandbox.commands.run(cmd, opts);
    return {
      exitCode: typeof res?.exitCode === "number" ? res.exitCode : 0,
      stdout: String(res?.stdout || ""),
      stderr: String(res?.stderr || ""),
      timedOut: false,
    };
  } catch (err: any) {
    if (err && (typeof err.exitCode === "number" || err.name === "CommandExitError")) {
      return {
        exitCode: typeof err.exitCode === "number" ? err.exitCode : 1,
        stdout: String(err.stdout || ""),
        stderr: String(err.stderr || err.message || ""),
        timedOut: false,
      };
    }
    const msg = String(err?.message || "");
    if (/timeout/i.test(msg)) {
      return { exitCode: 124, stdout: "", stderr: "Command timed out", timedOut: true };
    }
    throw err;
  }
}

export class E2bCompilerProvider implements CodeExecutionProvider {
  readonly name = "e2b" as const;

  isConfigured(): boolean {
    return (
      getE2bApiKey().length > 0 &&
      process.env.INTERACTIVE_EXECUTION_ENABLED !== "false"
    );
  }

  async healthCheck(): Promise<ProviderHealth> {
    const configured = this.isConfigured();
    if (!configured) {
      return {
        healthy: false,
        provider: "e2b",
        configured: false,
        languages: SUPPORTED_LANGUAGES,
        executionEnabled: false,
        activeContainers: activeSessions.size,
        maxConcurrentContainers: getMaxConcurrentSessions(),
        interactiveSupported: false,
        statusLabel: "E2B Not Configured",
        message: "E2B_API_KEY is not configured.",
      };
    }
    return {
      healthy: true,
      provider: "e2b",
      configured: true,
      languages: SUPPORTED_LANGUAGES,
      executionEnabled: process.env.COMPILER_EXECUTION_ENABLED !== "false",
      activeContainers: activeSessions.size,
      maxConcurrentContainers: getMaxConcurrentSessions(),
      interactiveSupported: true,
      statusLabel: "Compiler Online (E2B Interactive PTY)",
      message: "E2B interactive PTY sandbox ready.",
    };
  }

  async execute(req: ExecutionRequest): Promise<ExecutionOutcome> {
    if (!this.isConfigured()) {
      throw new ApiError("E2B sandbox is not configured.", 503);
    }
    const Sandbox = await loadE2bSandboxClass();
    const template = resolveE2bTemplate(req.language, detectPythonMlImport(req.language, req.code));
    const timeoutMs = Math.min(req.timeoutMs || 15_000, getSessionTimeoutMs());
    const started = Date.now();
    let sandbox: any;
    try {
      sandbox = await Sandbox.create(template, {
        apiKey: getE2bApiKey(),
        timeoutMs: timeoutMs + 10_000,
      });
    } catch (err: any) {
      throw new ApiError(
        `Compiler sandbox failed to initialize: ${err?.message || "E2B unavailable"}`,
        503
      );
    }
    try {
      const { filename, compileCmd, runCmd } = buildSourceAndCommand(req.language, req.code);
      await sandbox.files.write(`/home/user/${filename}`, req.code);

      if (compileCmd) {
        const comp = await runCommandSafe(sandbox, compileCmd, {
          cwd: "/home/user",
          timeoutMs: 15_000,
        });
        if (comp.exitCode === 127) {
          return {
            provider: "e2b",
            image: `e2b:${template}`,
            status: SubmissionStatus.SYSTEM_ERROR,
            stdout: "",
            stderr: "",
            compileOutput: `${req.language} compiler is not installed in E2B template "${template}". Configure E2B_${req.language}_TEMPLATE or E2B_TEMPLATE with the required toolchain.`,
            exitCode: 127,
            timedOut: false,
            executionTimeMs: Date.now() - started,
            memoryUsedKb: 0,
          };
        }
        if (comp.timedOut) {
          return {
            provider: "e2b",
            image: `e2b:${template}`,
            status: SubmissionStatus.TIME_LIMIT_EXCEEDED,
            stdout: "",
            stderr: "",
            compileOutput: "Compilation timed out.",
            exitCode: 124,
            timedOut: true,
            executionTimeMs: Date.now() - started,
            memoryUsedKb: 0,
          };
        }
        if (comp.exitCode !== 0) {
          return {
            provider: "e2b",
            image: `e2b:${template}`,
            status: SubmissionStatus.COMPILATION_ERROR,
            stdout: "",
            stderr: comp.stderr || "",
            compileOutput: comp.stderr || comp.stdout || "Compilation failed",
            exitCode: comp.exitCode,
            timedOut: false,
            executionTimeMs: Date.now() - started,
            memoryUsedKb: 0,
          };
        }
      }

      let cmd = runCmd;
      // Educational prompt-aware evaluation (Submit mode ONLY; interactive Run is untouched!):
      // Suppresses ONLY the prompt argument passed to Python's built-in input(prompt),
      // while leaving all actual print() output and genuine EOF/runtime errors untouched.
      // Hardcoded programs like print(5) still fail on hidden test cases.
      if (
        req.language === Language.PYTHON &&
        String(req.evaluationMethod || "").toUpperCase() === "PROMPT_AWARE"
      ) {
        const wrapper = [
          "import builtins, runpy, sys",
          "def _rgmcse_input(prompt=''):",
          "    line = sys.stdin.readline()",
          "    if line == '':",
          "        raise EOFError('EOF when reading a line')",
          "    return line.rstrip('\\r\\n')",
          "builtins.input = _rgmcse_input",
          "runpy.run_path('/home/user/main.py', run_name='__main__')",
          "",
        ].join("\n");
        await sandbox.files.write("/home/user/__rgmcse_eval.py", wrapper);
        cmd = "python3 -u __rgmcse_eval.py";
      }
      const cleanStdin = normalizeStdin(req.stdin);
      if (cleanStdin.length > 0) {
        await sandbox.files.write("/home/user/__stdin.txt", cleanStdin);
        cmd = `${cmd} < /home/user/__stdin.txt`;
      } else {
        cmd = `${cmd} < /dev/null`;
      }
      const runRes = await runCommandSafe(sandbox, cmd, {
        cwd: "/home/user",
        timeoutMs,
      });

      return {
        provider: "e2b",
        image: `e2b:${template}`,
        status: runRes.timedOut
          ? SubmissionStatus.TIME_LIMIT_EXCEEDED
          : runRes.exitCode === 0
          ? SubmissionStatus.ACCEPTED
          : SubmissionStatus.RUNTIME_ERROR,
        stdout: (runRes.stdout || "").slice(0, getMaxOutputBytes()),
        stderr: (runRes.stderr || "").slice(0, getMaxOutputBytes()),
        compileOutput: null,
        exitCode: runRes.exitCode,
        timedOut: runRes.timedOut,
        executionTimeMs: Date.now() - started,
        memoryUsedKb: 0,
      };
    } catch (err: any) {
      const isTimeout = /timeout/i.test(String(err?.message || ""));
      return {
        provider: "e2b",
        image: `e2b:${template}`,
        status: isTimeout
          ? SubmissionStatus.TIME_LIMIT_EXCEEDED
          : SubmissionStatus.RUNTIME_ERROR,
        stdout: "",
        stderr: err?.message || "Sandbox execution error",
        compileOutput: null,
        exitCode: 1,
        timedOut: isTimeout,
        executionTimeMs: Date.now() - started,
        memoryUsedKb: 0,
      };
    } finally {
      await sandbox.kill().catch(() => undefined);
    }
  }

  async startInteractiveSession(params: {
    userId: string;
    language: Language;
    code: string;
  }) {
    if (!this.isConfigured()) {
      throw new ApiError("E2B_API_KEY is not configured for interactive execution.", 503);
    }
    if (activeSessions.size >= getMaxConcurrentSessions()) {
      throw new ApiError(
        `Interactive sandbox capacity reached (${getMaxConcurrentSessions()} concurrent sessions). Please retry shortly.`,
        429
      );
    }

    const Sandbox = await loadE2bSandboxClass();
    const template = resolveE2bTemplate(params.language, detectPythonMlImport(params.language, params.code));
    const timeoutMs = getSessionTimeoutMs();
    const createStart = Date.now();
    let sandbox: any;
    try {
      sandbox = await Sandbox.create(template, {
        apiKey: getE2bApiKey(),
        timeoutMs: timeoutMs + 15_000,
      });
    } catch (err: any) {
      throw new ApiError(
        `Compiler sandbox failed to initialize: ${err?.message || "E2B unavailable"}`,
        503
      );
    }
    totalStartedSessions += 1;
    totalStartupMs += Date.now() - createStart;

    const { filename, compileCmd, runCmd } = buildSourceAndCommand(params.language, params.code);
    try {
      await sandbox.files.write(`/home/user/${filename}`, params.code);
      if (compileCmd) {
        const comp = await runCommandSafe(sandbox, compileCmd, {
          cwd: "/home/user",
          timeoutMs: 15_000,
        });
        if (comp.exitCode === 127) {
          await sandbox.kill().catch(() => undefined);
          return {
            sessionId: null,
            status: "INFRASTRUCTURE_ERROR",
            compileOutput: `${params.language} compiler is not installed in E2B template "${template}". Configure E2B_${params.language}_TEMPLATE or E2B_TEMPLATE with the required toolchain.`,
            chunks: [],
            nextCursor: 0,
            exitCode: 127,
          };
        }
        if (comp.timedOut) {
          await sandbox.kill().catch(() => undefined);
          return {
            sessionId: null,
            status: "TIMED_OUT",
            compileOutput: "Compilation timed out.",
            chunks: [],
            nextCursor: 0,
            exitCode: 124,
          };
        }
        if (comp.exitCode !== 0) {
          await sandbox.kill().catch(() => undefined);
          return {
            sessionId: null,
            status: "COMPILATION_ERROR",
            compileOutput: comp.stderr || comp.stdout || "Compilation failed",
            chunks: [],
            nextCursor: 0,
            exitCode: comp.exitCode,
          };
        }
      }

      const sessionId = crypto.randomUUID();
      const session: E2bInteractiveSession = {
        sessionId,
        userId: params.userId,
        language: params.language,
        sandbox,
        ptyHandle: null,
        status: "RUNNING",
        chunks: [],
        outputBytes: 0,
        exitCode: null,
        startedAt: Date.now(),
        lastActivityAt: Date.now(),
        finalized: false,
        socketIds: new Set(),
        timeoutTimer: setTimeout(() => {
          void this.terminateSession(sessionId, "TIMED_OUT");
        }, timeoutMs),
      };
      session.timeoutTimer.unref?.();
      activeSessions.set(sessionId, session);

      let programOutputStarted = false;
      const pushChunk = (stream: "stdout" | "stderr", rawText: string) => {
        if (!rawText) return;
        const exitMatch = rawText.match(/__RGMCSE_EXIT__:(-?\d+)/);
        // Strip E2B shell banner, prompt, internal cd/run command echo, exit marker, ANSI cursor control noise, and logout noise
        let text = rawText
          .replace(/__RGMCSE_EXIT__:-?\d+\r?\n?/g, "")
          .replace(/\x1b\]0;[^\x07]*\x07/g, "")
          .replace(/\x1b\[\?2004[hl]/g, "")
          .replace(/\x1b\[\d*[GJ]/g, "")
          .replace(/[^\r\n]*user@e2b[^\r\n]*\$\s*/g, "")
          .replace(/stty -echo[^\r\n]*\r?\n?/g, "")
          .replace(/cd \/home\/user && [^\r\n]*\r?\n?/g, "")
          .replace(/(^|\r?\n)logout\r?\n?/g, "$1")
          .replace(/^[\r\n]+/, (m) => (programOutputStarted ? m : ""));
        if (text) {
          programOutputStarted = true;
          const maxBytes = getMaxOutputBytes();
          if (session.outputBytes < maxBytes) {
            const clipped = text.slice(0, maxBytes - session.outputBytes);
            session.outputBytes += Buffer.byteLength(clipped, "utf8");
            const chunk: E2bInteractiveChunk = {
              seq: session.chunks.length,
              stream,
              text: clipped,
            };
            session.chunks.push(chunk);
            socketIoRef?.to(`compiler:session:${sessionId}`).emit("compiler:output", {
              sessionId,
              chunk,
              nextCursor: session.chunks.length,
            });
          }
        }
        if (exitMatch && session.status === "RUNNING") {
          const parsedCode = Number(exitMatch[1]);
          if (Number.isFinite(parsedCode)) {
            session.exitCode = parsedCode;
          }
          // Emit output chunk above BEFORE finalizing and emitting compiler:exit
          void this.finalizeSession(sessionId);
        }
      };

      const pty = await sandbox.pty.create({
        cols: 120,
        rows: 32,
        cwd: "/home/user",
        timeoutMs,
        onData: (data: Uint8Array) => {
          pushChunk("stdout", Buffer.from(data).toString("utf8"));
        },
      });
      session.ptyHandle = pty;

      await sandbox.pty.sendInput(
        pty.pid,
        Buffer.from(
          // Deliberately do NOT exit the shell: `exit $rc` produces a "logout"
          // banner and couples session lifetime to shell exit. The completion
          // is detected deterministically via the __RGMCSE_EXIT__ marker above.
          `stty -echo 2>/dev/null; cd /home/user && ${runCmd}; printf "\\n__RGMCSE_EXIT__:%d\\n" "$?"\n`,
          "utf8"
        )
      );

      // Fallback safety net: if the exit marker is never observed (e.g. the
      // shell fails before running the program), finalize once the execution
      // timeout fires so the client is never left stuck in RUNNING.
      pty.wait?.().catch(() => {
        // Shell is intentionally kept alive; ignore wait rejection/resolution.
      });

      return {
        sessionId,
        status: "RUNNING",
        compileOutput: null,
        chunks: [],
        nextCursor: 0,
        exitCode: null,
      };
    } catch (err: any) {
      await sandbox.kill().catch(() => undefined);
      if (err instanceof ApiError) throw err;
      throw new ApiError(
        `Interactive sandbox error: ${err?.message || "Failed to start execution"}`,
        503
      );
    }
  }

  getSessionOutput(sessionId: string, userId: string, cursor = 0) {
    const active = activeSessions.get(sessionId);
    if (active) {
      if (active.userId !== userId) {
        throw new ApiError("Unauthorized access to interactive session", 403);
      }
      active.lastActivityAt = Date.now();
      if (active.disconnectGraceTimer) {
        clearTimeout(active.disconnectGraceTimer);
        active.disconnectGraceTimer = undefined;
      }
      const safeCursor = Math.max(0, Math.min(cursor, active.chunks.length));
      return {
        sessionId,
        status: active.status,
        chunks: active.chunks.slice(safeCursor),
        nextCursor: active.chunks.length,
        exitCode: active.exitCode,
        executionTimeMs: Date.now() - active.startedAt,
      };
    }

    const completed = completedSessions.get(sessionId);
    if (completed) {
      if (completed.userId !== userId) {
        throw new ApiError("Unauthorized access to interactive session", 403);
      }
      const safeCursor = Math.max(0, Math.min(cursor, completed.chunks.length));
      return {
        sessionId,
        status: completed.status,
        chunks: completed.chunks.slice(safeCursor),
        nextCursor: completed.chunks.length,
        exitCode: completed.exitCode,
        executionTimeMs: completed.executionTimeMs,
      };
    }

    throw new ApiError("Interactive session not found or expired", 404);
  }

  async sendSessionStdin(sessionId: string, userId: string, input: string, eof = false) {
    const session = activeSessions.get(sessionId);
    if (!session) {
      const completed = completedSessions.get(sessionId);
      if (completed) {
        if (completed.userId !== userId) {
          throw new ApiError("Unauthorized access to interactive session", 403);
        }
        throw new ApiError(`Interactive process has already finished (${completed.status})`, 409);
      }
      throw new ApiError("Interactive session not found or expired", 404);
    }
    if (session.userId !== userId) {
      throw new ApiError("Unauthorized access to interactive session", 403);
    }
    if (session.status !== "RUNNING" || !session.ptyHandle) {
      throw new ApiError(`Interactive process is no longer running (${session.status})`, 409);
    }

    session.lastActivityAt = Date.now();
    if (session.disconnectGraceTimer) {
      clearTimeout(session.disconnectGraceTimer);
      session.disconnectGraceTimer = undefined;
    }

    // Refresh inactivity timeout on every runtime input so multi-input programs do not time out while waiting for user input
    const timeoutMs = getSessionTimeoutMs();
    clearTimeout(session.timeoutTimer);
    session.timeoutTimer = setTimeout(() => {
      void this.terminateSession(sessionId, "TIMED_OUT");
    }, timeoutMs);
    session.timeoutTimer.unref?.();
    if (typeof (session.sandbox as any)?.setTimeout === "function") {
      void (session.sandbox as any).setTimeout(timeoutMs + 15_000).catch(() => {});
    }

    const payload = eof
      ? input
        ? input.endsWith("\n")
          ? `${input}\x04`
          : `${input}\n\x04`
        : "\x04"
      : input;
    try {
      await session.sandbox.pty.sendInput(
        session.ptyHandle.pid,
        Buffer.from(payload, "utf8")
      );
      return { sent: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to write to interactive PTY";
      throw new ApiError(`Failed to deliver stdin to running process: ${msg}`, 502);
    }
  }

  verifySessionOwner(sessionId: string, userId: string): boolean {
    const session = activeSessions.get(sessionId);
    return Boolean(session && session.userId === userId);
  }

  async resizeSession(sessionId: string, userId: string, cols: number, rows: number) {
    const session = activeSessions.get(sessionId);
    if (!session || session.userId !== userId || !session.ptyHandle) return;
    const safeCols = Math.max(20, Math.min(240, Math.round(cols || 120)));
    const safeRows = Math.max(8, Math.min(80, Math.round(rows || 32)));
    await session.sandbox.pty.resize?.(session.ptyHandle.pid, { cols: safeCols, rows: safeRows }).catch(() => undefined);
  }

  /**
   * Finalize a running interactive session: record exit code/status, emit the
   * exit event to the client, and schedule sandbox cleanup. Idempotent.
   */
  async finalizeSession(sessionId: string) {
    const session = activeSessions.get(sessionId);
    if (!session || session.finalized) return;
    session.finalized = true;
    clearTimeout(session.timeoutTimer);

    if (session.exitCode === null) {
      session.exitCode = 0;
    }
    if (session.status === "RUNNING") {
      session.status = session.exitCode === 0 ? "COMPLETED" : "RUNTIME_ERROR";
    }
    if (session.status === "COMPLETED") totalCompletedSessions += 1;
    else totalFailedSessions += 1;
    const duration = Date.now() - session.startedAt;
    totalDurationMs += duration;

    // Retrieve generated PNG/JPEG artifacts securely (<= 2MB each, up to 3).
    const artifacts: Array<{ filename: string; mimeType: string; base64: string }> = [];
    try {
      const files = await session.sandbox.files.list("/home/user");
      const imgFiles = (files || [])
        .filter((f: any) => /\.(png|jpe?g)$/i.test(f?.name || ""))
        .slice(0, 3);
      for (const f of imgFiles) {
        const bytes = await session.sandbox.files.read(`/home/user/${f.name}`, { format: "bytes" });
        if (bytes && bytes.length <= 2_000_000) {
          artifacts.push({
            filename: f.name,
            mimeType: /\.png$/i.test(f.name) ? "image/png" : "image/jpeg",
            base64: Buffer.from(bytes).toString("base64"),
          });
        }
      }
    } catch {}

    socketIoRef?.to(`compiler:session:${sessionId}`).emit("compiler:exit", {
      sessionId,
      status: session.status,
      exitCode: session.exitCode,
      executionTimeMs: duration,
      artifacts,
    });

    // Give the client a moment to flush the exit event, then destroy the sandbox.
    setTimeout(() => {
      void this.terminateSession(sessionId, session.status);
    }, 1_500).unref?.();
  }

  private scheduleDisconnectGrace(sessionId: string) {
    const session = activeSessions.get(sessionId);
    if (!session || session.status !== "RUNNING" || session.disconnectGraceTimer) return;
    const scheduledAt = Date.now();
    session.disconnectGraceTimer = setTimeout(() => {
      const current = activeSessions.get(sessionId);
      if (!current || current.status !== "RUNNING") return;
      // Only terminate if no socket rejoined and no HTTP polling/stdin occurred during the grace window
      if (current.socketIds.size === 0 && current.lastActivityAt <= scheduledAt) {
        void this.terminateSession(sessionId, "STOPPED");
      }
    }, SOCKET_DISCONNECT_GRACE_MS);
    session.disconnectGraceTimer.unref?.();
  }

  trackSocket(sessionId: string, socketId: string) {
    const session = activeSessions.get(sessionId);
    if (session) {
      session.socketIds.add(socketId);
      session.lastActivityAt = Date.now();
      if (session.disconnectGraceTimer) {
        clearTimeout(session.disconnectGraceTimer);
        session.disconnectGraceTimer = undefined;
      }
    }
  }

  untrackSocket(sessionId: string, socketId: string) {
    const session = activeSessions.get(sessionId);
    if (session) {
      session.socketIds.delete(socketId);
      if (session.socketIds.size === 0 && session.status === "RUNNING") {
        // Allow a grace window for Socket.IO reconnects / HTTP polling fallback
        this.scheduleDisconnectGrace(sessionId);
      }
    }
  }

  /**
   * Called when a Socket.IO socket disconnects. Removes the socket from every
   * session it subscribed to and schedules a grace cleanup if no subscribers
   * or HTTP fallback polls remain active.
   */
  socketDisconnected(socketId: string) {
    for (const [sessionId, session] of activeSessions) {
      session.socketIds.delete(socketId);
      if (session.socketIds.size === 0 && session.status === "RUNNING") {
        this.scheduleDisconnectGrace(sessionId);
      }
    }
  }

  getMetrics() {
    return {
      provider: "e2b",
      configured: this.isConfigured(),
      activeContainers: activeSessions.size,
      maxConcurrentContainers: getMaxConcurrentSessions(),
      completedExecutions: totalCompletedSessions,
      failedExecutions: totalFailedSessions,
      avgStartupMs: totalStartedSessions > 0 ? Math.round(totalStartupMs / totalStartedSessions) : 0,
      avgExecutionMs:
        totalCompletedSessions + totalFailedSessions > 0
          ? Math.round(totalDurationMs / (totalCompletedSessions + totalFailedSessions))
          : 0,
    };
  }

  async terminateSession(
    sessionId: string,
    finalStatus: E2bInteractiveSession["status"] = "STOPPED"
  ) {
    const session = activeSessions.get(sessionId);
    if (!session) return;
    clearTimeout(session.timeoutTimer);
    if (session.disconnectGraceTimer) {
      clearTimeout(session.disconnectGraceTimer);
      session.disconnectGraceTimer = undefined;
    }
    if (session.status === "RUNNING") {
      session.status = finalStatus;
    }
    completedSessions.set(sessionId, {
      userId: session.userId,
      status: session.status,
      chunks: session.chunks,
      exitCode: session.exitCode,
      executionTimeMs: Date.now() - session.startedAt,
    });
    setTimeout(() => {
      completedSessions.delete(sessionId);
    }, COMPLETED_SESSION_TTL_MS).unref?.();
    try {
      await session.sandbox.kill();
    } catch (err) {
      logger.warn("[E2B] Failed to kill sandbox", {
        sessionId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    activeSessions.delete(sessionId);
  }
}

export const e2bCompiler = new E2bCompilerProvider();
