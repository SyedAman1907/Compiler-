import { SubmissionStatus } from "@prisma/client";
import { ApiError } from "../../middleware/error";
import type {
  CodeExecutionProvider,
  ExecutionOutcome,
  ExecutionRequest,
  ProviderHealth,
} from "./provider";

const SUPPORTED_LANGUAGES = ["c", "c++", "java", "python", "javascript"];

function getEngineUrl(): string {
  return (process.env.COMPILER_ENGINE_URL || "http://localhost:4000").replace(/\/$/, "");
}

function getApiKey(): string {
  return process.env.COMPILER_ENGINE_API_KEY || "";
}

function isKillSwitchEnabled(): boolean {
  return process.env.COMPILER_EXECUTION_ENABLED === "true";
}

export class DockerExecutionProviderProxy {} // unused marker
class DockerHealthCache {
  static inFlight: Promise<ProviderHealth> | null = null;
  static cachedAt = 0;
  static cachedValue: ProviderHealth | null = null;
  static lastHealthyAt = 0;
  static lastHealthyValue: ProviderHealth | null = null;
  static consecutiveFailures = 0;
  static circuitOpenUntil = 0;
}

export class DockerCompilerProvider implements CodeExecutionProvider {
  readonly name = "docker" as const;

  isConfigured(): boolean {
    return Boolean(getEngineUrl() && getApiKey());
  }

  async healthCheck(): Promise<ProviderHealth> {
    const now = Date.now();
    if (DockerHealthCache.cachedValue && now - DockerHealthCache.cachedAt < 5000) {
      return DockerHealthCache.cachedValue;
    }
    if (DockerHealthCache.circuitOpenUntil > now && DockerHealthCache.cachedValue) {
      return DockerHealthCache.cachedValue;
    }
    if (DockerHealthCache.inFlight) {
      return DockerHealthCache.inFlight;
    }
    DockerHealthCache.inFlight = this.performHealthCheckWithRetry().finally(() => {
      DockerHealthCache.inFlight = null;
    });
    const res = await DockerHealthCache.inFlight;
    DockerHealthCache.cachedValue = res;
    DockerHealthCache.cachedAt = Date.now();
    return res;
  }

  private async performHealthCheckWithRetry(): Promise<ProviderHealth> {
    let lastRes = await this.performHealthCheck();
    if (!lastRes.healthy && lastRes.configured) {
      await new Promise((r) => setTimeout(r, 250));
      lastRes = await this.performHealthCheck();
    }

    if (lastRes.healthy) {
      DockerHealthCache.consecutiveFailures = 0;
      DockerHealthCache.circuitOpenUntil = 0;
      DockerHealthCache.lastHealthyAt = Date.now();
      DockerHealthCache.lastHealthyValue = lastRes;
      return lastRes;
    }

    DockerHealthCache.consecutiveFailures += 1;
    // Do not flap immediately to Offline on a single transient failure within 30s of healthy check
    if (
      DockerHealthCache.consecutiveFailures < 2 &&
      DockerHealthCache.lastHealthyValue &&
      Date.now() - DockerHealthCache.lastHealthyAt < 30_000
    ) {
      return {
        ...DockerHealthCache.lastHealthyValue,
        statusLabel: "Reconnecting",
        message: "Verifying compiler engine connection...",
      };
    }

    if (DockerHealthCache.consecutiveFailures >= 3) {
      DockerHealthCache.circuitOpenUntil = Date.now() + 12_000;
    }
    return lastRes;
  }

