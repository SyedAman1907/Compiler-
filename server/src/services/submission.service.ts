import { Prisma, SubmissionStatus, BattleSubmissionStatus, Language, BattleStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { ApiError } from "../middleware/error";
import { addSubmissionJob } from "../queues/connection";
import { getExecutionProvider } from "./compiler/execution-router";
import { autoCreateLabRecordEntry } from "./labRecordEntry.service";
import { invalidateCachePrefix } from "../lib/cache";
import { triggerPlacementRecalc } from "./placementSync.service";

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
  battleId?: string;
  battleSubmissionId?: string;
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
    data.battleId,
    data.battleSubmissionId,
  );
  return { queued: false, jobId: null };
}

function toBattleSubmissionStatus(status: SubmissionStatus): BattleSubmissionStatus {
  switch (status) {
    case SubmissionStatus.ACCEPTED:
      return BattleSubmissionStatus.ACCEPTED;
    case SubmissionStatus.WRONG_ANSWER:
      return BattleSubmissionStatus.WRONG_ANSWER;
    case SubmissionStatus.COMPILATION_ERROR:
      return BattleSubmissionStatus.COMPILATION_ERROR;
    case SubmissionStatus.RUNTIME_ERROR:
    case SubmissionStatus.MEMORY_LIMIT_EXCEEDED:
      return BattleSubmissionStatus.RUNTIME_ERROR;
    case SubmissionStatus.TIME_LIMIT_EXCEEDED:
      return BattleSubmissionStatus.TIME_LIMIT_EXCEEDED;
    case SubmissionStatus.SYSTEM_ERROR:
      return BattleSubmissionStatus.SYSTEM_ERROR;
    default:
      return BattleSubmissionStatus.QUEUED;
  }
}

