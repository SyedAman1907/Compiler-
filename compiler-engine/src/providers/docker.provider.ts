import crypto from "crypto";
import Docker from "dockerode";
import { PassThrough } from "stream";
import tar from "tar-stream";
import { env } from "../config/env";
import { buildHardenedHostConfig } from "../security/containerPolicy";
import { metricsService } from "../services/metrics.service";

export type SupportedLanguage = "C" | "CPP" | "JAVA" | "PYTHON" | "JAVASCRIPT";

export type ExecutionStatus =
  | "ACCEPTED"
  | "WRONG_ANSWER"
  | "COMPILATION_ERROR"
  | "RUNTIME_ERROR"
  | "TIME_LIMIT_EXCEEDED"
  | "MEMORY_LIMIT_EXCEEDED"
  | "OUTPUT_LIMIT_EXCEEDED"
  | "SYSTEM_ERROR";

export interface DockerExecutionRequest {
  language: SupportedLanguage;
  code: string;
  stdin?: string;
  timeoutMs?: number;
  memoryLimitMb?: number;
}

export interface GeneratedArtifact {
  filename: string;
  mimeType: string;
  base64: string;
}

export interface DockerExecutionOutcome {
  provider: "docker";
  image: string;
  status: ExecutionStatus;
  stdout: string;
  stderr: string;
  compileOutput: string | null;
  exitCode: number | null;
  timedOut: boolean;
  executionTimeMs: number;
  memoryUsedKb: number;
  artifacts?: GeneratedArtifact[];
}

export const RUNTIME_IMAGES = {
  C: "cynex-compiler-c:latest",
  CPP: "cynex-compiler-cpp:latest",
  JAVA: "cynex-compiler-java:latest",
  PYTHON: "cynex-compiler-python:latest",
  JAVASCRIPT: "cynex-compiler-javascript:latest",
  ML: "cynex-compiler-ml:latest",
} as const;

const SOURCE_FILENAME: Record<SupportedLanguage, string> = {
  C: "main.c",
  CPP: "main.cpp",
  JAVA: "Main.java",
  PYTHON: "main.py",
  JAVASCRIPT: "main.js",
};

const ML_IMPORT_REGEX = /\b(numpy|pandas|sklearn|matplotlib|seaborn|scipy|joblib|openpyxl)\b/;

function selectImage(language: SupportedLanguage, code: string): { image: string; isMl: boolean } {
  if (language === "PYTHON" && ML_IMPORT_REGEX.test(code)) {
    return { image: RUNTIME_IMAGES.ML, isMl: true };
  }
  return { image: RUNTIME_IMAGES[language], isMl: false };
}

function createTarBuffer(files: Array<{ name: string; content: string }>): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pack = tar.pack();
    const chunks: Buffer[] = [];
    pack.on("data", (c: unknown) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c as Uint8Array)));
    pack.on("end", () => resolve(Buffer.concat(chunks)));
    pack.on("error", reject);

    for (const f of files) {
      pack.entry({ name: f.name, mode: 0o644, uid: 10001, gid: 10001 }, Buffer.from(f.content, "utf8"));
    }
    pack.finalize();
  });
}

// Artifacts are extracted via exec inside tmpfs workspace

export class DockerExecutionProvider {
  private docker: Docker;

  constructor() {
    this.docker = env.DOCKER_SOCKET_PATH
      ? new Docker({ socketPath: env.DOCKER_SOCKET_PATH })
      : new Docker();
  }

  async ping(): Promise<{ connected: boolean; version?: string; error?: string }> {
    try {
      const info = await this.docker.version();
      return { connected: true, version: info.Version };
    } catch (err: any) {
      return { connected: false, error: err?.message || "Docker daemon unreachable" };
    }
  }

  async listAvailableRuntimeImages(): Promise<string[]> {
    try {
      const images = await this.docker.listImages();
      const tags = new Set<string>();
      for (const img of images) {
        for (const t of img.RepoTags || []) {
          tags.add(t);
        }
      }
      return Object.values(RUNTIME_IMAGES).filter((img) => tags.has(img));
    } catch {
      return [];
    }
  }

  async listActiveExecContainers(): Promise<number> {
    try {
      const containers = await this.docker.listContainers({
        filters: { name: ["cynex-exec-"] },
      });
      return containers.length;
    } catch {
      return 0;
    }
  }

  async cleanupOrphanContainers(): Promise<number> {
    let removed = 0;
    try {
      const containers = await this.docker.listContainers({
        all: true,
        filters: { name: ["cynex-exec-"] },
      });
      for (const c of containers) {
        try {
          await this.docker.getContainer(c.Id).remove({ force: true });
          removed++;
        } catch {
          // Ignore already removed containers
        }
      }
    } catch {
      // Docker unreachable
    }
    return removed;
  }

