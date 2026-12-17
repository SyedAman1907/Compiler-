import crypto from "crypto";
import Docker from "dockerode";
import { PassThrough } from "stream";
import { env } from "../config/env";
import { buildHardenedHostConfig } from "../security/containerPolicy";
import { metricsService } from "./metrics.service";
import { dockerProvider, RUNTIME_IMAGES, type SupportedLanguage, type GeneratedArtifact } from "../providers/docker.provider";

export interface InteractiveChunk {
  seq: number;
  stream: "stdout" | "stderr";
  text: string;
}

interface InteractiveSession {
  id: string;
  language: SupportedLanguage;
  isMl: boolean;
  container: Docker.Container;
  exec: Docker.Exec;
  stream: NodeJS.ReadWriteStream;
  chunks: InteractiveChunk[];
  totalBytes: number;
  status: "COMPILING" | "RUNNING" | "COMPLETED" | "COMPILATION_ERROR" | "RUNTIME_ERROR" | "TIMED_OUT" | "CANCELLED";
  compileOutput: string | null;
  exitCode: number | null;
  artifacts: GeneratedArtifact[];
  createdAt: number;
  finishedAt: number | null;
  lastActivityAt: number;
  idleTimer: NodeJS.Timeout | null;
  maxTimer: NodeJS.Timeout | null;
  inspectTimer: NodeJS.Timeout | null;
  finalized: boolean;
  cleanedUp: boolean;
}

const SOURCE_FILENAME: Record<SupportedLanguage, string> = {
  C: "main.c",
  CPP: "main.cpp",
  JAVA: "Main.java",
  PYTHON: "main.py",
  JAVASCRIPT: "main.js",
};

const ML_IMPORT_REGEX = /\b(numpy|pandas|sklearn|matplotlib|seaborn|scipy|joblib|openpyxl)\b/;

class InteractiveSessionManager {
  private docker: Docker;
  private sessions = new Map<string, InteractiveSession>();

  constructor() {
    this.docker = env.DOCKER_SOCKET_PATH ? new Docker({ socketPath: env.DOCKER_SOCKET_PATH }) : new Docker();
  }

  private async cleanup(session: InteractiveSession) {
    if (session.cleanedUp) return;
    session.cleanedUp = true;
    if (session.idleTimer) clearTimeout(session.idleTimer);
    if (session.maxTimer) clearTimeout(session.maxTimer);
    if (session.inspectTimer) clearInterval(session.inspectTimer);
    session.idleTimer = null;
    session.maxTimer = null;
    session.inspectTimer = null;
    try {
      (session.stream as any)?.end?.();
      (session.stream as any)?.destroy?.();
    } catch {}
    try {
      await session.container.remove({ force: true });
    } catch {}
    metricsService.decrementActive();
    // Keep session metadata for 60s so final poll can read output/artifacts
    setTimeout(() => this.sessions.delete(session.id), 60_000).unref();
  }

  private async finalizeSession(session: InteractiveSession, forcedStatus?: InteractiveSession["status"]) {
    if (session.finalized) return;
    session.finalized = true;
    session.finishedAt = Date.now();
    if (session.inspectTimer) {
      clearInterval(session.inspectTimer);
      session.inspectTimer = null;
    }

    if (forcedStatus) {
      session.status = forcedStatus;
    } else if (session.status === "RUNNING") {
      try {
        const info = await session.exec.inspect();
        session.exitCode = info.ExitCode ?? 0;
        session.status = session.exitCode === 0 ? "COMPLETED" : "RUNTIME_ERROR";
      } catch {
        session.exitCode = 0;
        session.status = "COMPLETED";
      }
      if (session.isMl && session.status === "COMPLETED") {
        try {
          session.artifacts = await (dockerProvider as any).extractPngArtifacts(session.container);
        } catch {}
      }
      metricsService.recordExecution(
        session.language,
        session.status === "COMPLETED",
        (session.finishedAt || Date.now()) - session.createdAt
      );
    }

    await this.cleanup(session);
  }

  private resetIdleTimer(session: InteractiveSession) {
    session.lastActivityAt = Date.now();
    if (session.idleTimer) clearTimeout(session.idleTimer);
    session.idleTimer = setTimeout(() => {
      if (session.status === "RUNNING") {
        session.chunks.push({
          seq: session.chunks.length,
          stream: "stderr",
          text: "\n[Session timed out due to inactivity (60s)]\n",
        });
        void this.finalizeSession(session, "TIMED_OUT");
      }
    }, 60_000);
  }

