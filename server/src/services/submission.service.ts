import { Prisma, SubmissionStatus, Language } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { judge0, LANGUAGE_IDS } from "./judge0.service";
import { ApiError } from "../middleware/error";
import { addSubmissionJob } from "../queues/connection";
import { getPistonService } from "./compiler/piston.service";

let io: any = null;
export function setIo(socketIo: any) {
  io = socketIo;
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

/**
 * Determine whether Piston is configured and available.
 * Piston is the primary engine; Judge0 is kept as deprecated fallback.
 */
function isPistonConfigured(): boolean {
  const piston = getPistonService();
  return piston.isConfigured();
}

/**
 * Map Piston execution result to CYNEX SubmissionStatus.
 */
function mapPistonResultToStatus(
  result: { status: string; exitCode: number | null; compileOutput: string | null }
): SubmissionStatus {
  // Compile errors take precedence
  if (result.compileOutput && result.status === "COMPILATION_ERROR") {
    return SubmissionStatus.COMPILATION_ERROR;
  }

  switch (result.status) {
    case "ACCEPTED":
      return result.exitCode === 0 ? SubmissionStatus.ACCEPTED : SubmissionStatus.RUNTIME_ERROR;
    case "WRONG_ANSWER":
      return SubmissionStatus.WRONG_ANSWER;
    case "COMPILATION_ERROR":
      return SubmissionStatus.COMPILATION_ERROR;
    case "RUNTIME_ERROR":
      return SubmissionStatus.RUNTIME_ERROR;
    case "TIME_LIMIT_EXCEEDED":
      return SubmissionStatus.TIME_LIMIT_EXCEEDED;
    case "MEMORY_LIMIT_EXCEEDED":
      return SubmissionStatus.MEMORY_LIMIT_EXCEEDED;
    case "SYSTEM_ERROR":
    default:
      return SubmissionStatus.SYSTEM_ERROR;
  }
}

/**
 * Get file extension for a language.
 */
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

/**
 * Run code (dry run, no persistence).
 * Uses Piston as primary engine, Judge0 as fallback.
 */
export async function runCode(input: RunCodeInput) {
  const problem = await prisma.problem.findUnique({
    where: { id: input.problemId },
    select: { id: true, maxTimeLimit: true, maxMemoryLimit: true, isPublished: true },
  });
  if (!problem) throw new ApiError("Problem not found", 404);
  if (!problem.isPublished) throw new ApiError("Problem is not published", 400);

  const piston = getPistonService();
  if (piston.isConfigured()) {
    // Use Piston
    const result = await piston.execute(
      input.language,
      input.code,
      input.stdin || "",
      "*",
      {
        runTimeoutMs: Math.min(problem.maxTimeLimit, piston.getConfig().defaultRunTimeoutMs),
        compileTimeoutMs: Math.min(
          problem.maxTimeLimit,
          piston.getConfig().defaultCompileTimeoutMs
        ),
        memoryLimitMb: problem.maxMemoryLimit,
      }
    );

    return {
      status: mapPistonResultToStatus(result),
      stdout: result.stdout,
      stderr: result.stderr,
      compileOutput: result.compileOutput,
      time: result.executionTime,
      memory: result.memoryUsed ?? 0,
      language: input.language,
      provider: "piston",
    };
  }

  // Fallback to Judge0
  const languageId = LANGUAGE_IDS[input.language];
  if (!languageId) throw new ApiError("Unsupported language", 400);
  if (!judge0.isConfigured()) {
    throw new ApiError(
      "No code execution engine configured. Set PISTON_API_URL or JUDGE0_API_KEY.",
      503,
    );
  }

  const result = await judge0.submit({
    source_code: input.code,
    language_id: languageId,
    stdin: input.stdin || "",
    cpu_time_limit: problem.maxTimeLimit / 1000,
    memory_limit: problem.maxMemoryLimit,
  });

  return mapJudge0Result(result, input.language);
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
  const piston = getPistonService();
  const usePiston = piston.isConfigured();

  try {
    await prisma.submission.update({
      where: { id: submissionId },
      data: { status: SubmissionStatus.PROCESSING },
    });

    const problem = await prisma.problem.findUnique({
      where: { id: problemId },
      select: { id: true, maxTimeLimit: true, maxMemoryLimit: true, marks: true },
    });
    if (!problem) throw new Error("Problem not found");

    // Get all test cases (public + hidden) for server-side judging
    const testCases = await prisma.testCase.findMany({
      where: { problemId },
      orderBy: { orderIndex: "asc" },
    });

    if (testCases.length === 0) {
      throw new ApiError("No test cases configured for this problem", 400);
    }

    let results: any[] = [];
    let passed = 0;
    let totalScore = 0;
    let maxTime = 0;
    let maxMemory = 0;
    let finalStatus: SubmissionStatus = SubmissionStatus.WRONG_ANSWER;
    let compileOutput: string | null = null;

    if (usePiston) {
      // Execute each test case via Piston
      for (const tc of testCases) {
        const result = await piston.execute(
          language,
          code,
          tc.input,
          "*",
          {
            runTimeoutMs: Math.min(problem.maxTimeLimit, piston.getConfig().defaultRunTimeoutMs),
            compileTimeoutMs: Math.min(
              problem.maxTimeLimit,
              piston.getConfig().defaultCompileTimeoutMs
            ),
            memoryLimitMb: problem.maxMemoryLimit,
          }
        );

        const status = mapPistonResultToStatus(result);
        const passedCase = status === SubmissionStatus.ACCEPTED;
        if (passedCase) passed++;
        totalScore += passedCase ? tc.scoreWeight : 0;

        const execTime = result.executionTime;
        const memKb = result.memoryUsed ?? 0;
        if (execTime > maxTime) maxTime = execTime;
        if (memKb > maxMemory) maxMemory = memKb;

        results.push({
          testCaseId: tc.id,
          passed: passedCase,
          status,
          executionTime: Math.round(execTime),
          memoryUsed: memKb,
          output: result.stdout,
          error: result.stderr || result.compileOutput || null,
        });

        // Track worst status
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
        }

        if (result.compileOutput) {
          compileOutput = result.compileOutput;
        }
      }
    } else {
      // Fallback to Judge0
      const languageId = LANGUAGE_IDS[language];
      for (const tc of testCases) {
        const result = await judge0.submit({
          source_code: code,
          language_id: languageId,
          stdin: tc.input,
          expected_output: tc.expectedOutput,
          cpu_time_limit: problem.maxTimeLimit / 1000,
          memory_limit: problem.maxMemoryLimit,
        });

        const status = JUDGE0_STATUS_MAP[result.status.id] || SubmissionStatus.SYSTEM_ERROR;
        const passedCase = status === SubmissionStatus.ACCEPTED;
        if (passedCase) passed++;
        totalScore += passedCase ? tc.scoreWeight : 0;

        const timeMs = parseFloat(result.time || "0") * 1000;
        const memKb = parseInt(result.memory || "0", 10);
        if (timeMs > maxTime) maxTime = timeMs;
        if (memKb > maxMemory) maxMemory = memKb;

        results.push({
          testCaseId: tc.id,
          passed: passedCase,
          status,
          executionTime: Math.round(timeMs),
          memoryUsed: memKb,
          output: result.stdout,
          error: result.stderr || result.compile_output,
        });

        if (result.compile_output) {
          compileOutput = result.compile_output;
        }
      }
    }

    const allPassed = passed === testCases.length;
    if (allPassed && finalStatus === SubmissionStatus.WRONG_ANSWER) {
      finalStatus = SubmissionStatus.ACCEPTED;
    }

    const score = allPassed ? problem.marks : 0;

    const updated = await prisma.submission.update({
      where: { id: submissionId },
      data: {
        status: finalStatus,
        score,
        totalTestCases: testCases.length,
        passedTestCases: passed,
        executionTime: Math.round(maxTime),
        memoryUsed: maxMemory,
        processedAt: new Date(),
      },
    });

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
      await updateLeaderboardEntry(contestId, userId, problemId, problem.marks);
    }

    // Emit socket event
    if (io) {
      io.to(`submission:${submissionId}`).emit("submission:result", {
        submissionId,
        status: finalStatus,
        score,
        passedTestCases: passed,
        totalTestCases: testCases.length,
        executionTime: Math.round(maxTime),
        memoryUsed: maxMemory,
        provider: usePiston ? "piston" : "judge0",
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
        provider: usePiston ? "piston" : "judge0",
      });
    }
  }
}

