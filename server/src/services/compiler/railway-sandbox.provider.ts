import { Language, SubmissionStatus } from "@prisma/client";
import { Sandbox, type SandboxTemplate } from "railway";
import { logger } from "../../lib/logger";
import type {
  CodeExecutionProvider,
  ExecutionOutcome,
  ExecutionRequest,
  ProviderHealth,
} from "./provider";

const SUPPORTED_LANGUAGES = ["c", "c++", "java", "python", "javascript"];

const SOURCE_FILE: Record<Language, string> = {
  C: "/workspace/main.c",
  CPP: "/workspace/main.cpp",
  JAVA: "/workspace/Main.java",
  PYTHON: "/workspace/main.py",
  JAVASCRIPT: "/workspace/main.js",
};

// Cached built templates per runtime group (reused across sandboxes)
const builtTemplates = new Map<string, SandboxTemplate>();
const templateBuildPromises = new Map<string, Promise<SandboxTemplate | null>>();

// Cached health status (60s TTL) to avoid excessive Railway GraphQL calls
let cachedHealth: { result: ProviderHealth; expiresAt: number } | null = null;
let templateBuildSupported = process.env.RAILWAY_SANDBOX_USE_TEMPLATES === "true";

// Kill switch: untrusted code runs only when explicitly enabled after isolation tests pass.
function executionEnabled(): boolean {
  return process.env.COMPILER_EXECUTION_ENABLED === "true";
}

// Cap concurrent sandboxes to stay inside the plan's resource budget.
const MAX_SANDBOXES = Math.max(1, parseInt(process.env.COMPILER_MAX_CONCURRENT_SANDBOXES || "2", 10));
let activeSandboxes = 0;

function getToken(): string | undefined {
  return process.env.RAILWAY_TOKEN || process.env.RAILWAY_API_TOKEN || undefined;
}

function getTemplateKey(language: Language): string {
  if (language === "PYTHON") return "python-ml";
  if (language === "JAVA") return "java";
  if (language === "JAVASCRIPT") return "node";
  return "gcc";
}

async function getOrBuildTemplate(language: Language): Promise<SandboxTemplate | null> {
  if (!templateBuildSupported || language === "C" || language === "CPP" || language === "JAVASCRIPT") {
    return null;
  }

  const key = getTemplateKey(language);
  const cached = builtTemplates.get(key);
  if (cached) return cached;

  const inflight = templateBuildPromises.get(key);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      let tpl = Sandbox.template().workdir("/workspace");
      if (key === "python-ml") {
        tpl = tpl.withPackages(
          "python3",
          "python3-numpy",
          "python3-pandas",
          "python3-sklearn",
          "python3-matplotlib"
        );
      } else if (key === "java") {
        tpl = tpl.withPackages("openjdk-21-jdk-headless");
      }

      const built = await tpl.build({
        token: getToken(),
        authType: "project-token",
        environmentId: process.env.RAILWAY_ENVIRONMENT_ID || undefined,
      });
      builtTemplates.set(key, built);
      return built;
    } catch (err: any) {
      logger.warn("[RailwaySandbox] Template build unavailable, falling back to runtime provisioning", {
        key,
        error: err?.message,
      });
      templateBuildSupported = false;
      return null;
    }
  })().finally(() => {
    templateBuildPromises.delete(key);
  });

  templateBuildPromises.set(key, promise);
  return promise;
}

async function ensureRuntimeProvisioned(
  sandbox: Sandbox,
  language: Language,
  code: string
): Promise<void> {
  if (language === "JAVA") {
    await sandbox.exec(
      "command -v javac >/dev/null 2>&1 || (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends openjdk-21-jdk-headless >/dev/null)",
      { timeoutSec: 120, ephemeral: true }
    );
  } else if (language === "JAVASCRIPT") {
    await sandbox.exec(
      "command -v /usr/bin/node >/dev/null 2>&1 || (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends nodejs >/dev/null)",
      { timeoutSec: 120, ephemeral: true }
    );
  } else if (language === "PYTHON" && /\b(numpy|pandas|sklearn|matplotlib)\b/.test(code)) {
    await sandbox.exec(
      "/usr/bin/python3 -c 'import numpy,pandas,sklearn,matplotlib' 2>/dev/null || (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends python3-numpy python3-pandas python3-sklearn python3-matplotlib >/dev/null)",
      { timeoutSec: 120, ephemeral: true }
    );
  }
}

