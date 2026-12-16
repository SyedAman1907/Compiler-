import { Language, SubmissionStatus } from "@prisma/client";

export interface ExecutionRequest {
  language: Language;
  code: string;
  stdin?: string;
  timeoutMs?: number;
  memoryLimitMb?: number;
}

export interface ExecutionArtifact {
  filename: string;
  mimeType: string;
  base64: string;
}

export interface ExecutionOutcome {
  provider: "docker";
  image?: string;
  status: SubmissionStatus;
  stdout: string;
  stderr: string;
  compileOutput: string | null;
  exitCode: number | null;
  timedOut: boolean;
  executionTimeMs: number;
  memoryUsedKb: number;
  artifacts?: ExecutionArtifact[];
}

export interface ProviderHealth {
  healthy: boolean;
  provider: "docker";
  configured: boolean;
  languages: string[];
  message?: string;
  dockerConnected?: boolean;
  availableImages?: string[];
  executionEnabled?: boolean;
  paused?: boolean;
  activeContainers?: number;
  maxConcurrentContainers?: number;
  statusLabel?: string;
}

export interface CodeExecutionProvider {
  readonly name: "docker";
  isConfigured(): boolean;
  healthCheck(): Promise<ProviderHealth>;
  execute(req: ExecutionRequest): Promise<ExecutionOutcome>;
}
