/**
 * CYNEX CodeArena - Piston Compiler Types
 *
 * Type definitions for the Piston compiler integration.
 * Piston source code is NOT modified - these types describe the integration layer.
 */

import { SubmissionStatus, Language } from "@prisma/client";

// =============================================================================
// Piston Runtime Types
// =============================================================================

export interface CompilerRuntime {
  language: string;
  version: string;
  aliases: string[];
}

export type CompilerLanguage =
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

// =============================================================================
// Piston Execute Request/Response Types
// =============================================================================

export interface PistonExecuteRequest {
  language: string;
  version: string;
  files: Array<{
    name?: string;
    content: string;
    encoding?: "base64" | "hex" | "utf8";
  }>;
  stdin?: string;
  args?: string[];
  compile_timeout?: number;
  run_timeout?: number;
  compile_cpu_time?: number;
  run_cpu_time?: number;
  compile_memory_limit?: number;
  run_memory_limit?: number;
}

export interface PistonStageResult {
  stdout: string;
  stderr: string;
  output: string;
  code: number | null;
  signal: string | null;
  message: string | null;
  status: string | null;
  cpu_time: number;
  wall_time: number;
  memory: number;
}

export interface PistonExecuteResponse {
  language: string;
  version: string;
  compile?: PistonStageResult;
  run: PistonStageResult;
}

// =============================================================================
// CYNEX Compiler Execution Result Types
// =============================================================================

export interface CompilerExecutionResult {
  status:
    | "ACCEPTED"
    | "WRONG_ANSWER"
    | "COMPILATION_ERROR"
    | "RUNTIME_ERROR"
    | "TIME_LIMIT_EXCEEDED"
    | "MEMORY_LIMIT_EXCEEDED"
    | "SYSTEM_ERROR";
  stdout: string;
  stderr: string;
  compileOutput: string | null;
  executionTime: number;
  memoryUsed: number | null;
  exitCode: number | null;
  signal: string | null;
  timeout: boolean;
  accepted: boolean;
  wrongAnswer: boolean;
  internalError: boolean;
  raw: PistonExecuteResponse;
}

// =============================================================================
// Test Case Result Types
// =============================================================================

export interface TestCaseResult {
  testCaseId: string;
  testCaseNumber: number;
  passed: boolean;
  status:
    | "ACCEPTED"
    | "WRONG_ANSWER"
    | "COMPILATION_ERROR"
    | "RUNTIME_ERROR"
    | "TIME_LIMIT_EXCEEDED"
    | "MEMORY_LIMIT_EXCEEDED"
    | "SYSTEM_ERROR";
  executionTime: number;
  memoryUsed: number | null;
  output: string | null;
  error: string | null;
  expectedOutput: string | null;
  actualOutput: string | null;
}

// =============================================================================
// Test Case Execution Input (for batch evaluation)
// =============================================================================

export interface TestCaseExecutionInput {
  language: CompilerLanguage;
  code: string;
  stdin: string;
  expectedOutput: string;
  scoreWeight: number;
  timeLimitMs: number;
  memoryLimitMb: number;
}

// =============================================================================
// Submission Processing Result Types
// =============================================================================

export interface SubmissionProcessingResult {
  status: SubmissionStatus;
  results: TestCaseResult[];
  score: number;
  maxScore: number;
}