  private async extractPngArtifacts(container: Docker.Container): Promise<GeneratedArtifact[]> {
    try {
      const res = await this.runExecInContainer(
        container,
        [
          "sh",
          "-c",
          'for f in /workspace/*.png; do [ -f "$f" ] && [ "$(wc -c < "$f")" -le 512000 ] && echo "__ARTIFACT__:$(basename "$f")" && base64 "$f" | tr -d "\\n" && echo ""; done',
        ],
        3000,
        1_500_000
      );
      const artifacts: GeneratedArtifact[] = [];
      const lines = res.stdout.split(/\r?\n/);
      for (let i = 0; i < lines.length - 1; i++) {
        if (lines[i].startsWith("__ARTIFACT__:")) {
          const filename = lines[i].slice("__ARTIFACT__:".length).trim();
          const b64 = (lines[i + 1] || "").trim();
          if (filename && b64) {
            artifacts.push({ filename, mimeType: "image/png", base64: b64 });
            if (artifacts.length >= 2) break;
          }
        }
      }
      return artifacts;
    } catch {
      return [];
    }
  }

  private async writeFileInContainer(
    container: Docker.Container,
    filePath: string,
    content: string
  ): Promise<void> {
    const b64 = Buffer.from(content, "utf8").toString("base64");
    const chunkSize = 16384;
    if (b64.length === 0) {
      const res = await this.runExecInContainer(
        container,
        ["sh", "-c", `: > "${filePath}"`],
        5000,
        4096
      );
      if (res.exitCode !== 0) {
        throw new Error(`Failed to write ${filePath} in container: ${res.stderr || res.exitCode}`);
      }
      return;
    }

    for (let i = 0; i < b64.length; i += chunkSize) {
      const slice = b64.slice(i, i + chunkSize);
      const op = i === 0 ? ">" : ">>";
      const res = await this.runExecInContainer(
        container,
        ["sh", "-c", `printf '%s' '${slice}' | base64 -d ${op} "${filePath}"`],
        5000,
        4096
      );
      if (res.exitCode !== 0) {
        throw new Error(`Failed to write ${filePath} in container: ${res.stderr || res.exitCode}`);
      }
    }
  }

