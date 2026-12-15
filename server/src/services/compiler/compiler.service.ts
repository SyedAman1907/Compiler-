/**
 * Compiler Service - CYNEX CodeArena Integration Layer
 *
 * Orchestrates Piston execution, test case evaluation, mark calculation,
 * and submission management. All code execution is delegated to Piston
 * (Isolate sandbox inside Docker) - never executed inside Express.
 */

import { Prisma, SubmissionStatus, Language } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";
import { logger } from "@/lib/logger";
import {
  getPistonService,
  PistonExecuteRequest,
} from "./piston.service";
import { enqueueSubmissionProcessing } from "@/services/submission.service";

export interface TestCaseResult {
  testCaseId: string;
  passed: boolean;
  status: SubmissionStatus;
  executionTime: number;
  memoryUsed: number;
  output: string | null;
  error: string | null;
  scoreWeight: number;
}

export interface CompileAndRunResult {
  submissionId: string;
  status: SubmissionStatus;
  score: number;
  totalTestCases: number;
  passedTestCases: number;
  executionTime: number;
  memoryUsed: number;
  testResults: TestCaseResult[];
  compileOutput: string | null;
  rawOutput: any;
}

/**
 * Map CYNEX language enum to Piston language identifier.
 */
export function mapLanguageToPiston(language: Language): { language: string; version: string } {
  const mapping: Record<Language, { language: string; version: string }> = {
    C: { language: "c", version: "*" },
    CPP: { language: "c++", version: "*" },
    JAVA: { language: "java", version: "*" },
    PYTHON: { language: "python", version: "*" },
    JAVASCRIPT: { language: "javascript", version: "*" },
  };
  return mapping[language] || { language: "javascript", version: "*" };
}

/**
 * Map Piston execution status to CYNEX SubmissionStatus.
 */
function mapPistonStatusToSubmission(
  run: { status: string | null; code: number | null } | undefined,
  compile: { status: string | null; code: number | null } | undefined
): SubmissionStatus {
  if (compile) {
    if (compile.status === "TO" || compile.status === "XX") {
      return SubmissionStatus.SYSTEM_ERROR;
    }
    if (compile.code !== 0) {
      return SubmissionStatus.COMPILATION_ERROR;
    }
  }

  if (!run) {
    return SubmissionStatus.SYSTEM_ERROR;
  }

  switch (run.status) {
    case null:
      return run.code === 0 ? SubmissionStatus.ACCEPTED : SubmissionStatus.RUNTIME_ERROR;
    case "TO":
      return SubmissionStatus.TIME_LIMIT_EXCEEDED;
    case "RE":
      return SubmissionStatus.RUNTIME_ERROR;
    case "SG":
      return SubmissionStatus.RUNTIME_ERROR;
    case "OL":
    case "EL":
      return SubmissionStatus.SYSTEM_ERROR;
    case "XX":
      return SubmissionStatus.SYSTEM_ERROR;
    default:
      return SubmissionStatus.SYSTEM_ERROR;
  }
}

function getFileExtension(language: Language): string {
  const ext: Record<Language, string> = {
    C: "c",
    CPP: "cpp",
    JAVA: "java",
    PYTHON: "py",
    JAVASCRIPT: "js",
  };
  return ext[language] || "txt";
}

function normalizeOutput(output: string | null): string {
  if (output === null || output === undefined) return "";
  return output.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

/**
 * Execute code against a single test case via Piston.
 */
async function executeTestCase(
  piston: ReturnType<typeof getPistonService>,
  language: Language,
  code: string,
  stdin: string,
  expectedOutput: string,
  problemMaxTimeLimit: number,
  problemMaxMemoryLimit: number
): Promise<{
  status: SubmissionStatus;
  executionTime: number;
  memoryUsed: number;
  output: string | null;
  error: string | null;
  passed: boolean;
  rawResult: any;
}> {
  const { language: pistonLang, version } = mapLanguageToPiston(language);

  const result = await piston.execute(
    pistonLang,
    code,
    stdin,
    version,
    {
      runTimeoutMs: Math.min(problemMaxTimeLimit, piston.getConfig().defaultRunTimeoutMs),
      compileTimeoutMs: Math.min(
        problemMaxTimeLimit,
        piston.getConfig().defaultCompileTimeoutMs
      ),
      memoryLimitMb: problemMaxMemoryLimit,
    }
  );

  const submissionStatus = mapPistonStatusToSubmission(
    { status: result.status, code: result.exitCode },
    result.compileOutput
      ? { status: result.status === "COMPILATION_ERROR" ? "XX" : null, code: result.exitCode }
      : undefined
  );

  const passed =
    submissionStatus === SubmissionStatus.ACCEPTED &&
    normalizeOutput(result.stdout) === normalizeOutput(expectedOutput);

  return {
    status: submissionStatus,
    executionTime: result.executionTime,
    memoryUsed: result.memoryUsed ?? 0,
    output: result.stdout ?? null,
    error: result.stderr ?? result.compileOutput ?? null,
    passed,
    rawResult: result,
  };
}

/**
 * Run code (single execution, no persistence).
 */
export async function runCode(
  piston: ReturnType<typeof getPistonService>,
  problemId: string,
  language: Language,
  code: string,
  stdin?: string
): Promise<CompileAndRunResult> {
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: { id: true, maxTimeLimit: true, maxMemoryLimit: true },
  });
  if (!problem) throw new ApiError("Problem not found", 404);

  const result = await executeTestCase(
    piston,
    language,
    code,
    stdin || "",
    "",
    problem.maxTimeLimit,
    problem.maxMemoryLimit
  );

  return {
    submissionId: "",
    status: result.status,
    score: result.passed ? 100 : 0,
    totalTestCases: 1,
    passedTestCases: result.passed ? 1 : 0,
    executionTime: result.executionTime,
    memoryUsed: result.memoryUsed,
    testResults: [
      {
        testCaseId: "run",
        passed: result.passed,
        status: result.status,
        executionTime: result.executionTime,
        memoryUsed: result.memoryUsed,
        output: result.output,
        error: result.error,
        scoreWeight: 100,
      },
    ],
    compileOutput: result.rawResult.compileOutput ?? null,
    rawOutput: result.rawResult,
  };
}

