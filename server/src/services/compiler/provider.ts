import { Language, SubmissionStatus } from "@prisma/client";

export interface ExecutionRequest {
  language: Language;
  code: string;
  stdin?: string;
  timeoutMs?: number;
  memoryLimitMb?: number;
}

export interface ExecutionOutcome {
  provider: "railway-sandbox" | "piston";
  status: SubmissionStatus;
  stdout: string;
  stderr: string;
  compileOutput: string | null;
  exitCode: number | null;
  timedOut: boolean;
  executionTimeMs: number;
  memoryUsedKb: number;
}

export interface ProviderHealth {
  healthy: boolean;
  provider: "railway-sandbox" | "piston";
  configured: boolean;
  languages: string[];
  message?: string;
}

export interface CodeExecutionProvider {
  readonly name: "railway-sandbox" | "piston";
  isConfigured(): boolean;
  healthCheck(): Promise<ProviderHealth>;
  execute(req: ExecutionRequest): Promise<ExecutionOutcome>;
}