  async startSession(req: { language: SupportedLanguage; code: string }) {
    if (!metricsService.isExecutionEnabled()) {
      throw new Error("Code execution is currently disabled by administrator.");
    }
    if (!metricsService.incrementActive()) {
      throw new Error("Compiler engine at max concurrent container capacity. Please retry shortly.");
    }

    const isMl = req.language === "PYTHON" && ML_IMPORT_REGEX.test(req.code);
    const image = isMl ? RUNTIME_IMAGES.ML : RUNTIME_IMAGES[req.language];
    const memoryLimitMb = isMl ? env.COMPILER_ML_MEMORY_LIMIT_MB : env.COMPILER_MEMORY_LIMIT_MB;
    const hostConfig = buildHardenedHostConfig({
      memoryLimitMb,
      maxProcesses: env.COMPILER_MAX_PROCESSES,
      cpuCores: isMl ? 1.0 : 0.5,
    });

    const containerName = `cynex-exec-live-${crypto.randomUUID()}`;
    let container: Docker.Container | null = null;

    try {
      container = await this.docker.createContainer({
        Image: image,
        name: containerName,
        User: "10001:10001",
        WorkingDir: "/workspace",
        Env: ["HOME=/workspace", "MPLBACKEND=Agg", "MPLCONFIGDIR=/tmp/matplotlib", "PYTHONUNBUFFERED=1"],
        Cmd: ["sh", "-c", "sleep 130"],
        NetworkDisabled: true,
        HostConfig: hostConfig,
      });

      await container.start();

      // Write source file using chunked base64
      const sourceName = SOURCE_FILENAME[req.language];
      await (dockerProvider as any).writeFileInContainer(container, `/workspace/${sourceName}`, req.code);

      let compileOutput: string | null = null;
      if (req.language === "C" || req.language === "CPP" || req.language === "JAVA") {
        const compileCmd =
          req.language === "C"
            ? ["gcc", "/workspace/main.c", "-O2", "-lm", "-o", "/workspace/app"]
            : req.language === "CPP"
            ? ["g++", "/workspace/main.cpp", "-O2", "-std=c++17", "-o", "/workspace/app"]
            : ["javac", "/workspace/Main.java"];

        const cRes = await (dockerProvider as any).runExecInContainer(
          container,
          compileCmd,
          env.COMPILER_COMPILE_TIMEOUT_MS,
          env.COMPILER_MAX_OUTPUT_BYTES
        );
        if (cRes.timedOut || cRes.exitCode !== 0) {
          await container.remove({ force: true }).catch(() => {});
          metricsService.decrementActive();
          metricsService.recordExecution(req.language, false, 0);
          return {
            sessionId: null,
            status: "COMPILATION_ERROR",
            compileOutput: cRes.stderr || cRes.stdout || "Compilation failed",
            chunks: [],
          };
        }
        compileOutput = cRes.stdout || null;
      }

      const runCmd =
        req.language === "C" || req.language === "CPP"
          ? ["/workspace/app"]
          : req.language === "JAVA"
          ? ["java", `-Xmx${Math.max(64, memoryLimitMb - 32)}m`, "-cp", "/workspace", "Main"]
          : req.language === "PYTHON"
          ? ["python3", "-u", "/workspace/main.py"]
          : ["node", `--max-old-space-size=${memoryLimitMb}`, "/workspace/main.js"];

      const exec = await container.exec({
        Cmd: runCmd,
        AttachStdin: true,
        AttachStdout: true,
        AttachStderr: true,
        User: "10001:10001",
        WorkingDir: "/workspace",
      });

      const stream = await exec.start({ hijack: true, stdin: true });
      const stdoutPass = new PassThrough();
      const stderrPass = new PassThrough();
      this.docker.modem.demuxStream(stream, stdoutPass, stderrPass);

      const id = crypto.randomUUID();
      const session: InteractiveSession = {
        id,
        language: req.language,
        isMl,
        container,
        exec,
        stream,
        chunks: [],
        totalBytes: 0,
        status: "RUNNING",
        compileOutput,
        exitCode: null,
        artifacts: [],
        createdAt: Date.now(),
        finishedAt: null,
        lastActivityAt: Date.now(),
        idleTimer: null,
        maxTimer: null,
        inspectTimer: null,
        finalized: false,
        cleanedUp: false,
      };
      this.sessions.set(id, session);

      const pushChunk = (kind: "stdout" | "stderr", buf: Buffer) => {
        if (session.totalBytes + buf.length > env.COMPILER_MAX_OUTPUT_BYTES) return;
        session.totalBytes += buf.length;
        session.chunks.push({ seq: session.chunks.length, stream: kind, text: buf.toString("utf8") });
        this.resetIdleTimer(session);
      };

      stdoutPass.on("data", (b: Buffer) => pushChunk("stdout", b));
      stderrPass.on("data", (b: Buffer) => pushChunk("stderr", b));

      // Completion listeners: stream end/close, stdoutPass end, and exec.inspect() watcher
      stream.on("end", () => void this.finalizeSession(session));
      stream.on("close", () => void this.finalizeSession(session));
      stdoutPass.on("end", () => {
        setTimeout(() => void this.finalizeSession(session), 30).unref();
      });
      stream.on("error", () => void this.finalizeSession(session, "RUNTIME_ERROR"));

      session.inspectTimer = setInterval(async () => {
        if (session.finalized || session.status !== "RUNNING") return;
        try {
          const info = await exec.inspect();
          if (!info.Running) {
            // Give demuxStream a brief tick to flush trailing stdout/stderr bytes
            setTimeout(() => void this.finalizeSession(session), 40).unref();
          }
        } catch {
          void this.finalizeSession(session);
        }
      }, 120);

      this.resetIdleTimer(session);
      session.maxTimer = setTimeout(() => {
        if (session.status === "RUNNING") {
          session.chunks.push({
            seq: session.chunks.length,
            stream: "stderr",
            text: "\n[Execution exceeded maximum duration limit (120s)]\n",
          });
          void this.finalizeSession(session, "TIMED_OUT");
        }
      }, 120_000);

      // Fast-path wait up to 500ms: non-interactive programs (e.g. Hello World) finish in the start call itself
      const waitDeadline = Date.now() + 500;
      while (!session.finalized && Date.now() < waitDeadline) {
        await new Promise((r) => setTimeout(r, 40));
      }

      return {
        sessionId: id,
        status: session.status,
        compileOutput,
        chunks: session.chunks.slice(0),
        nextCursor: session.chunks.length,
        exitCode: session.exitCode,
        artifacts: session.status === "COMPLETED" ? session.artifacts : [],
        executionTimeMs: (session.finishedAt || Date.now()) - session.createdAt,
      };
    } catch (err) {
      if (container) await container.remove({ force: true }).catch(() => {});
      metricsService.decrementActive();
      throw err;
    }
  }

