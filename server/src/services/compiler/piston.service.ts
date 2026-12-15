/**
 * CYNEX CodeArena - Piston Compiler Service
 *
 * Thin integration layer over the Piston execution engine. Piston source code
 * is NOT modified; this service translates CYNEX requests into Piston API calls
 * and maps Piston responses back to CYNEX submission statuses.
 *
 * Security: All execution happens inside Piston's Isolate sandbox in a Docker
 * container. This service only makes HTTP requests to the Piston API; it never
 * executes code itself. Database credentials, Redis credentials, and JWT secrets
 * are never sent to Piston.
 *
 * License: MIT (https://github.com/engineer-man/piston/blob/master/license)
 */

import axios, { AxiosInstance } from "axios";
import { env } from "../../config/env";
import {
  CompilerExecutionResult,
  CompilerRuntime,
  PistonExecuteRequest,
  PistonExecuteResponse,
  TestCaseResult,
} from "./types";
import {
  CYNEX_TO_PISTON_LANGUAGE,
  LANGUAGE_FILE_EXTENSION,
  LANGUAGE_MAIN_FILE,
  pistonStatusToSubmissionStatus,
  selectVersion,
} from "./language-map";

export class PistonService {
  private client: AxiosInstance;
  private baseUrl: string;
  private config: {
    timeoutMs: number;
    maxSourceBytes: number;
    defaultRunTimeoutMs: number;
    defaultCompileTimeoutMs: number;
    defaultMemoryLimitMb: number;
  };

  private runtimesCache: CompilerRuntime[] | null = null;
  private runtimesCacheExpiry: number = 0;
  private readonly RUNTIME_CACHE_TTL_MS = 60000;

  constructor() {
    this.baseUrl = env.PISTON_API_URL?.replace(/\/$/, "") || "";
    this.config = {
      timeoutMs: env.COMPILER_TIMEOUT_MS ?? 20000,
      maxSourceBytes: env.COMPILER_MAX_SOURCE_BYTES ?? 65536,
      defaultRunTimeoutMs: env.COMPILER_RUN_TIMEOUT_MS ?? 3000,
      defaultCompileTimeoutMs: env.COMPILER_COMPILE_TIMEOUT_MS ?? 10000,
      defaultMemoryLimitMb: env.COMPILER_MEMORY_LIMIT_MB ?? 256,
    };

    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: this.config.timeoutMs,
      headers: { "Content-Type": "application/json" },
    });

    this.client.interceptors.response.use(
      (res) => res,
      (err) => {
        if (err.code === "ECONNREFUSED") {
          throw new Error(
            "Piston compiler service is unreachable. Ensure Piston is running and PISTON_API_URL is correct."
          );
        }
        if (err.response) {
          const msg = err.response.data?.message || err.response.statusText;
          throw new Error(`Piston API error (${err.response.status}): ${msg}`);
        }
        throw new Error(`Piston request failed: ${err.message}`);
      }
    );
  }

  isConfigured(): boolean {
    return Boolean(this.baseUrl);
  }

  getConfig() {
    return this.config;
  }

  async getRuntimes(forceRefresh: boolean = false): Promise<CompilerRuntime[]> {
    const now = Date.now();
    if (!forceRefresh && this.runtimesCache && now < this.runtimesCacheExpiry) {
      return this.runtimesCache;
    }
    try {
      const response = await this.client.get<CompilerRuntime[]>("/api/v2/runtimes");
      this.runtimesCache = response.data;
      this.runtimesCacheExpiry = now + this.RUNTIME_CACHE_TTL_MS;
      return this.runtimesCache;
    } catch (err) {
      if (this.runtimesCache) return this.runtimesCache;
      throw err;
    }
  }

  async healthCheck(): Promise<{ online: boolean; languages: string[]; error?: string }> {
    try {
      const runtimes = await this.getRuntimes(true);
      return { online: true, languages: runtimes.map((rt) => rt.language) };
    } catch (err) {
      return {
        online: false,
        languages: [],
        error: err instanceof Error ? err.message : "Unknown error",
      };
    }
  }

  async execute(
    language: string,
    code: string,
    stdin: string = "",
    requestedVersion?: string,
    overrides?: {
      runTimeoutMs?: number;
      compileTimeoutMs?: number;
      memoryLimitMb?: number;
    }
  ): Promise<CompilerExecutionResult> {
    const sourceBytes = Buffer.byteLength(code, "utf8");
    if (sourceBytes > this.config.maxSourceBytes) {
      throw new Error(`Source code exceeds maximum size of ${this.config.maxSourceBytes} bytes`);
    }

    const runtimes = await this.getRuntimes();
    const pistonLang = CYNEX_TO_PISTON_LANGUAGE[language as keyof typeof CYNEX_TO_PISTON_LANGUAGE];
    if (!pistonLang) {
      throw new Error(`Unsupported language: ${language}`);
    }

    const version = selectVersion(language as any, runtimes, requestedVersion);
    const limits = {
      runTimeoutMs: overrides?.runTimeoutMs ?? this.config.defaultRunTimeoutMs,
      compileTimeoutMs: overrides?.compileTimeoutMs ?? this.config.defaultCompileTimeoutMs,
      memoryLimitMb: overrides?.memoryLimitMb ?? this.config.defaultMemoryLimitMb,
    };

    const fileName = LANGUAGE_MAIN_FILE[language as keyof typeof LANGUAGE_MAIN_FILE] || "main";
    const request: PistonExecuteRequest = {
      language: pistonLang,
      version,
      files: [{ name: fileName, content: code, encoding: "utf8" }],
      stdin,
      args: [],
      compile_timeout: limits.compileTimeoutMs,
      run_timeout: limits.runTimeoutMs,
      compile_cpu_time: limits.compileTimeoutMs,
      run_cpu_time: limits.runTimeoutMs,
      compile_memory_limit: limits.memoryLimitMb * 1024 * 1024,
      run_memory_limit: limits.memoryLimitMb * 1024 * 1024,
    };

    const response = await this.client.post<PistonExecuteResponse>("/api/v2/execute", request);
    return this.mapPistonResult(response.data, language as any);
  }

  private mapPistonResult(
    response: PistonExecuteResponse,
    language: string
  ): CompilerExecutionResult {
    const run = response.run;
    const compile = response.compile;

    const hasCompileError = Boolean(compile && (compile.status !== null || compile.code !== 0));
    const status = pistonStatusToSubmissionStatus(run.status, hasCompileError);

    const stdout = run.stdout || "";
    const stderr = run.stderr || "";
    const compileOutput = compile ? (compile.stderr || compile.stdout || null) : null;

    const executionTime = run.wall_time || 0;
    const memoryUsed = run.memory ? Math.floor(run.memory / 1024) : null;

    return {
      status,
      stdout,
      stderr,
      compileOutput,
      executionTime,
      memoryUsed,
      exitCode: run.code,
      signal: run.signal,
      timeout: run.status === "TO",
      accepted: status === "ACCEPTED",
      wrongAnswer: status === "WRONG_ANSWER",
      internalError: status === "SYSTEM_ERROR",
      raw: response,
    };
  }
}

// Singleton instance
export const piston = new PistonService();

export function getPistonService(): PistonService {
  return piston;
}

export type { PistonExecuteRequest };
