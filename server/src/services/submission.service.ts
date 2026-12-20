import { Prisma, SubmissionStatus, Language } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { ApiError } from "../middleware/error";
import { addSubmissionJob } from "../queues/connection";
import { getExecutionProvider } from "./compiler/execution-router";
import { autoCreateLabRecordEntry } from "./labRecordEntry.service";

let io: any = null;
export function setIo(socketIo: any) {
  io = socketIo;
}
export function getIo(): any {
  return io;
}

export interface RunCodeInput {
  problemId: string;
  language: Language;
  code: string;
  stdin?: string;
  userId: string;
  contestId?: string;
}

export interface SubmitCodeInput extends RunCodeInput {}

// --- BullMQ integration -----------------------------------------------------

let queueEnabled = false;

export function setSubmissionQueueEnabled(enabled: boolean) {
  queueEnabled = enabled;
}

export function isSubmissionQueueEnabled(): boolean {
  return queueEnabled;
}

/**
 * Enqueue a submission for async processing via BullMQ, with synchronous
 * inline fallback when Redis/the queue is unavailable.
 */
export async function enqueueSubmissionProcessing(data: {
  submissionId: string;
  code: string;
  language: Language;
  problemId: string;
  userId: string;
  contestId?: string;
}) {
  const job = await addSubmissionJob(data);
  if (job) {
    queueEnabled = true;
    return { queued: true, jobId: job.id };
  }
  // Fallback: process inline so the platform stays functional without Redis
  queueEnabled = false;
  await processSubmissionAsync(
    data.submissionId,
    data.code,
    data.language,
    data.problemId,
    data.userId,
    data.contestId,
  );
  return { queued: false, jobId: null };
}

