/**
 * CYNEX CodeArena - Compiler Worker (BullMQ)
 *
 * Processes code execution jobs from the BullMQ compiler-execution queue.
 * Delegates to the Piston service for actual sandboxed execution.
 * Updates submission records with real execution results from Piston.
 * Emits Socket.IO events for real-time client updates.
 *
 * Security: This worker never executes code directly. All execution is
 * delegated to the Piston API which runs inside an Isolate sandbox.
 */

import { Worker } from "bullmq";
import { getRedisUrl } from "@/queues/connection";
import { compilerQueueName } from "@/queues/compiler-connection";
import { getCircuitBreaker } from "@/lib/circuitBreaker";
import { logger } from "@/lib/logger";
import { getExecutionProvider } from "@/services/compiler/execution-router";
import { prisma } from "@/lib/prisma";
import { SubmissionStatus } from "@prisma/client";

let io: any = null;
export function setCompilerIo(socketIo: any) {
  io = socketIo;
}

let workerConcurrency = parseInt(process.env.COMPILER_WORKER_CONCURRENCY || "2", 10);

export function startCompilerWorker() {
  const breaker = getCircuitBreaker("piston", {
    failureThreshold: 5,
    resetTimeoutMs: 30_000,
  });

  try {
    const worker = new Worker(
      compilerQueueName,
      async (job) => {
        const {
          submissionId,
          code,
          language,
          problemId,
          userId,
          contestId,
        } = job.data as {
          submissionId: string;
          code: string;
          language: string;
          problemId: string;
          userId: string;
          contestId?: string;
        };

        logger.info("[Compiler Worker] Processing submission", {
          submissionId,
          problemId,
          userId,
          contestId,
        });

        await breaker.execute(async () => {
          await processCompilerJob({
            submissionId,
            code,
            language,
            problemId,
            userId,
            contestId,
          });
        });
      },
      { connection: { url: getRedisUrl() }, concurrency: workerConcurrency }
    );

    worker.on("completed", (job) => {
      logger.info("[Compiler Worker] Job completed", {
        jobId: job.id,
        submissionId: (job.data as any)?.submissionId,
      });
    });

    worker.on("failed", (job, err) => {
      logger.error("[Compiler Worker] Job failed", {
        jobId: job?.id,
        submissionId: (job?.data as any)?.submissionId,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
    });

    worker.on("error", (err) => {
      logger.error("[Compiler Worker] Worker error", {
        error: err instanceof Error ? err.message : String(err),
      });
    });

    logger.info("[Compiler Worker] Started with concurrency", {
      concurrency: workerConcurrency,
    });

    return worker;
  } catch (err) {
    logger.warn(
      "[Compiler Worker] Could not start submission worker (Redis unavailable):",
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

async function processCompilerJob(data: {
  submissionId: string;
  code: string;
  language: string;
  problemId: string;
  userId: string;
  contestId?: string;
}) {
  await prisma.submission.update({
    where: { id: data.submissionId },
    data: { status: SubmissionStatus.PROCESSING },
  });

  try {
    const problem = await prisma.problem.findUnique({
      where: { id: data.problemId },
      select: {
        id: true,
        maxTimeLimit: true,
        maxMemoryLimit: true,
        marks: true,
      },
    });
    if (!problem) throw new Error("Problem not found");

    // Get all test cases (public + hidden) for server-side judging
    const testCases = await prisma.testCase.findMany({
      where: { problemId: data.problemId },
      orderBy: { orderIndex: "asc" },
    });

    const provider = getExecutionProvider();
    if (testCases.length === 0) {
      const outcome = await provider.execute({
        language: data.language as any,
        code: data.code,
        stdin: "",
        timeoutMs: problem.maxTimeLimit || 5000,
        memoryLimitMb: problem.maxMemoryLimit || 256,
      });
      const result = {
        status: outcome.status,
        accepted: outcome.status === "ACCEPTED",
        stdout: outcome.stdout,
        stderr: outcome.stderr,
        compileOutput: outcome.compileOutput,
        executionTime: outcome.executionTimeMs,
        memoryUsed: outcome.memoryUsedKb,
      };
      await finalizeSubmission(data.submissionId, {
        status: result.status,
        score: result.accepted ? problem.marks : 0,
        totalTestCases: 1,
        passedTestCases: result.accepted ? 1 : 0,
        executionTime: result.executionTime,
        memoryUsed: result.memoryUsed,
        testResults: [
          {
            testCaseId: "dry-run",
            testCaseNumber: 1,
            passed: result.accepted,
            status: result.status,
            executionTime: result.executionTime,
            memoryUsed: result.memoryUsed,
            output: result.stdout || null,
            error: result.stderr || result.compileOutput || null,
            expectedOutput: null,
            actualOutput: result.stdout,
          },
        ],
        compileError: result.compileOutput || null,
      });
      return;
    }

    // Run each test case via Piston
    const results = [];
    let passed = 0;
    let totalScore = 0;
    let maxTime = 0;
    let maxMemory = 0;
    let compileError: string | null = null;
    let overallStatus: SubmissionStatus = "ACCEPTED";

    for (const tc of testCases) {
      const outcome = await provider.execute({
        language: data.language as any,
        code: data.code,
        stdin: tc.input,
        timeoutMs: problem.maxTimeLimit || 5000,
        memoryLimitMb: problem.maxTimeLimit > 0 ? problem.maxMemoryLimit || 256 : 256,
      });
      const result = {
        status: outcome.status,
        accepted: outcome.status === "ACCEPTED",
        stdout: outcome.stdout,
        stderr: outcome.stderr,
        compileOutput: outcome.compileOutput,
        executionTime: outcome.executionTimeMs,
        memoryUsed: outcome.memoryUsedKb,
      };

      const passedCase = result.status === "ACCEPTED" && result.accepted;

      // Output comparison with whitespace normalization
      const actualOutput = (result.stdout || "").trim();
      const expectedOutput = (tc.expectedOutput || "").trim();
      const normalizedActual = actualOutput.replace(/[ \t]+$/gm, "").replace(/\n+$/, "");
      const normalizedExpected = expectedOutput.replace(/[ \t]+$/gm, "").replace(/\n+$/, "");
      const outputMatches = normalizedActual === normalizedExpected;

      const casePassed = passedCase && outputMatches;
      if (casePassed) {
        passed++;
        totalScore += tc.scoreWeight || 0;
      }

      if (result.executionTime > maxTime) maxTime = result.executionTime;
      if (result.memoryUsed && result.memoryUsed > maxMemory) maxMemory = result.memoryUsed;

      // Determine overall status
      if (result.status === "COMPILATION_ERROR") {
        compileError = result.compileOutput || result.stderr;
        overallStatus = "COMPILATION_ERROR";
      } else if (result.status === "TIME_LIMIT_EXCEEDED" && overallStatus !== "COMPILATION_ERROR") {
        overallStatus = "TIME_LIMIT_EXCEEDED";
      } else if (
        result.status === "MEMORY_LIMIT_EXCEEDED" &&
        overallStatus !== "COMPILATION_ERROR" &&
        overallStatus !== "TIME_LIMIT_EXCEEDED"
      ) {
        overallStatus = "MEMORY_LIMIT_EXCEEDED";
      } else if (result.status === "RUNTIME_ERROR" && overallStatus === "ACCEPTED") {
        overallStatus = "RUNTIME_ERROR";
      } else if (!casePassed && overallStatus === "ACCEPTED") {
        overallStatus = "WRONG_ANSWER";
      }

      results.push({
        testCaseId: tc.id,
        testCaseNumber: tc.orderIndex + 1,
        passed: casePassed,
        status: result.status,
        executionTime: result.executionTime,
        memoryUsed: result.memoryUsed,
        output: result.stdout || null,
        error: result.stderr || result.compileOutput || null,
        expectedOutput: tc.expectedOutput,
        actualOutput: result.stdout,
      });
    }

    // If compilation failed, no test cases pass
    if (compileError) {
      overallStatus = "COMPILATION_ERROR";
      passed = 0;
      totalScore = 0;
    }

    const allPassed = passed === testCases.length;
    if (overallStatus === "ACCEPTED" && !allPassed) {
      overallStatus = "WRONG_ANSWER";
    }

    const score = allPassed ? problem.marks : totalScore;

    await finalizeSubmission(data.submissionId, {
      status: overallStatus,
      score,
      totalTestCases: testCases.length,
      passedTestCases: passed,
      executionTime: maxTime,
      memoryUsed: maxMemory,
      testResults: results,
      compileError,
    });

    if (overallStatus === "ACCEPTED" && data.userId) {
      Promise.resolve(require("../services/labRecord.service"))
        .then((mod: any) => mod.syncStudentLabCompletions(data.userId))
        .catch(() => {});
    }

    // Update leaderboard if contest submission and accepted
    if (data.contestId && overallStatus === SubmissionStatus.ACCEPTED) {
      await updateLeaderboardEntry(data.contestId, data.userId, data.problemId, problem.marks);
    }

    // Emit socket event
    if (io) {
      io.to(`submission:${data.submissionId}`).emit("submission:result", {
        submissionId: data.submissionId,
        status: overallStatus,
        score,
        passedTestCases: passed,
        totalTestCases: testCases.length,
        executionTime: maxTime,
        memoryUsed: maxMemory,
      });
      if (data.contestId) {
        io.to(`contest:${data.contestId}`).emit("leaderboard:update", {
          contestId: data.contestId,
          userId: data.userId,
        });
      }
    }
  } catch (err) {
    logger.error(`[Compiler Submission ${data.submissionId}] Processing error:`, err);
    await prisma.submission.update({
      where: { id: data.submissionId },
      data: { status: SubmissionStatus.SYSTEM_ERROR, processedAt: new Date() },
    });
    if (io) {
      io.to(`submission:${data.submissionId}`).emit("submission:result", {
        submissionId: data.submissionId,
        status: SubmissionStatus.SYSTEM_ERROR,
        error: err instanceof Error ? err.message : "Processing failed",
      });
    }
  }
}

async function finalizeSubmission(
  submissionId: string,
  data: {
    status: SubmissionStatus;
    score: number;
    totalTestCases: number;
    passedTestCases: number;
    executionTime: number;
    memoryUsed: number | null;
    testResults: Array<{
      testCaseId: string;
      testCaseNumber: number;
      passed: boolean;
      status: SubmissionStatus;
      executionTime: number;
      memoryUsed: number | null;
      output: string | null;
      error: string | null;
      expectedOutput: string | null;
      actualOutput: string | null;
    }>;
    compileError: string | null;
  }
) {
  const updated = await prisma.submission.update({
    where: { id: submissionId },
    data: {
      status: data.status,
      score: data.score,
      totalTestCases: data.totalTestCases,
      passedTestCases: data.passedTestCases,
      executionTime: data.executionTime,
      memoryUsed: data.memoryUsed,
      processedAt: new Date(),
    },
  });

  // Create test result records
  await prisma.submissionTestResult.createMany({
    data: data.testResults.map((r) => ({
      submissionId,
      testCaseId: r.testCaseId,
      passed: r.passed,
      status: r.status,
      executionTime: r.executionTime,
      memoryUsed: r.memoryUsed,
      output: r.output || null,
      error: r.error || null,
    })),
  });
}

async function updateLeaderboardEntry(
  contestId: string,
  userId: string,
  problemId: string,
  marks: number
) {
  const existing = await prisma.leaderboardEntry.findUnique({
    where: { contestId_userId: { contestId, userId } },
  });

  const problemsSolved = existing ? existing.problemsSolved : 0;
  const totalScore = existing ? existing.totalScore : 0;

  // Do not award duplicate points for repeated accepted submissions of same problem
  const priorAccepted = await prisma.submission.count({
    where: { contestId, userId, problemId, status: SubmissionStatus.ACCEPTED },
  });

  let newProblemsSolved = problemsSolved;
  let newTotalScore = totalScore;

  if (priorAccepted <= 1) {
    newProblemsSolved = problemsSolved + (priorAccepted === 0 ? 1 : 0);
    newTotalScore = totalScore + marks;
  }

  const submissionCount = (existing ? existing.submissionCount : 0) + 1;

  await prisma.leaderboardEntry.upsert({
    where: { contestId_userId: { contestId, userId } },
    create: {
      contestId,
      userId,
      rank: 0,
      totalScore: newTotalScore,
      problemsSolved: newProblemsSolved,
      submissionCount,
      penaltyTime: 0,
      lastAcceptedAt: new Date(),
    },
    update: {
      totalScore: newTotalScore,
      problemsSolved: newProblemsSolved,
      submissionCount,
      lastAcceptedAt: new Date(),
    },
  });

  // Recalculate ranks
  const entries = await prisma.leaderboardEntry.findMany({
    where: { contestId },
    orderBy: [
      { totalScore: "desc" },
      { problemsSolved: "desc" },
      { penaltyTime: "asc" },
      { lastAcceptedAt: "asc" },
    ],
  });

  for (let i = 0; i < entries.length; i++) {
    await prisma.leaderboardEntry.update({
      where: { id: entries[i].id },
      data: { rank: i + 1 },
    });
  }
}
