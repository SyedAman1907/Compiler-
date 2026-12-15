import { SubmissionStatus } from "@prisma/client";
import { railwaySandbox } from "./railway-sandbox.provider";
import { piston } from "./piston.service";
import type {
  CodeExecutionProvider,
  ExecutionOutcome,
  ExecutionRequest,
  ProviderHealth,
} from "./provider";

function normalizeOutput(s: string | null | undefined): string {
  return (s || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

const pistonAdapter: CodeExecutionProvider = {
  name: "piston",
  isConfigured: () => piston.isConfigured(),
  async healthCheck(): Promise<ProviderHealth> {
    const h = await piston.healthCheck();
    return {
      healthy: h.online,
      provider: "piston",
      configured: piston.isConfigured(),
      languages: h.languages || [],
      message: h.error,
    };
  },
  async execute(req: ExecutionRequest): Promise<ExecutionOutcome> {
    const res = await piston.execute(
      req.language as any,
      req.code,
      req.stdin || "",
      undefined,
      {
        runTimeoutMs: req.timeoutMs || 5000,
        compileTimeoutMs: 10000,
        memoryLimitMb: req.memoryLimitMb || 256,
      }
    );

    return {
      provider: "piston",
      status: res.status as SubmissionStatus,
      stdout: normalizeOutput(res.stdout),
      stderr: res.stderr || "",
      compileOutput: res.compileOutput || null,
      exitCode: res.accepted ? 0 : 1,
      timedOut: res.status === "TIME_LIMIT_EXCEEDED",
      executionTimeMs: res.executionTime || 0,
      memoryUsedKb: res.memoryUsed || 0,
    };
  },
};

export function getExecutionProvider(): CodeExecutionProvider {
  const preferred = (process.env.COMPILER_PROVIDER || "").toLowerCase();
  if (preferred === "piston" && pistonAdapter.isConfigured()) {
    return pistonAdapter;
  }
  if (railwaySandbox.isConfigured()) {
    return railwaySandbox;
  }
  if (pistonAdapter.isConfigured()) {
    return pistonAdapter;
  }
  return railwaySandbox;
}
