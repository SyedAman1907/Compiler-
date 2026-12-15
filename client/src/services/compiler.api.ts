/**
 * CYNEX CodeArena - Compiler API Client
 *
 * Client-side API calls to the CYNEX compiler endpoints backed by Piston.
 * All execution happens in Piston's Isolate sandbox - never in the browser.
 */

import { api } from "./api";

export interface CompilerRunRequest {
  problemId: string;
  language: string;
  code: string;
  stdin?: string;
  version?: string;
}

export interface CompilerRunResponse {
  status: string;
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
  language: string;
}

export interface CompilerSubmitRequest {
  problemId: string;
  language: string;
  code: string;
  stdin?: string;
  contestId?: string;
  version?: string;
}

export interface CompilerSubmitResponse {
  submissionId: string;
  status: string;
  queued: boolean;
  jobId: string | null;
}

export interface CompilerSubmission {
  id: string;
  userId: string;
  problemId: string;
  contestId: string | null;
  language: string;
  code: string;
  status: string;
  score: number;
  totalTestCases: number;
  passedTestCases: number;
  executionTime: number | null;
  memoryUsed: number | null;
  submittedAt: string;
  processedAt: string | null;
  testResults: Array<{
    id: string;
    testCaseId: string;
    passed: boolean;
    status: string;
    executionTime: number | null;
    memoryUsed: number | null;
    output: string | null;
    error: string | null;
    createdAt: string;
  }>;
  problem: { id: string; title: string; slug: string };
}

export interface CompilerLanguageInfo {
  code: string;
  name: string;
  version?: string;
  aliases?: string[];
  enabled: boolean;
  compiled: boolean;
}

export interface CompilerHealthResponse {
  provider: string;
  online: boolean;
  languages: string[];
  error: string | null;
  timestamp: string;
}

export interface CompilerQueueStatus {
  queueDepth: number;
  waiting: number;
  active: number;
  completed24h: number;
  failed24h: number;
  submissionStats: Record<string, number>;
  workerConcurrency: number;
  pistonOnline: boolean;
  timestamp: string;
}

export const compilerApi = {
  /**
   * GET /api/compiler/health
   * Check Piston connectivity and installed runtimes.
   */
  async health(): Promise<CompilerHealthResponse> {
    const res = await api.get("/compiler/health");
    return res.data.data;
  },

  /**
   * GET /api/compiler/languages
   * List enabled programming languages.
   */
  async languages(): Promise<CompilerLanguageInfo[]> {
    const res = await api.get("/compiler/languages");
    const data = res.data.data;
    // If admin response has full language objects, return them
    if (Array.isArray(data.languages)) {
      return data.languages;
    }
    // Otherwise return simplified list
    return data.languages;
  },

  /**
   * POST /api/compiler/run
   * Execute code (dry run, no persistence).
   */
  async run(request: CompilerRunRequest): Promise<CompilerRunResponse> {
    const res = await api.post("/compiler/run", request);
    return res.data.data;
  },

  /**
   * POST /api/compiler/submit
   * Submit code for evaluation against test cases.
   */
  async submit(request: CompilerSubmitRequest): Promise<CompilerSubmitResponse> {
    const res = await api.post("/compiler/submit", request);
    return res.data.data;
  },

  /**
   * GET /api/compiler/submissions/:id
   * Get submission result with test case details.
   */
  async getSubmission(submissionId: string): Promise<CompilerSubmission> {
    const res = await api.get(`/compiler/submissions/${submissionId}`);
    return res.data.data;
  },

  /**
   * GET /api/compiler/queue/status
   * Admin: queue depth, worker status, metrics.
   */
  async queueStatus(): Promise<CompilerQueueStatus> {
    const res = await api.get("/compiler/queue/status");
    return res.data.data;
  },
};

export default compilerApi;