function normalizeOutput(s: string | null | undefined): string {
  return (s || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

function compareOutputs(
  actualRaw: string,
  expectedRaw: string,
  evaluationMethod = "EXACT",
  tolerance = 0.01
): boolean {
  const actual = normalizeOutput(actualRaw);
  const expected = normalizeOutput(expectedRaw);
  if (actual === expected) return true;
  if (evaluationMethod === "EXACT") return false;

  // Numerical / ML tolerance comparison: compare tokens line-by-line, allowing float tolerance
  const numRe = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi;
  const actualNums = (actual.match(numRe) || []).map(Number);
  const expectedNums = (expected.match(numRe) || []).map(Number);
  if (expectedNums.length > 0 && actualNums.length === expectedNums.length) {
    const allClose = expectedNums.every(
      (expVal, idx) => Number.isFinite(actualNums[idx]) && Math.abs(actualNums[idx] - expVal) <= tolerance
    );
    if (allClose) {
      const actualNonNum = actual.replace(numRe, "#").replace(/\s+/g, " ").trim();
      const expectedNonNum = expected.replace(numRe, "#").replace(/\s+/g, " ").trim();
      if (actualNonNum === expectedNonNum) return true;
    }
  }
  return false;
}

/**
 * Run code (dry run, no persistence).
 * Uses the configured execution provider (Railway Sandbox primary, Piston optional).
 */
export async function runCode(input: RunCodeInput) {
  const problem = await prisma.problem.findUnique({
    where: { id: input.problemId },
    select: { id: true, maxTimeLimit: true, maxMemoryLimit: true, isPublished: true },
  });
  if (!problem) throw new ApiError("Problem not found", 404);
  if (!problem.isPublished) throw new ApiError("Problem is not published", 400);

  const provider = getExecutionProvider();
  if (!provider.isConfigured() || process.env.COMPILER_EXECUTION_ENABLED !== "true") {
    throw new ApiError(
      "Compiler execution is temporarily unavailable. Please try again later.",
      503
    );
  }

  const result = await provider.execute({
    language: input.language,
    code: input.code,
    stdin: input.stdin || "",
    timeoutMs: Math.min(problem.maxTimeLimit || 5000, 15000),
    memoryLimitMb: problem.maxMemoryLimit || 256,
  });

  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    compileOutput: result.compileOutput,
    time: result.executionTimeMs,
    memory: result.memoryUsedKb,
    language: input.language,
    provider: result.provider,
  };
}

/**
 * Submit code for full evaluation.
 * Creates submission record, enqueues via BullMQ for async processing.
 */
export async function submitCode(input: SubmitCodeInput) {
  const problem = await prisma.problem.findUnique({
    where: { id: input.problemId },
    select: { id: true, maxTimeLimit: true, maxMemoryLimit: true, marks: true },
  });
  if (!problem) throw new ApiError("Problem not found", 404);

  // Contest participation checks
  if (input.contestId) {
    const contest = await prisma.contest.findUnique({
      where: { id: input.contestId },
      select: { id: true, status: true, contestLeadId: true },
    });
    if (!contest) throw new ApiError("Contest not found", 404);
    if (contest.status !== "LIVE") {
      throw new ApiError("Submissions are only accepted during live contests", 400);
    }
    if (contest.contestLeadId === input.userId) {
      throw new ApiError("Contest leads cannot submit to their own contest", 403);
    }
    const registered = await prisma.contestRegistration.findUnique({
      where: { contestId_userId: { contestId: input.contestId, userId: input.userId } },
    });
    if (!registered) throw new ApiError("You are not registered for this contest", 403);
  }

  // Idempotency: prevent duplicate rapid submissions
  const last = await prisma.submission.findFirst({
    where: { userId: input.userId, problemId: input.problemId },
    orderBy: { submittedAt: "desc" },
  });
  if (last && last.submittedAt && Date.now() - last.submittedAt.getTime() < 1000) {
    throw new ApiError("Please wait before submitting again", 429);
  }

  const submission = await prisma.submission.create({
    data: {
      userId: input.userId,
      problemId: input.problemId,
      contestId: input.contestId || null,
      language: input.language,
      code: input.code,
      status: SubmissionStatus.QUEUED,
      score: 0,
      totalTestCases: 0,
      passedTestCases: 0,
      externalJobId: null,
    },
  });

  // Dispatch async processing via BullMQ with inline fallback
  await enqueueSubmissionProcessing({
    submissionId: submission.id,
    code: input.code,
    language: input.language,
    problemId: input.problemId,
    userId: input.userId,
    contestId: input.contestId,
  });

  return { submissionId: submission.id, status: SubmissionStatus.QUEUED };
}

/**
 * Process a submission asynchronously using Piston (primary) or Judge0 (fallback).
 */
export async function processSubmissionAsync(
  submissionId: string,
  code: string,
  language: Language,
  problemId: string,
  userId: string,
  contestId: string | undefined
) {
  const provider = getExecutionProvider();

  try {
    await prisma.submission.update({
      where: { id: submissionId },
      data: { status: SubmissionStatus.PROCESSING },
    });

    const [problemRow, questionRow] = await Promise.all([
      prisma.problem.findUnique({
        where: { id: problemId },
        select: { id: true, maxTimeLimit: true, maxMemoryLimit: true, marks: true },
      }),
      prisma.question.findUnique({
        where: { id: problemId },
        select: {
          id: true,
          maxTimeLimit: true,
          maxMemoryLimit: true,
          marks: true,
          maxMarks: true,
          evaluationMethod: true,
          evaluationTolerance: true,
        },
      }),
    ]);
    const target = problemRow || questionRow;
    if (!target) throw new Error("Problem or question not found");

    const evaluationMethod = questionRow?.evaluationMethod || "EXACT";
    const evaluationTolerance = Number(questionRow?.evaluationTolerance ?? 0.01);

    // Get all test cases (public + hidden) for server-side judging
    const testCases = await prisma.testCase.findMany({
      where: {
        OR: [{ problemId }, { questionId: problemId }],
      },
      orderBy: { orderIndex: "asc" },
    });

    if (testCases.length === 0) {
      throw new ApiError("No test cases configured for this question", 400);
    }

    const results: any[] = [];
    let passed = 0;
    let totalScore = 0;
    let maxTime = 0;
    let maxMemory = 0;
    let finalStatus: SubmissionStatus = SubmissionStatus.WRONG_ANSWER;

    for (const tc of testCases) {
      const execRes = await provider.execute({
        language,
        code,
        stdin: tc.input,
        timeoutMs: Math.min(target.maxTimeLimit || 5000, 15000),
        memoryLimitMb: target.maxMemoryLimit || 256,
      });

      let status: SubmissionStatus = execRes.status;
      if (status === SubmissionStatus.ACCEPTED) {
        const matches = compareOutputs(
          execRes.stdout,
          tc.expectedOutput,
          evaluationMethod,
          evaluationTolerance
        );
        status = matches ? SubmissionStatus.ACCEPTED : SubmissionStatus.WRONG_ANSWER;
      }

      const tcMarks = Number(tc.marks) > 0 ? Number(tc.marks) : Number(tc.scoreWeight || 0);
      const passedCase = status === SubmissionStatus.ACCEPTED;
      if (passedCase) {
        passed++;
        totalScore += tcMarks;
      }

      const execTime = execRes.executionTimeMs;
      const memKb = execRes.memoryUsedKb ?? 0;
      if (execTime > maxTime) maxTime = execTime;
      if (memKb > maxMemory) maxMemory = memKb;

      results.push({
        testCaseId: tc.id,
        passed: passedCase,
        status,
        executionTime: Math.round(execTime),
        memoryUsed: memKb,
        output: execRes.stdout,
        error: execRes.stderr || execRes.compileOutput || null,
      });

      if (status === SubmissionStatus.SYSTEM_ERROR) {
        finalStatus = SubmissionStatus.SYSTEM_ERROR;
      } else if (
        status === SubmissionStatus.TIME_LIMIT_EXCEEDED &&
        finalStatus !== SubmissionStatus.SYSTEM_ERROR
      ) {
        finalStatus = SubmissionStatus.TIME_LIMIT_EXCEEDED;
      } else if (
        status === SubmissionStatus.COMPILATION_ERROR &&
        finalStatus === SubmissionStatus.WRONG_ANSWER
      ) {
        finalStatus = SubmissionStatus.COMPILATION_ERROR;
        break;
      } else if (
        status === SubmissionStatus.RUNTIME_ERROR &&
        finalStatus === SubmissionStatus.WRONG_ANSWER
      ) {
        finalStatus = SubmissionStatus.RUNTIME_ERROR;
      }
    }

    const allPassed = passed === testCases.length;
    if (allPassed && finalStatus === SubmissionStatus.WRONG_ANSWER) {
      finalStatus = SubmissionStatus.ACCEPTED;
    }

    // Do not award partial marks on SYSTEM_ERROR (infrastructure failure)
    const obtainedMarks =
      finalStatus === SubmissionStatus.SYSTEM_ERROR
        ? 0
        : Math.round(totalScore * 100) / 100;
    const score = Math.round(obtainedMarks);

    const updated = await prisma.submission.update({
      where: { id: submissionId },
      data: {
        status: finalStatus,
        score,
        obtainedMarks,
        totalTestCases: testCases.length,
        passedTestCases: passed,
        executionTime: Math.round(maxTime),
        memoryUsed: maxMemory,
        processedAt: new Date(),
      },
    });

    // Auto-create lab record entry for accepted submissions in lab allocations
    if (finalStatus === SubmissionStatus.ACCEPTED) {
      void autoCreateLabRecordEntry({
        submissionId,
        userId,
        problemId,
        code,
        language,
        obtainedMarks,
        passedTestCases: passed,
        totalTestCases: testCases.length,
        executionTime: Math.round(maxTime),
        memoryUsed: maxMemory,
        stdout: results?.[results.length - 1]?.output ?? null,
        stderr: results?.[results.length - 1]?.error ?? null,
      }).catch((err) => {
        logger.warn(
          "[Submission] Lab record entry auto-creation failed",
          { submissionId, error: err instanceof Error ? err.message : String(err) }
        );
      });
    }

    // Create test result records
    await prisma.submissionTestResult.createMany({
      data: results.map((r) => ({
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

    // Update leaderboard if contest submission and accepted
    if (contestId && finalStatus === SubmissionStatus.ACCEPTED) {
      await updateLeaderboardEntry(contestId, userId, problemId, score);
      // Broadcast leaderboard update to all contest participants
      if (io) {
        io.to(`contest:${contestId}`).emit("leaderboard:update", {
          contestId,
          userId,
          problemId,
          score,
          timestamp: new Date().toISOString(),
        });
      }
    }

    // Emit socket event
    if (io) {
      io.to(`submission:${submissionId}`).emit("submission:result", {
        submissionId,
        status: finalStatus,
        score,
        obtainedMarks,
        passedTestCases: passed,
        totalTestCases: testCases.length,
        executionTime: Math.round(maxTime),
        memoryUsed: maxMemory,
        provider: provider.name,
      });
      if (contestId) {
        io.to(`contest:${contestId}`).emit("leaderboard:update", { contestId, userId });
      }
    }
  } catch (err) {
    console.error(`[Submission ${submissionId}] Processing error:`, err);
    await prisma.submission.update({
      where: { id: submissionId },
      data: { status: SubmissionStatus.SYSTEM_ERROR, processedAt: new Date() },
    });
    if (io) {
      io.to(`submission:${submissionId}`).emit("submission:result", {
        submissionId,
        status: SubmissionStatus.SYSTEM_ERROR,
        error: err instanceof Error ? err.message : "Processing failed",
        provider: provider.name,
      });
    }
  }
}

export async function getSubmission(submissionId: string, userId: string, userRole: string) {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      testResults: { orderBy: { createdAt: "asc" } },
      problem: { select: { id: true, title: true, slug: true } },
      labAllocation: {
        include: {
          faculty: { select: { id: true, employeeId: true, fullName: true } },
          student: { select: { id: true, registrationNumber: true, fullName: true } },
        },
      },
    },
  });
  if (!submission) throw new ApiError("Submission not found", 404);

  // Student: own submission only
  if (submission.userId === userId && userRole === "STUDENT") {
    return submission;
  }

  // Admin / HOD / Super Admin: full access
  if (userRole === "ADMIN" || userRole === "SUPER_ADMIN") {
    return submission;
  }

  // Faculty: only the assigned faculty for this submission's laboratory allocation
  if (userRole === "FACULTY") {
    const facultyId = submission.labAllocation?.facultyId;
    if (facultyId && facultyId === userId) {
      return submission;
    }
    // Fallback: faculty may be linked via facultyAllocationId
    if (submission.facultyAllocationId === userId) {
      return submission;
    }
    throw new ApiError("Not authorized to view this submission", 403);
  }

  throw new ApiError("Not authorized to view this submission", 403);
}

export async function getSubmissionsForUser(userId: string, filter: { problemId?: string; contestId?: string; page?: number; limit?: number }) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: Prisma.SubmissionWhereInput = { userId };
  if (filter.problemId) where.problemId = filter.problemId;
  if (filter.contestId) where.contestId = filter.contestId;

  const [submissions, total] = await Promise.all([
    prisma.submission.findMany({
      where,
      skip,
      take: limit,
      orderBy: { submittedAt: "desc" },
      include: { problem: { select: { id: true, title: true, slug: true } } },
    }),
    prisma.submission.count({ where }),
  ]);

  return { submissions, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getSubmissionsForContest(contestId: string, filter: { page?: number; limit?: number; userId?: string; status?: SubmissionStatus }) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 50, 200);
  const skip = (page - 1) * limit;

  const where: Prisma.SubmissionWhereInput = { contestId };
  if (filter.userId) where.userId = filter.userId;
  if (filter.status) where.status = filter.status;

  const [submissions, total] = await Promise.all([
    prisma.submission.findMany({
      where,
      skip,
      take: limit,
      orderBy: { submittedAt: "desc" },
      include: {
        user: { select: { id: true, fullName: true, registrationNumber: true, section: true } },
        problem: { select: { id: true, title: true } },
      },
    }),
    prisma.submission.count({ where }),
  ]);

  return { submissions, total, page, limit, totalPages: Math.ceil(total / limit) };
}

async function updateLeaderboardEntry(contestId: string, userId: string, problemId: string, marks: number) {
  const existing = await prisma.leaderboardEntry.findUnique({
    where: { contestId_userId: { contestId, userId } },
  });

  const problemsSolved = existing ? existing.problemsSolved : 0;
  const totalScore = existing ? existing.totalScore : 0;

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

  await recalculateLeaderboardRanks(contestId);
}

async function recalculateLeaderboardRanks(contestId: string) {
  const entries = await prisma.leaderboardEntry.findMany({
    where: { contestId },
    orderBy: [{ totalScore: "desc" }, { problemsSolved: "desc" }, { penaltyTime: "asc" }, { lastAcceptedAt: "asc" }],
  });

  for (let i = 0; i < entries.length; i++) {
    await prisma.leaderboardEntry.update({
      where: { id: entries[i].id },
      data: { rank: i + 1 },
    });
  }
}