// --- Judge0 result mapping (kept for fallback) ---

export const JUDGE0_STATUS_MAP: Record<number, SubmissionStatus> = {
  1: SubmissionStatus.QUEUED,
  2: SubmissionStatus.PROCESSING,
  3: SubmissionStatus.ACCEPTED,
  4: SubmissionStatus.WRONG_ANSWER,
  5: SubmissionStatus.TIME_LIMIT_EXCEEDED,
  6: SubmissionStatus.COMPILATION_ERROR,
  7: SubmissionStatus.MEMORY_LIMIT_EXCEEDED,
  8: SubmissionStatus.WRONG_ANSWER,
  9: SubmissionStatus.SYSTEM_ERROR,
  10: SubmissionStatus.SYSTEM_ERROR,
  11: SubmissionStatus.SYSTEM_ERROR,
  12: SubmissionStatus.SYSTEM_ERROR,
  13: SubmissionStatus.SYSTEM_ERROR,
};

function mapJudge0Result(result: any, language: Language) {
  const status = JUDGE0_STATUS_MAP[result.status.id] || SubmissionStatus.SYSTEM_ERROR;
  return {
    status,
    stdout: result.stdout,
    stderr: result.stderr,
    compileOutput: result.compile_output,
    time: result.time,
    memory: result.memory,
    language,
    provider: "judge0",
  };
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