  pollOutput(sessionId: string, cursor = 0) {
    const s = this.sessions.get(sessionId);
    if (!s) return null;
    const chunks = s.chunks.slice(cursor);
    return {
      sessionId: s.id,
      status: s.status,
      chunks,
      nextCursor: s.chunks.length,
      exitCode: s.exitCode,
      compileOutput: s.compileOutput,
      artifacts: s.status === "COMPLETED" ? s.artifacts : [],
      executionTimeMs: (s.finishedAt || Date.now()) - s.createdAt,
    };
  }

  sendInput(sessionId: string, input: string, eof = false): boolean {
    const s = this.sessions.get(sessionId);
    if (!s || s.status !== "RUNNING") return false;
    this.resetIdleTimer(s);
    const normalized = input.replace(/\r\n/g, "\n");
    if (normalized.length > 0) {
      s.stream.write(Buffer.from(normalized, "utf8"));
    }
    if (eof) {
      s.stream.end();
    }
    return true;
  }

  async stopSession(sessionId: string): Promise<boolean> {
    const s = this.sessions.get(sessionId);
    if (!s) return false;
    if (s.status === "RUNNING") {
      s.chunks.push({ seq: s.chunks.length, stream: "stderr", text: "\n[Execution stopped by user]\n" });
      await this.finalizeSession(s, "CANCELLED");
    } else {
      await this.cleanup(s);
    }
    return true;
  }
}

export const interactiveManager = new InteractiveSessionManager();