  private async performHealthCheck(): Promise<ProviderHealth> {
    if (!this.isConfigured()) {
      return {
        healthy: false,
        provider: this.name,
        configured: false,
        languages: [],
        message: "COMPILER_ENGINE_URL or COMPILER_ENGINE_API_KEY is not configured.",
        dockerConnected: false,
        availableImages: [],
        executionEnabled: false,
      };
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(`${getEngineUrl()}/health`, {
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (!res.ok) {
        return {
          healthy: false,
          provider: this.name,
          configured: true,
          languages: [],
          message: `Compiler engine health check failed (${res.status})`,
          dockerConnected: false,
          availableImages: [],
          executionEnabled: false,
        };
      }

      const json = (await res.json()) as { data?: any };
      const data = json?.data || {};
      const engineHealthy = Boolean(
        data.healthy &&
          data.dockerConnected &&
          ((typeof data.availableImagesCount === "number" && data.availableImagesCount > 0) ||
            (Array.isArray(data.availableImages) && data.availableImages.length > 0))
      );
      const envEnabled = isKillSwitchEnabled();
      const paused = Boolean(data.paused);
      const activeContainers = Number(data.activeContainers ?? 0);
      const maxConcurrentContainers = Number(data.maxConcurrentContainers ?? 2);
      const executionEnabled = Boolean(data.executionEnabled && envEnabled && !paused);

      let statusLabel = "Compiler Offline";
      let message = data.error || "Docker daemon or runtime images unavailable";
      if (engineHealthy) {
        if (!envEnabled) {
          statusLabel = "Compiler Disabled";
          message = "Compiler execution is disabled by configuration.";
        } else if (paused) {
          statusLabel = "Compiler Paused";
          message = "Compiler execution is temporarily paused by administrator.";
        } else if (activeContainers >= maxConcurrentContainers) {
          statusLabel = "Compiler Busy";
          message = `All ${maxConcurrentContainers} execution containers are currently busy.`;
        } else {
          statusLabel = "Docker Compiler Online";
          message = "Docker compiler engine connected";
        }
      }

      return {
        healthy: engineHealthy,
        provider: this.name,
        configured: true,
        languages: engineHealthy ? SUPPORTED_LANGUAGES : [],
        dockerConnected: Boolean(data.dockerConnected),
        availableImages: Array.isArray(data.availableImages) ? data.availableImages : [],
        executionEnabled,
        paused,
        activeContainers,
        maxConcurrentContainers,
        statusLabel,
        message,
      };
    } catch (err: any) {
      return {
        healthy: false,
        provider: this.name,
        configured: true,
        languages: [],
        dockerConnected: false,
        availableImages: [],
        executionEnabled: false,
        message: err?.message || "Docker compiler engine unreachable",
      };
    }
  }

  async execute(req: ExecutionRequest): Promise<ExecutionOutcome> {
    if (!this.isConfigured()) {
      throw new ApiError("Compiler execution is temporarily unavailable. Please try again later.", 503);
    }
    if (!isKillSwitchEnabled()) {
      throw new ApiError("Compiler execution is temporarily unavailable. Please try again later.", 503);
    }

    const res = await fetch(`${getEngineUrl()}/execute`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-compiler-api-key": getApiKey(),
      },
      body: JSON.stringify(req),
    });

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new ApiError("Compiler execution is temporarily unavailable. Please try again later.", 503);
    }

    const rawText = await res.text();
    let json: { success?: boolean; data?: any; error?: string } | null = null;
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }
    if (!res.ok || !json?.success || !json?.data) {
      return {
        provider: this.name,
        status: SubmissionStatus.SYSTEM_ERROR,
        stdout: "",
        stderr: json?.error || `Compiler engine error (${res.status})`,
        compileOutput: null,
        exitCode: -1,
        timedOut: false,
        executionTimeMs: 0,
        memoryUsedKb: 0,
      };
    }

    const d = json.data;
    const statusMap: Record<string, SubmissionStatus> = {
      ACCEPTED: SubmissionStatus.ACCEPTED,
      WRONG_ANSWER: SubmissionStatus.WRONG_ANSWER,
      COMPILATION_ERROR: SubmissionStatus.COMPILATION_ERROR,
      RUNTIME_ERROR: SubmissionStatus.RUNTIME_ERROR,
      TIME_LIMIT_EXCEEDED: SubmissionStatus.TIME_LIMIT_EXCEEDED,
      MEMORY_LIMIT_EXCEEDED: SubmissionStatus.MEMORY_LIMIT_EXCEEDED,
      OUTPUT_LIMIT_EXCEEDED: SubmissionStatus.RUNTIME_ERROR,
      SYSTEM_ERROR: SubmissionStatus.SYSTEM_ERROR,
    };

    return {
      provider: this.name,
      image: d.image,
      status: statusMap[d.status] || SubmissionStatus.SYSTEM_ERROR,
      stdout: d.stdout || "",
      stderr: d.stderr || "",
      compileOutput: d.compileOutput || null,
      exitCode: d.exitCode ?? null,
      timedOut: Boolean(d.timedOut),
      executionTimeMs: Number(d.executionTimeMs || 0),
      memoryUsedKb: Number(d.memoryUsedKb || 0),
      artifacts: Array.isArray(d.artifacts) ? d.artifacts : undefined,
    };
  }

  async getMetrics(): Promise<any> {
    if (!this.isConfigured()) return null;
    const res = await fetch(`${getEngineUrl()}/metrics`, {
      headers: { "x-compiler-api-key": getApiKey() },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: any };
    return json?.data || null;
  }

  async setPaused(paused: boolean): Promise<any> {
    if (!this.isConfigured()) throw new Error("Docker compiler engine is not configured.");
    const res = await fetch(`${getEngineUrl()}/${paused ? "pause" : "resume"}`, {
      method: "POST",
      headers: { "x-compiler-api-key": getApiKey() },
    });
    const json = (await res.json()) as { data?: any };
    return json?.data || null;
  }
}

export const dockerCompiler = new DockerCompilerProvider();