  private async runExecInContainer(
    container: Docker.Container,
    cmd: string[],
    timeoutMs: number,
    maxOutputBytes: number
  ): Promise<{ exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; outputExceeded: boolean }> {
    const exec = await container.exec({
      Cmd: cmd,
      AttachStdout: true,
      AttachStderr: true,
      User: "10001:10001",
      WorkingDir: "/workspace",
    });

    const stream = await exec.start({ hijack: true, stdin: false });
    const stdoutStream = new PassThrough();
    const stderrStream = new PassThrough();

    let stdoutBytes = 0;
    let stderrBytes = 0;
    let outputExceeded = false;
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    stdoutStream.on("data", (chunk: Buffer) => {
      if (stdoutBytes + chunk.length <= maxOutputBytes) {
        stdoutChunks.push(chunk);
        stdoutBytes += chunk.length;
      } else {
        outputExceeded = true;
      }
    });

    stderrStream.on("data", (chunk: Buffer) => {
      if (stderrBytes + chunk.length <= maxOutputBytes) {
        stderrChunks.push(chunk);
        stderrBytes += chunk.length;
      } else {
        outputExceeded = true;
      }
    });

    this.docker.modem.demuxStream(stream, stdoutStream, stderrStream);

    let timedOut = false;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        timedOut = true;
        try {
          stream.destroy();
        } catch {
          // ignore
        }
        resolve();
      }, timeoutMs);

      stream.on("end", () => {
        clearTimeout(timer);
        setImmediate(resolve);
      });
      stream.on("error", () => {
        clearTimeout(timer);
        setImmediate(resolve);
      });
    });

    let exitCode: number | null = null;
    if (!timedOut) {
      try {
        const inspect = await exec.inspect();
        exitCode = inspect.ExitCode ?? null;
      } catch {
        exitCode = null;
      }
    }

    return {
      exitCode,
      stdout: Buffer.concat(stdoutChunks).toString("utf8"),
      stderr: Buffer.concat(stderrChunks).toString("utf8"),
      timedOut,
      outputExceeded,
    };
  }

  async execute(req: DockerExecutionRequest): Promise<DockerExecutionOutcome> {
    if (!metricsService.isExecutionEnabled()) {
      throw new Error("Code execution is currently disabled by administrator.");
    }

    if (!metricsService.incrementActive()) {
      throw new Error("Compiler engine at max concurrent container capacity. Please retry shortly.");
    }

    const { image, isMl } = selectImage(req.language, req.code);
    const defaultMem = isMl ? env.COMPILER_ML_MEMORY_LIMIT_MB : env.COMPILER_MEMORY_LIMIT_MB;
    const memoryLimitMb = Math.min(Math.max(64, req.memoryLimitMb || defaultMem), 1024);
    const runTimeoutMs = Math.min(Math.max(500, req.timeoutMs || env.COMPILER_RUN_TIMEOUT_MS), 20000);
    const compileTimeoutMs = env.COMPILER_COMPILE_TIMEOUT_MS;
    const maxOutputBytes = env.COMPILER_MAX_OUTPUT_BYTES;

    const containerName = `cynex-exec-${crypto.randomUUID()}`;
    const hostConfig = buildHardenedHostConfig({
      memoryLimitMb,
      maxProcesses: env.COMPILER_MAX_PROCESSES,
      cpuCores: isMl ? 1.0 : 0.5,
    });

    let container: Docker.Container | null = null;
    const overallStart = Date.now();
    let successMetric = false;

    try {
      container = await this.docker.createContainer({
        Image: image,
        name: containerName,
        User: "10001:10001",
        WorkingDir: "/workspace",
        Env: ["HOME=/workspace", "MPLBACKEND=Agg", "MPLCONFIGDIR=/tmp/matplotlib"],
        Cmd: ["sh", "-c", "sleep 60"],
        NetworkDisabled: true,
        HostConfig: hostConfig,
      });

      await container.start();

      // Transfer source file & normalized stdin via exec stdin stream (compatible with ReadonlyRootfs: true)
      const sourceName = SOURCE_FILENAME[req.language];
      const normalizedStdin = (req.stdin ?? "").replace(/\r\n/g, "\n");
      await this.writeFileInContainer(container, `/workspace/${sourceName}`, req.code);
      await this.writeFileInContainer(container, "/workspace/stdin.txt", normalizedStdin);

      let compileOutput: string | null = null;
      if (req.language === "C" || req.language === "CPP" || req.language === "JAVA") {
        const compileCmd =
          req.language === "C"
            ? ["gcc", "/workspace/main.c", "-O2", "-lm", "-o", "/workspace/app"]
            : req.language === "CPP"
            ? ["g++", "/workspace/main.cpp", "-O2", "-std=c++17", "-o", "/workspace/app"]
            : ["javac", "/workspace/Main.java"];

        const compileRes = await this.runExecInContainer(
          container,
          compileCmd,
          compileTimeoutMs,
          maxOutputBytes
        );

        if (compileRes.timedOut || compileRes.exitCode !== 0) {
          return {
            provider: "docker",
            image,
            status: "COMPILATION_ERROR",
            stdout: "",
            stderr: compileRes.stderr || compileRes.stdout || "Compilation failed",
            compileOutput: compileRes.stderr || compileRes.stdout || "Compilation failed",
            exitCode: compileRes.exitCode,
            timedOut: compileRes.timedOut,
            executionTimeMs: Date.now() - overallStart,
            memoryUsedKb: 0,
          };
        }
        compileOutput = compileRes.stdout || null;
      }

      const runCmd =
        req.language === "C" || req.language === "CPP"
          ? ["sh", "-c", "/workspace/app < /workspace/stdin.txt"]
          : req.language === "JAVA"
          ? ["sh", "-c", `java -Xmx${Math.max(64, memoryLimitMb - 32)}m -cp /workspace Main < /workspace/stdin.txt`]
          : req.language === "PYTHON"
          ? ["sh", "-c", "python3 /workspace/main.py < /workspace/stdin.txt"]
          : ["sh", "-c", "node --max-old-space-size=" + memoryLimitMb + " /workspace/main.js < /workspace/stdin.txt"];

      const runStart = Date.now();
      const runRes = await this.runExecInContainer(container, runCmd, runTimeoutMs, maxOutputBytes);
      const executionTimeMs = Date.now() - runStart;

      // Inspect container for OOMKilled
      let oomKilled = false;
      try {
        const info = await container.inspect();
        oomKilled = Boolean(info.State?.OOMKilled);
      } catch {
        // ignore
      }

      let status: ExecutionStatus = "ACCEPTED";
      if (oomKilled || runRes.exitCode === 137) {
        status = "MEMORY_LIMIT_EXCEEDED";
      } else if (runRes.timedOut) {
        status = "TIME_LIMIT_EXCEEDED";
      } else if (runRes.outputExceeded) {
        status = "OUTPUT_LIMIT_EXCEEDED";
      } else if (runRes.exitCode !== 0) {
        status = "RUNTIME_ERROR";
      } else {
        successMetric = true;
      }

      const artifacts = isMl && status === "ACCEPTED" ? await this.extractPngArtifacts(container) : undefined;

      return {
        provider: "docker",
        image,
        status,
        stdout: runRes.stdout,
        stderr: runRes.stderr,
        compileOutput,
        exitCode: runRes.exitCode,
        timedOut: runRes.timedOut,
        executionTimeMs,
        memoryUsedKb: 0,
        ...(artifacts && artifacts.length > 0 ? { artifacts } : {}),
      };
    } catch (err: any) {
      return {
        provider: "docker",
        image,
        status: "SYSTEM_ERROR",
        stdout: "",
        stderr: err?.message || "Docker execution failed",
        compileOutput: null,
        exitCode: -1,
        timedOut: false,
        executionTimeMs: Date.now() - overallStart,
        memoryUsedKb: 0,
      };
    } finally {
      metricsService.recordExecution(req.language, successMetric, Date.now() - overallStart);
      metricsService.decrementActive();
      if (container) {
        await container.remove({ force: true }).catch(() => {});
      }
    }
  }
}

export const dockerProvider = new DockerExecutionProvider();