export class RailwaySandboxProvider implements CodeExecutionProvider {
  readonly name = "railway-sandbox" as const;

  isConfigured(): boolean {
    return Boolean(process.env.RAILWAY_TOKEN || (process.env.RAILWAY_API_TOKEN && process.env.RAILWAY_ENVIRONMENT_ID));
  }

  async healthCheck(): Promise<ProviderHealth> {
    if (!this.isConfigured()) {
      return {
        healthy: false,
        provider: this.name,
        configured: false,
        languages: [],
        message: "RAILWAY_TOKEN not configured. Set RAILWAY_TOKEN in server/.env.",
      };
    }

    if (cachedHealth && cachedHealth.expiresAt > Date.now()) {
      return cachedHealth.result;
    }

    try {
      await Sandbox.list({
        token: getToken(),
authType: "project-token",
        environmentId: process.env.RAILWAY_ENVIRONMENT_ID || undefined,
        first: 1,
      });
      const result: ProviderHealth = {
        healthy: true,
        provider: this.name,
        configured: true,
        languages: SUPPORTED_LANGUAGES,
        message: "Railway Sandboxes connected",
      };
      cachedHealth = { result, expiresAt: Date.now() + 60_000 };
      return result;
    } catch (err: any) {
      const result: ProviderHealth = {
        healthy: false,
        provider: this.name,
        configured: true,
        languages: [],
        message: err?.message || "Railway Sandbox API unreachable",
      };
      cachedHealth = { result, expiresAt: Date.now() + 15_000 };
      return result;
    }
  }

  async execute(req: ExecutionRequest): Promise<ExecutionOutcome> {
    if (!this.isConfigured()) {
      throw new Error("Railway Sandbox provider is not configured (missing RAILWAY_TOKEN).");
    }

    if (!executionEnabled()) {
      throw new Error("Code execution is disabled (COMPILER_EXECUTION_ENABLED is not true).");
    }
    if (activeSandboxes >= MAX_SANDBOXES) {
      throw new Error("Compiler is busy, please retry shortly.");
    }
    activeSandboxes++;
    try {
      return await this.executeInSandbox(req);
    } finally {
      activeSandboxes--;
    }
  }