/**
 * Submit code for full evaluation against all test cases.
 */
export async function submitCode(
  piston: ReturnType<typeof getPistonService>,
  submissionId: string,
  problemId: string,
  language: Language,
  code: string,
  userId: string,
  contestId?: string
): Promise<CompileAndRunResult> {
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: {
      id: true,
      maxTimeLimit: true,
      maxMemoryLimit: true,
      marks: true,
    },
  });
  if (!problem) throw new ApiError("Problem not found", 404);

  const testCases = await prisma.testCase.findMany({
    where: { problemId },
    orderBy: { orderIndex: "asc" },
    select: {
      id: true,
      input: true,
      expectedOutput: true,
      scoreWeight: true,
    },
  });

  if (testCases.length === 0) {
    throw new ApiError("No test cases configured for this problem", 400);
  }

  const testResults: TestCaseResult[] = [];
  let passed = 0;
  let totalScore = 0;
  let maxTime = 0;
  let maxMemory = 0;
  let finalStatus: SubmissionStatus = SubmissionStatus.WRONG_ANSWER;
  let compileOutput: string | null = null;
  let rawResult: any = null;

  for (const tc of testCases) {
    const result = await executeTestCase(
      piston,
      language,
      code,
      tc.input,
      tc.expectedOutput,
      problem.maxTimeLimit,
      problem.maxMemoryLimit
    );

    testResults.push({
      testCaseId: tc.id,
      passed: result.passed,
      status: result.status,
      executionTime: result.executionTime,
      memoryUsed: result.memoryUsed,
      output: result.output,
      error: result.error,
      scoreWeight: tc.scoreWeight,
    });

    if (result.passed) {
      passed++;
      totalScore += tc.scoreWeight;
    }

    if (result.executionTime > maxTime) maxTime = result.executionTime;
    if (result.memoryUsed > maxMemory) maxMemory = result.memoryUsed;

    if (result.status === SubmissionStatus.SYSTEM_ERROR) {
      finalStatus = SubmissionStatus.SYSTEM_ERROR;
    } else if (
      result.status === SubmissionStatus.TIME_LIMIT_EXCEEDED &&
      finalStatus !== SubmissionStatus.SYSTEM_ERROR
    ) {
      finalStatus = SubmissionStatus.TIME_LIMIT_EXCEEDED;
    } else if (
      result.status === SubmissionStatus.MEMORY_LIMIT_EXCEEDED &&
      finalStatus !== SubmissionStatus.SYSTEM_ERROR &&
      finalStatus !== SubmissionStatus.TIME_LIMIT_EXCEEDED
    ) {
      finalStatus = SubmissionStatus.MEMORY_LIMIT_EXCEEDED as SubmissionStatus;
    } else if (
      result.status === SubmissionStatus.COMPILATION_ERROR &&
      finalStatus === SubmissionStatus.WRONG_ANSWER
    ) {
      finalStatus = SubmissionStatus.COMPILATION_ERROR;
    }

    rawResult = result.rawResult;
    if (result.rawResult.compileOutput) {
      compileOutput = result.rawResult.compileOutput;
    }
  }

  const allPassed = passed === testCases.length;
  if (allPassed && finalStatus === SubmissionStatus.WRONG_ANSWER) {
    finalStatus = SubmissionStatus.ACCEPTED;
  }

  const score = allPassed ? problem.marks : 0;

  return {
    submissionId,
    status: finalStatus,
    score,
    totalTestCases: testCases.length,
    passedTestCases: passed,
    executionTime: maxTime,
    memoryUsed: maxMemory,
    testResults,
    compileOutput,
    rawOutput: rawResult,
  };
}

/**
 * Persist submission results to database.
 */
export async function persistSubmissionResult(
  submissionId: string,
  result: CompileAndRunResult,
  testResults: TestCaseResult[]
): Promise<void> {
  await prisma.submission.update({
    where: { id: submissionId },
    data: {
      status: result.status,
      score: result.score,
      totalTestCases: result.totalTestCases,
      passedTestCases: result.passedTestCases,
      executionTime: result.executionTime,
      memoryUsed: result.memoryUsed,
      processedAt: new Date(),
    },
  });

  await prisma.submissionTestResult.createMany({
    data: testResults.map((r) => ({
      submissionId,
      testCaseId: r.testCaseId,
      passed: r.passed,
      status: r.status,
      executionTime: r.executionTime,
      memoryUsed: r.memoryUsed,
      output: r.output,
      error: r.error,
    })),
  });
}

export default {
  mapLanguageToPiston,
  runCode,
  submitCode,
  persistSubmissionResult,
  executeTestCase,
};