function normalizeOutput(s: string | null | undefined): string {
  return (s || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

function canonicalJson(val: any): string {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(val).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(val[k])}`).join(",")}}`;
}

function compareOutputs(
  actualRaw: string,
  expectedRaw: string,
  evaluationMethod = "EXACT",
  tolerance = 0.01
): boolean {
  const mode = String(evaluationMethod || "EXACT").toUpperCase();
  const actual = normalizeOutput(actualRaw);
  const expected = normalizeOutput(expectedRaw);
  if (actual === expected) return true;
  if (mode === "EXACT" || mode === "STRICT" || mode === "PROMPT_AWARE") return false;

  if (mode === "WHITESPACE_NORMALIZED") {
    const normWs = (s: string) => s.replace(/\s+/g, " ").trim();
    return normWs(actual) === normWs(expected);
  }

  if (mode === "UNORDERED") {
    const sortLines = (s: string) =>
      s
        .split("\n")
        .map((l) => l.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .sort()
        .join("\n");
    return sortLines(actual) === sortLines(expected);
  }

  if (mode === "STRUCTURED") {
    try {
      return canonicalJson(JSON.parse(actual)) === canonicalJson(JSON.parse(expected));
    } catch {
      return false;
    }
  }

  // NUMERIC_TOLERANCE / ML_METRIC: compare numeric tokens with tolerance while requiring matching non-numeric structure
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
  contestId: string | undefined,
  battleId?: string,
  battleSubmissionId?: string,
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
        evaluationMethod,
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

    // Centralized post-processing for ACCEPTED submissions (awaited so counts & caches are live immediately)
    if (finalStatus === SubmissionStatus.ACCEPTED) {
      await processAcceptedSubmission({
        submissionId,
        userId,
        problemId,
        contestId,
        obtainedMarks,
        passedTestCases: passed,
        totalTestCases: testCases.length,
        executionTime: Math.round(maxTime),
        language,
      }).catch((err) => {
        logger.warn(
          "[Submission] Accepted submission post-processing failed",
          { submissionId, error: err instanceof Error ? err.message : String(err) }
        );
      });
    }

    // Auto-create lab record entry for accepted non-battle submissions in lab allocations
    if (finalStatus === SubmissionStatus.ACCEPTED && !battleId) {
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

    // Determine whether this submission belongs to a CodingBattle (preferred explicit battleId, or legacy contestId fallback)
    const effectiveBattleId = battleId || undefined;
    let battle: { id: string; status: BattleStatus; startedAt: Date | null } | null = null;
    if (effectiveBattleId) {
      battle = await prisma.codingBattle.findUnique({
        where: { id: effectiveBattleId },
        select: { id: true, status: true, startedAt: true },
      });
    } else if (contestId) {
      battle = await prisma.codingBattle.findUnique({
        where: { id: contestId },
        select: { id: true, status: true, startedAt: true },
      });
    }

    if (battle) {
      const targetBattleId = battle.id;
      const mappedBattleStatus = toBattleSubmissionStatus(finalStatus);
      const participant = await prisma.battleParticipant.findUnique({
        where: { battleId_userId: { battleId: targetBattleId, userId } },
        select: { id: true, score: true, problemsSolved: true, totalPenalty: true, team: true },
      });

      if (battleSubmissionId) {
        await prisma.battleSubmission
          .update({
            where: { id: battleSubmissionId },
            data: {
              status: mappedBattleStatus,
              score: finalStatus === SubmissionStatus.ACCEPTED ? score : 0,
              passedTestCases: passed,
              totalTestCases: testCases.length,
              executionTime: Math.round(maxTime),
            },
          })
          .catch((e) => {
            logger.warn("[Battle] Failed updating BattleSubmission", {
              battleSubmissionId,
              error: e instanceof Error ? e.message : String(e),
            });
          });
      }

      let isFirstSolve = false;
      let participantJustCompleted = false;
      let completedTimeMs = 0;
      if (participant && battle.status === BattleStatus.STARTED && finalStatus === SubmissionStatus.ACCEPTED) {
        const priorAcceptedBattleSub = await prisma.battleSubmission.count({
          where: {
            battleId: targetBattleId,
            participantId: participant.id,
            problemId,
            status: BattleSubmissionStatus.ACCEPTED,
            ...(battleSubmissionId ? { id: { not: battleSubmissionId } } : {}),
          },
        });
        isFirstSolve = priorAcceptedBattleSub === 0;
        if (isFirstSolve) {
          const solvePenaltyMs = battle.startedAt
            ? Math.max(Math.round(maxTime), Date.now() - new Date(battle.startedAt).getTime())
            : Math.round(maxTime);
          await prisma.battleParticipant.update({
            where: { id: participant.id },
            data: {
              score: { increment: score },
              problemsSolved: { increment: 1 },
              totalPenalty: { increment: Math.round(solvePenaltyMs) },
            },
          });
        }

        // Automatic participant finalization when ALL required battle questions are accepted!
        const [totalBattleQuestions, solvedRows] = await Promise.all([
          prisma.battleQuestion.count({ where: { battleId: targetBattleId } }),
          prisma.battleSubmission.findMany({
            where: {
              battleId: targetBattleId,
              participantId: participant.id,
              status: BattleSubmissionStatus.ACCEPTED,
            },
            distinct: ["problemId"],
            select: { problemId: true },
          }),
        ]);

        if (totalBattleQuestions > 0 && solvedRows.length >= totalBattleQuestions) {
          const completedAt = new Date();
          completedTimeMs = battle.startedAt
            ? Math.max(0, completedAt.getTime() - new Date(battle.startedAt).getTime())
            : 0;
          const marked = await prisma.battleParticipant.updateMany({
            where: { id: participant.id, autoSubmittedAt: null },
            data: { autoSubmittedAt: completedAt },
          });
          participantJustCompleted = marked.count > 0;

          if (io && participantJustCompleted) {
            io.to(`battle:${targetBattleId}`).emit("battle:participant_completed", {
              battleId: targetBattleId,
              userId,
              participantId: participant.id,
              completedAt: completedAt.toISOString(),
              timeTakenMs: completedTimeMs,
            });
          }

          // Only finalize the entire battle once ALL participants have completed!
          const remainingActive = await prisma.battleParticipant.count({
            where: { battleId: targetBattleId, autoSubmittedAt: null },
          });
          if (remainingActive === 0) {
            const { finalizeBattleIdempotent } = require("../features/battles/battle.service");
            await finalizeBattleIdempotent(targetBattleId).catch(() => {});
          }
        }
      }

      if (io) {
        io.to(`battle:${targetBattleId}`).emit("battle:progress", {
          battleId: targetBattleId,
          userId,
          participantId: participant?.id || null,
          problemId,
          status: finalStatus,
          score: finalStatus === SubmissionStatus.ACCEPTED && isFirstSolve ? score : 0,
          passedTestCases: passed,
          totalTestCases: testCases.length,
          problemsSolved: isFirstSolve ? 1 : 0,
          participantCompleted: participantJustCompleted,
          timeTakenMs: participantJustCompleted ? completedTimeMs : undefined,
          timestamp: new Date().toISOString(),
        });
        io.to(`battle:${targetBattleId}`).emit("battle:scoreboard", {
          battleId: targetBattleId,
          userId,
          status: finalStatus,
          timestamp: new Date().toISOString(),
        });
        io.to(`battle:${targetBattleId}`).emit("battle:updated", {
          battleId: targetBattleId,
          action: finalStatus === SubmissionStatus.ACCEPTED ? "scored" : "submitted",
          userId,
          status: finalStatus,
          timestamp: new Date().toISOString(),
        });
      }
    } else if (contestId && finalStatus === SubmissionStatus.ACCEPTED) {
      // Real contest submission: update contest leaderboard
      await updateLeaderboardEntry(contestId, userId, problemId, score);

      // Independent contest participant completion (never ends the contest for others!)
      const [totalContestQs, solvedContestRows] = await Promise.all([
        prisma.contestProblem.count({ where: { contestId } }),
        prisma.submission.findMany({
          where: { contestId, userId, status: SubmissionStatus.ACCEPTED },
          distinct: ["problemId"],
          select: { problemId: true },
        }),
      ]);
      if (totalContestQs > 0 && solvedContestRows.length >= totalContestQs) {
        const doneAt = new Date();
        const markedContest = await prisma.contestRegistration.updateMany({
          where: { contestId, userId, autoSubmittedAt: null },
          data: { autoSubmittedAt: doneAt },
        });
        if (io && markedContest.count > 0) {
          io.to(`contest:${contestId}`).emit("contest:participant_completed", {
            contestId,
            userId,
            completedAt: doneAt.toISOString(),
          });
        }
      }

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
        battleSubmissionId: battleSubmissionId || null,
        battleId: battle?.id || null,
        problemId,
        status: finalStatus,
        score,
        obtainedMarks,
        passedTestCases: passed,
        totalTestCases: testCases.length,
        executionTime: Math.round(maxTime),
        memoryUsed: maxMemory,
        provider: provider.name,
      });
      if (contestId && !battle) {
        io.to(`contest:${contestId}`).emit("leaderboard:update", { contestId, userId });
      }
    }
  } catch (err) {
    console.error(`[Submission ${submissionId}] Processing error:`, err);
    await prisma.submission.update({
      where: { id: submissionId },
      data: { status: SubmissionStatus.SYSTEM_ERROR, processedAt: new Date() },
    });
    if (battleSubmissionId) {
      await prisma.battleSubmission
        .update({
          where: { id: battleSubmissionId },
          data: { status: BattleSubmissionStatus.SYSTEM_ERROR },
        })
        .catch(() => {});
    }
    if (io) {
      io.to(`submission:${submissionId}`).emit("submission:result", {
        submissionId,
        battleSubmissionId: battleSubmissionId || null,
        battleId: battleId || null,
        problemId,
        status: SubmissionStatus.SYSTEM_ERROR,
        error: err instanceof Error ? err.message : "Processing failed",
        provider: provider.name,
      });
      if (battleId) {
        io.to(`battle:${battleId}`).emit("battle:updated", {
          battleId,
          action: "submitted",
          userId,
          status: SubmissionStatus.SYSTEM_ERROR,
          timestamp: new Date().toISOString(),
        });
      }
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

  if (priorAccepted === 0) {
    newProblemsSolved = problemsSolved + 1;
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

/**
 * Centralized post-processing for ACCEPTED submissions.
 * Updates student profile, practice progress, lab scores, lab participants,
 * academic leaderboard, streaks, and invalidates caches.
 * Uses a transaction for data integrity. Idempotent: safe to call multiple times
 * for the same submission (e.g., worker retries).
 *
 * Only called from processSubmissionAsync after a submission reaches ACCEPTED.
 * Run (dry-run) calls do NOT trigger this — only Submit does.
 */
export async function processAcceptedSubmission(params: {
  submissionId: string;
  userId: string;
  problemId: string;
  contestId?: string;
  obtainedMarks: number;
  passedTestCases: number;
  totalTestCases: number;
  executionTime: number;
  language: Language;
}) {
  const { submissionId, userId, problemId, contestId, obtainedMarks, passedTestCases, totalTestCases, executionTime, language } = params;

  // Use a transaction for all authoritative updates
  const result = await prisma.$transaction(async (tx) => {
    // 2. Get the student profile first (needed for SolvedProblem foreign key)
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, studentProfile: { select: { id: true } } },
    });
    if (!user || !user.studentProfile?.id) {
      return { isFirstAccept: false, studentProfileId: null as string | null };
    }

    const studentProfileId = user.studentProfile.id;

    // 1. Atomically record this problem as solved for this student when it
    // corresponds to a Problem row (FK constraint references Problem.id).
    const problemExists = await tx.problem.findUnique({
      where: { id: problemId },
      select: { id: true },
    });
    let isFirstAccept = false;
    if (problemExists) {
      try {
        await tx.solvedProblem.create({
          data: {
            studentId: studentProfileId,
            problemId,
            language,
          },
        });
        isFirstAccept = true;
      } catch {
        isFirstAccept = false;
      }
    } else {
      const priorQuestionAccept = await tx.submission.count({
        where: {
          userId,
          questionId: problemId,
          status: SubmissionStatus.ACCEPTED,
          id: { not: submissionId },
        },
      });
      isFirstAccept = priorQuestionAccept === 0;
    }

    // 3. Update StudentProfile counters (only count first acceptance per problem)
    if (isFirstAccept) {
      await tx.studentProfile.update({
        where: { id: studentProfileId },
        data: {
          totalSubmissions: { increment: 1 },
          acceptedSubmissions: { increment: 1 },
          problemsSolved: { increment: 1 },
          totalScore: { increment: Math.round(obtainedMarks) },
          lastSolvedAt: new Date(),
        },
      });
    } else {
      // Still count total submissions but not problems solved again
      await tx.studentProfile.update({
        where: { id: studentProfileId },
        data: {
          totalSubmissions: { increment: 1 },
        },
      });
    }

    // 4. Update or create PracticeProgress (only when Problem row exists to respect FK)
    if (problemExists) {
      const existingPractice = await tx.practiceProgress.findUnique({
        where: { studentId_problemId: { studentId: studentProfileId, problemId } },
      });

      if (existingPractice) {
        if (existingPractice.status !== "COMPLETED") {
          await tx.practiceProgress.update({
            where: { id: existingPractice.id },
            data: {
              status: "COMPLETED",
              bestScore: Math.max(existingPractice.bestScore, Math.round(obtainedMarks)),
              submissionCount: { increment: 1 },
              lastAttemptedAt: new Date(),
            },
          });
        } else {
          await tx.practiceProgress.update({
            where: { id: existingPractice.id },
            data: {
              bestScore: Math.max(existingPractice.bestScore, Math.round(obtainedMarks)),
              submissionCount: { increment: 1 },
              lastAttemptedAt: new Date(),
            },
          });
        }
      } else {
        await tx.practiceProgress.create({
          data: {
            studentId: studentProfileId,
            problemId,
            topic: "Practice",
            difficulty: "MEDIUM",
            status: "COMPLETED",
            bestScore: Math.round(obtainedMarks),
            submissionCount: 1,
            lastAttemptedAt: new Date(),
          },
        });
      }
    }

    // 5. Update LabScore (best score per problem per lab schedule)
    const submission = await tx.submission.findUnique({
      where: { id: submissionId },
      select: { labScheduleId: true, labAllocationId: true },
    });

    if (submission?.labScheduleId) {
      const existingLabScore = await tx.labScore.findUnique({
        where: {
          labScheduleId_studentId_problemId: {
            labScheduleId: submission.labScheduleId,
            studentId: studentProfileId,
            problemId,
          },
        },
      });

      if (existingLabScore) {
        await tx.labScore.update({
          where: { id: existingLabScore.id },
          data: {
            bestScore: Math.max(existingLabScore.bestScore, Math.round(obtainedMarks)),
            submissionCount: { increment: 1 },
            lastSubmittedAt: new Date(),
          },
        });
      } else {
        await tx.labScore.create({
          data: {
            labScheduleId: submission.labScheduleId,
            studentId: studentProfileId,
            programId: problemId,
            problemId,
            bestScore: Math.round(obtainedMarks),
            submissionCount: 1,
            lastSubmittedAt: new Date(),
          },
        });
      }

      // 6. Update LabParticipant programs completed and total score
      const participant = await tx.labParticipant.findUnique({
        where: { id: submission.labScheduleId }, // labParticipant.id == labScheduleId in some flows
      }) ?? await tx.labParticipant.findFirst({
        where: { labScheduleId: submission.labScheduleId, studentId: studentProfileId },
      });

      if (participant) {
        const alreadyCompleted = participant.programsCompleted > 0;
        const newlyCompleted = isFirstAccept && !alreadyCompleted;

        await tx.labParticipant.update({
          where: { id: participant.id },
          data: {
            programsCompleted: newlyCompleted ? { increment: 1 } : participant.programsCompleted,
            totalScore: { increment: isFirstAccept ? Math.round(obtainedMarks) : 0 },
            submissionCount: { increment: 1 },
            lastActivityAt: new Date(),
          },
        });
      }
    }

    // 7. Update CodingStreak
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let streak = await tx.codingStreak.findUnique({ where: { userId } });
    if (!streak) {
      await tx.codingStreak.create({
        data: { userId, currentStreak: 1, longestStreak: 1, lastSolvedDate: today },
      });
    } else {
      const last = streak.lastSolvedDate ? new Date(streak.lastSolvedDate) : null;
      let newStreak = streak.currentStreak;

      if (last) {
        const lastDay = new Date(last.getFullYear(), last.getMonth(), last.getDate());
        const diffDays = Math.floor((today.getTime() - lastDay.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays === 0) {
          // Already solved today - streak unchanged
        } else if (diffDays === 1) {
          newStreak = streak.currentStreak + 1;
        } else {
          newStreak = 1;
        }
      }

      const longest = Math.max(streak.longestStreak, newStreak);

      await tx.codingStreak.update({
        where: { userId },
        data: { currentStreak: newStreak, longestStreak: longest, lastSolvedDate: today },
      });
    }

    // 8. Academic/unified leaderboards aggregate live from StudentMaster, Submission, and SolvedProblem.
    // (LeaderboardEntry.contestId has a UUID FK referencing Contest.id, so non-contest "academic" sentinel must not be written here.)

    return { isFirstAccept, studentProfileId };
  });

  // 9. Synchronize laboratory completion records & invalidate caches immediately
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { syncStudentLabCompletions } = require("./labRecord.service");
    await syncStudentLabCompletions(userId);
  } catch (err) {
    logger.warn("[Submission] Lab completion sync failed", {
      submissionId,
      userId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  await Promise.all([
    invalidateCachePrefix(`student:dashboard:${userId}`),
    invalidateCachePrefix(`student:${userId}`),
    invalidateCachePrefix("lab-records:"),
    invalidateCachePrefix("leaderboard:"),
    invalidateCachePrefix("portal:"),
    invalidateCachePrefix("hod:"),
    invalidateCachePrefix("faculty:"),
    invalidateCachePrefix("placement:"),
  ]).catch(() => {});
  triggerPlacementRecalc("submission_accepted", { submissionId, userId });

  // 10. Broadcast via Socket.IO
  try {
    const io = getIo();
    if (io) {
      io.to(`user:${userId}`).emit("submission:accepted", {
        submissionId,
        userId,
        problemId,
        obtainedMarks,
        timestamp: new Date().toISOString(),
      });
      if (contestId) {
        io.to(`contest:${contestId}`).emit("leaderboard:update", {
          contestId,
          userId,
          problemId,
          marks: obtainedMarks,
          timestamp: new Date().toISOString(),
        });
      }
    }
  } catch {}

  return result;
}