  private async executeInSandbox(req: ExecutionRequest): Promise<ExecutionOutcome> {
    const timeoutSec = Math.max(1, Math.min(15, Math.ceil((req.timeoutMs || 5000) / 1000)));
    const memKb = (req.memoryLimitMb || 256) * 1024;
    const template = await getOrBuildTemplate(req.language);

    const sandboxOpts = {
      token: getToken(),
      authType: "project-token" as const,
      environmentId: process.env.RAILWAY_ENVIRONMENT_ID || undefined,
      networkIsolation: "ISOLATED" as const,
      idleTimeoutMinutes: 2,
      resources: { cpu: 0.5, memoryGB: 0.5 },
    };

    // Create isolated sandbox with private networking disabled and bounded resources
    const sandbox = template
      ? await Sandbox.create(template, sandboxOpts)
      : await Sandbox.create(sandboxOpts);

    const startTime = Date.now();
    try {
      await ensureRuntimeProvisioned(sandbox, req.language, req.code);
      await sandbox.exec("mkdir -p /workspace", { ephemeral: true });
      const sourcePath = SOURCE_FILE[req.language];
      // Write source code and stdin via sandbox file API (no shell interpolation)
      await sandbox.files.write(sourcePath, req.code);
      await sandbox.files.write("/workspace/stdin.txt", req.stdin || "");

      let compileOutput: string | null = null;
      if (req.language === "C" || req.language === "CPP" || req.language === "JAVA") {
        const compileCmd =
          req.language === "C"
            ? "gcc /workspace/main.c -O2 -lm -o /workspace/app"
            : req.language === "CPP"
            ? "g++ /workspace/main.cpp -O2 -std=c++17 -o /workspace/app"
            : "javac /workspace/Main.java";

        const compileRes = await sandbox.exec(compileCmd, {
          cwd: "/workspace",
          timeoutSec: 10,
          maxOutputBytes: 65536,
          ephemeral: true,
        });

        if (compileRes.timedOut || compileRes.exitCode !== 0) {
          return {
            provider: this.name,
            status: SubmissionStatus.COMPILATION_ERROR,
            stdout: "",
            stderr: compileRes.stderr || compileRes.stdout || "Compilation failed",
            compileOutput: compileRes.stderr || compileRes.stdout || "Compilation failed",
            exitCode: compileRes.exitCode,
            timedOut: compileRes.timedOut,
            executionTimeMs: Date.now() - startTime,
            memoryUsedKb: 0,
          };
        }
        compileOutput = compileRes.stdout || null;
      }

      // Execute with clean minimal env, ulimit memory/process caps, and stdin redirection
      const cleanEnv = "env -i PATH=/root/.local/share/mise/shims:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/workspace";
      const runCmd =
        req.language === "C" || req.language === "CPP"
          ? `sh -c "ulimit -v ${memKb} -u 64 2>/dev/null || true; ${cleanEnv} /workspace/app < /workspace/stdin.txt"`
          : req.language === "JAVA"
          ? `sh -c "ulimit -u 64 2>/dev/null || true; ${cleanEnv} java -Xmx${req.memoryLimitMb || 256}m -cp /workspace Main < /workspace/stdin.txt"`
          : req.language === "PYTHON"
          ? `sh -c "ulimit -v ${memKb} -u 64 2>/dev/null || true; ${cleanEnv} /usr/bin/python3 /workspace/main.py < /workspace/stdin.txt"`
          : `sh -c "ulimit -u 64 2>/dev/null || true; ${cleanEnv} /usr/bin/node --max-old-space-size=${req.memoryLimitMb || 256} /workspace/main.js < /workspace/stdin.txt"`;

      const runStart = Date.now();
      const runRes = await sandbox.exec(runCmd, {
        cwd: "/workspace",
        timeoutSec,
        maxOutputBytes: 65536,
        ephemeral: true,
      });
      const executionTimeMs = Date.now() - runStart;

      let status: SubmissionStatus = SubmissionStatus.ACCEPTED;
      if (runRes.timedOut) {
        status = SubmissionStatus.TIME_LIMIT_EXCEEDED;
      } else if (runRes.exitCode !== 0) {
        status = SubmissionStatus.RUNTIME_ERROR;
      }

      return {
        provider: this.name,
        status,
        stdout: runRes.stdout || "",
        stderr: runRes.stderr || "",
        compileOutput,
        exitCode: runRes.exitCode,
        timedOut: runRes.timedOut,
        executionTimeMs,
        memoryUsedKb: 0,
      };
    } catch (err: any) {
      logger.error("[RailwaySandbox] Execution error", { error: err?.message });
      return {
        provider: this.name,
        status: SubmissionStatus.SYSTEM_ERROR,
        stdout: "",
        stderr: err?.message || "Sandbox execution failed",
        compileOutput: null,
        exitCode: -1,
        timedOut: false,
        executionTimeMs: Date.now() - startTime,
        memoryUsedKb: 0,
      };
    } finally {
      // Guaranteed cleanup for successful, failed, and timed-out executions
      await sandbox.destroy().catch((destroyErr) => {
        logger.warn("[RailwaySandbox] Failed to destroy sandbox", {
          sandboxId: sandbox.id,
          error: destroyErr?.message,
        });
      });
    }
  }
}

export const railwaySandbox = new RailwaySandboxProvider();
