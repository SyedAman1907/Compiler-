/**
 * Compiler Controller - CYNEX CodeArena
 *
 * REST endpoints for Piston-backed code execution.
 * All arbitrary code execution is delegated to Piston (Isolate sandbox).
 * Never executed inside Express/Node.js.
 */

import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { SubmissionStatus, Language } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";
import crypto from "crypto";
import { getExecutionProvider } from "@/services/compiler/execution-router";
import { e2bCompiler } from "@/services/compiler/e2b.provider";
import {
  classifyErrorCategory,
  compareOutputs,
  summarizeTestBreakdown,
} from "@/services/compiler/outputComparator";
import { assertAssessmentNotLocked } from "@/services/assessmentPolicy.service";
import { assertStudentLabProgramAccess } from "@/services/labSessionAccess.service";
import { enqueueSubmissionProcessing } from "@/services/submission.service";
import { getSubmissionQueue } from "@/queues/connection";
import { resolveQuestion, submissionLinks } from "@/services/questionResolver.service";
import { AuthRequest } from "@/middleware/auth";
import jwt from "jsonwebtoken";
import { env } from "@/config/env";
import { normalizedPrismaLanguageSchema } from "@/utils/language";

const runCodeSchema = z.object({
  problemId: z.string().uuid("Invalid problem ID").optional(),
  language: normalizedPrismaLanguageSchema,
  code: z.string().min(1, "Code is required").max(65536, "Code too large"),
  stdin: z.string().max(65536, "Input too large").optional(),
  labMode: z.boolean().optional(),
  subjectCode: z.string().max(32).optional(),
  battleId: z.string().uuid().optional(),
  contestId: z.string().uuid().optional(),
});

const submitCodeSchema = z.object({
  problemId: z.string().uuid("Invalid problem ID"),
  language: normalizedPrismaLanguageSchema,
  code: z.string().min(1, "Code is required").max(65536, "Code too large"),
  stdin: z.string().max(65536, "Input too large").optional(),
  labMode: z.boolean().optional(),
  subjectCode: z.string().max(32).optional(),
  battleId: z.string().uuid().optional(),
  contestId: z.string().uuid().optional(),
});

const getSubmissionSchema = z.object({
  submissionId: z.string().uuid("Invalid submission ID"),
});

/**
 * GET /api/compiler/health
 * Check Piston execution engine health.
 */
// Prevent duplicate identical submissions within 5 seconds
const recentRuns = new Map<string, number>();

function getActiveDemoAllowlist(): string | undefined {
  const provider = (process.env.COMPILER_PROVIDER || "judge0").toLowerCase();
  if (
    (provider === "judge0" || provider === "e2b") &&
    process.env.COMPILER_REQUIRE_DEMO_ALLOWLIST !== "true"
  ) {
    return undefined;
  }
  return process.env.COMPILER_DEMO_ALLOWLIST?.trim() || undefined;
}

export async function compilerHealth(req: Request, res: Response, next: NextFunction) {
  try {
    const provider = getExecutionProvider();
    const health = await provider.healthCheck();

    let authorizedForUser = true;
    const rawAllowlist = getActiveDemoAllowlist();
    if (rawAllowlist) {
      const token = req.cookies?.accessToken || req.headers.authorization?.split(" ")[1];
      if (token) {
        try {
          const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as {
            userId: string;
            email: string;
            role: string;
          };
          if (decoded.role !== "ADMIN" && decoded.role !== "SUPER_ADMIN") {
            const allowed = rawAllowlist
              .split(",")
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean);
            const dbUser = await prisma.user.findUnique({
              where: { id: decoded.userId },
              select: { email: true, registrationNumber: true },
            });
            const candidates = [
              decoded.email?.toUpperCase(),
              dbUser?.email?.toUpperCase(),
              dbUser?.registrationNumber?.toUpperCase(),
            ].filter(Boolean) as string[];
            authorizedForUser = candidates.some((c) => allowed.includes(c));
          }
        } catch {
          // Ignore invalid/expired token on public health endpoint
        }
      }
    }

    res.json({
      success: true,
      data: {
        ...health,
        authorizedForUser,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function listLanguages(_req: Request, res: Response, next: NextFunction) {
  try {
    const provider = getExecutionProvider();
    const health = await provider.healthCheck();
    res.json({
      success: true,
      data: {
        provider: provider.name,
        configured: health.configured,
        healthy: health.healthy,
        languages: health.languages.map((lang) => ({ language: lang, version: "sandbox" })),
        count: health.languages.length,
        message: health.message,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/compiler/run
 * Run code without saving (dry run).
 */
async function assertDemoAllowlisted(authReq: AuthRequest) {
  const raw = getActiveDemoAllowlist();
  if (!raw) return;
  const role = authReq.user?.role;
  if (role === "ADMIN" || role === "SUPER_ADMIN") return;
  const allowed = raw
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  let regNo = authReq.user?.registrationNumber || null;
  let email = authReq.user?.email || null;
  if (!regNo && authReq.user?.id) {
    const dbUser = await prisma.user.findUnique({
      where: { id: authReq.user.id },
      select: { email: true, registrationNumber: true },
    });
    if (dbUser) {
      email = dbUser.email || email;
      regNo = dbUser.registrationNumber || regNo;
    }
  }

  const idCandidates = [
    email?.toUpperCase(),
    regNo?.toUpperCase(),
  ].filter(Boolean) as string[];
  if (!idCandidates.some((c) => allowed.includes(c))) {
    throw new ApiError(
      "Code execution is currently restricted to authorized demonstration accounts.",
      403
    );
  }
}

export async function runCodeHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    const data = runCodeSchema.parse(req.body);
    const userId = authReq.user?.id;

    if (!userId) {
      throw new ApiError("Authentication required", 401);
    }
    if (authReq.user?.role === "STUDENT") {
      await assertAssessmentNotLocked(userId);
      await assertStudentLabProgramAccess({
        userId,
        problemId: data.problemId,
        subjectCode: data.subjectCode,
        isLabContext: Boolean(data.labMode),
        battleId: data.battleId,
        contestId: data.contestId,
      });
    }
    await assertDemoAllowlisted(authReq);

    const dedupeKey = crypto
      .createHash("sha256")
      .update(`${userId}:${data.language}:${data.code}:${data.stdin || ""}`)
      .digest("hex");
    const lastRun = recentRuns.get(dedupeKey);
    if (lastRun && Date.now() - lastRun < 4000) {
      throw new ApiError("Duplicate run request detected. Please wait a moment.", 429);
    }
    recentRuns.set(dedupeKey, Date.now());
    if (recentRuns.size > 500) {
      const firstKey = recentRuns.keys().next().value;
      if (firstKey) recentRuns.delete(firstKey);
    }

    const provider = getExecutionProvider();
    if (userId && authReq.user?.role === "STUDENT") {
      await assertAssessmentNotLocked(userId);
    }
    if (!provider.isConfigured()) {
      throw new ApiError(
        "Compiler execution is temporarily unavailable. Please try again later.",
        503
      );
    }

    if (!data.problemId) {
      const outcome = await provider.execute({
        language: data.language,
        code: data.code,
        stdin: data.stdin || "",
        timeoutMs: Number(process.env.COMPILER_RUN_TIMEOUT_MS || 5000),
        memoryLimitMb: Number(process.env.COMPILER_MEMORY_LIMIT_MB || 256),
      });

      res.json({
        success: true,
        data: {
          provider: outcome.provider,
          image: outcome.image,
          status: outcome.status,
          stdout: outcome.stdout,
          stderr: outcome.stderr,
          compileOutput: outcome.compileOutput,
          exitCode: outcome.exitCode,
          executionTime: outcome.executionTimeMs,
          memoryUsed: outcome.memoryUsedKb,
          timedOut: outcome.timedOut,
          artifacts: outcome.artifacts || [],
        },
      });
      return;
    }

    const question = await resolveQuestion(data.problemId, {
      requirePublished: false,
      includeHidden: false,
    });

    if (data.stdin !== undefined || question.testCases.length === 0) {
      const outcome = await provider.execute({
        language: data.language,
        code: data.code,
        stdin: data.stdin ?? question.testCases[0]?.input ?? "",
        timeoutMs: question.maxTimeLimit,
        memoryLimitMb: question.maxMemoryLimit,
      });
      res.json({
        success: true,
        data: {
          provider: outcome.provider,
          status: outcome.status,
          stdout: outcome.stdout,
          stderr: outcome.stderr,
          compileOutput: outcome.compileOutput,
          exitCode: outcome.exitCode,
          executionTime: outcome.executionTimeMs,
          memoryUsed: outcome.memoryUsedKb,
          timedOut: outcome.timedOut,
          artifacts: outcome.artifacts || [],
        },
      });
      return;
    }

    // Look up configured evaluation method/tolerance so Run matches Submit identically
    const evalMeta =
      question.kind === "question"
        ? await prisma.question.findUnique({
            where: { id: question.id },
            select: { evaluationMethod: true, evaluationTolerance: true },
          })
        : null;
    const evaluationMethod = evalMeta?.evaluationMethod || "EXACT";
    const evaluationTolerance = Number(evalMeta?.evaluationTolerance ?? 0.01);

    const testResults = [];
    let passedTestCases = 0;
    let totalExecTime = 0;
    let overallStatus: SubmissionStatus = SubmissionStatus.ACCEPTED;
    let compileOutput: string | null = null;

    for (const tc of question.testCases) {
      const outcome = await provider.execute({
        language: data.language,
        code: data.code,
        stdin: tc.input,
        timeoutMs: question.maxTimeLimit,
        memoryLimitMb: question.maxMemoryLimit,
        evaluationMethod,
      });
      totalExecTime = Math.max(totalExecTime, outcome.executionTimeMs);
      if (outcome.status === SubmissionStatus.COMPILATION_ERROR) {
        overallStatus = SubmissionStatus.COMPILATION_ERROR;
        compileOutput = outcome.compileOutput || outcome.stderr;
        break;
      }
      const passed =
        outcome.status === SubmissionStatus.ACCEPTED &&
        compareOutputs(
          outcome.stdout,
          tc.expectedOutput,
          evaluationMethod,
          evaluationTolerance
        );
      if (passed) passedTestCases++;
      else if (overallStatus === SubmissionStatus.ACCEPTED) {
        overallStatus = outcome.status === SubmissionStatus.ACCEPTED ? SubmissionStatus.WRONG_ANSWER : outcome.status;
      }
      testResults.push({
        testCaseId: tc.id,
        passed,
        status: passed ? SubmissionStatus.ACCEPTED : outcome.status === SubmissionStatus.ACCEPTED ? SubmissionStatus.WRONG_ANSWER : outcome.status,
        executionTime: outcome.executionTimeMs,
        output: outcome.stdout,
        error: outcome.stderr || null,
      });
    }

    res.json({
      success: true,
      data: {
        provider: provider.name,
        status: overallStatus,
        evaluationVerdict: overallStatus,
        errorCategory: classifyErrorCategory(overallStatus),
        stdout: testResults.map((t, i) => `Case ${i + 1}: ${t.passed ? "PASSED" : t.status}\n${t.output}`).join("\n---\n"),
        totalTestCases: question.testCases.length,
        passedTestCases,
        executionTime: totalExecTime,
        compileOutput,
        testResults,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/compiler/submit
 * Submit code for evaluation and persist results.
 */
export async function submitCodeHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    await assertDemoAllowlisted(authReq);
    const data = submitCodeSchema.parse(req.body);
    const userId = authReq.user?.id;

    if (!userId) {
      throw new ApiError("Authentication required", 401);
    }
    let labAccessResult: { activeSessionId: string | null } = { activeSessionId: null };
    if (authReq.user?.role === "STUDENT") {
      await assertAssessmentNotLocked(userId);
      labAccessResult = await assertStudentLabProgramAccess({
        userId,
        problemId: data.problemId,
        subjectCode: data.subjectCode,
        isLabContext: Boolean(data.labMode),
        battleId: data.battleId,
        contestId: data.contestId,
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { isSuspended: true },
    });
    if (user?.isSuspended) {
      throw new ApiError("Account is suspended", 403);
    }

    const question = await resolveQuestion(data.problemId, {
      requirePublished: false,
      includeHidden: false,
    });
    const { problemId, questionId } = submissionLinks(question.kind, question.id);

    // Prevent duplicate submissions from rapid double-clicks within 5s
    const dupHash = crypto
      .createHash("sha256")
      .update(`${userId}:${data.problemId}:${data.language}:${data.code}`)
      .digest("hex");
    const lastTs = recentRuns.get(dupHash) || 0;
    if (Date.now() - lastTs < 5000) {
      throw new ApiError("Duplicate submission ignored. Please wait a moment.", 429);
    }
    recentRuns.set(dupHash, Date.now());

    // Version resubmissions cleanly & link subject-specific LabAllocation for assigned faculty review
    const [priorCount, questionSubj, studentUser] = await Promise.all([
      prisma.submission.count({
        where: {
          userId,
          ...(questionId ? { questionId } : problemId ? { problemId } : {}),
        },
      }),
      questionId
        ? prisma.question.findUnique({
            where: { id: questionId },
            select: { subject: { select: { code: true } } },
          })
        : Promise.resolve(null),
      prisma.user.findUnique({
        where: { id: userId },
        select: { registrationNumber: true },
      }),
    ]);

    const subjCode = questionSubj?.subject?.code?.toUpperCase() || null;
    const matchedAlloc =
      studentUser?.registrationNumber && subjCode
        ? await prisma.labAllocation.findFirst({
            where: {
              isActive: true,
              subjectCode: subjCode,
              student: { registrationNumber: studentUser.registrationNumber },
            },
            select: { id: true, facultyId: true },
          })
        : null;

    const submission = await prisma.submission.create({
      data: {
        userId,
        problemId,
        questionId,
        language: data.language,
        code: data.code,
        status: SubmissionStatus.QUEUED,
        score: 0,
        obtainedMarks: 0,
        totalTestCases: 0,
        passedTestCases: 0,
        contestId: null,
        version: priorCount + 1,
        facultyReviewStatus: "PENDING_REVIEW",
        decisionEditCount: 0,
        labAllocationId: matchedAlloc?.id || null,
        facultyAllocationId: matchedAlloc?.facultyId || null,
        labScheduleId: labAccessResult.activeSessionId || null,
      },
    });

    const job = await enqueueSubmissionProcessing({
      submissionId: submission.id,
      code: data.code,
      language: data.language,
      problemId: data.problemId,
      userId,
      contestId: undefined,
    });

    res.status(202).json({
      success: true,
      data: {
        submissionId: submission.id,
        status: SubmissionStatus.QUEUED,
        queued: job?.queued ?? false,
        jobId: job?.jobId ?? null,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/compiler/submissions/:id
 * Get submission result.
 */
export async function getSubmission(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    const { submissionId } = getSubmissionSchema.parse(req.params);

    const submission = await prisma.submission.findUnique({
      where: { id: submissionId },
      include: {
        testResults: {
          orderBy: { createdAt: "asc" },
          include: {
            testCase: {
              select: { isHidden: true, isSample: true, marks: true, input: true, expectedOutput: true },
            },
          },
        },
        problem: { select: { id: true, title: true, slug: true, marks: true } },
        question: { select: { id: true, title: true, slug: true, marks: true, maxMarks: true } },
        user: { select: { id: true, fullName: true, registrationNumber: true } },
      },
    });

    if (!submission) throw new ApiError("Submission not found", 404);

    if (
      submission.userId !== authReq.user?.id &&
      authReq.user?.role !== "SUPER_ADMIN" &&
      authReq.user?.role !== "ADMIN" &&
      authReq.user?.role !== "FACULTY" &&
      authReq.user?.role !== "CLUB_MEMBER"
    ) {
      throw new ApiError("Not authorized to view this submission", 403);
    }

    const isStaff =
      authReq.user?.role === "SUPER_ADMIN" ||
      authReq.user?.role === "ADMIN" ||
      authReq.user?.role === "FACULTY";
    const breakdown = summarizeTestBreakdown(submission.testResults);
    const maxMarks = Number(
      submission.question?.maxMarks ?? submission.question?.marks ?? submission.problem?.marks ?? 100
    );
    const sanitized = {
      ...submission,
      obtainedMarks: Number(submission.obtainedMarks ?? submission.score ?? 0),
      maxMarks,
      evaluationVerdict: submission.status,
      errorCategory: classifyErrorCategory(submission.status),
      publicPassed: breakdown.publicPassed,
      publicTotal: breakdown.publicTotal,
      hiddenPassed: breakdown.hiddenPassed,
      hiddenTotal: breakdown.hiddenTotal,
      testResults: submission.testResults.map((tr) => {
        const hidden = Boolean(tr.testCase?.isHidden);
        return {
          id: tr.id,
          testCaseId: tr.testCaseId,
          passed: tr.passed,
          status: tr.status,
          isHidden: hidden,
          isSample: Boolean(tr.testCase?.isSample),
          marks: Number(tr.testCase?.marks ?? 0),
          executionTime: tr.executionTime,
          output: !isStaff && hidden ? null : tr.output,
          error: !isStaff && hidden ? null : tr.error,
          // Never expose hidden test inputs or expected outputs to students
          ...(isStaff
            ? {
                input: tr.testCase?.input ?? null,
                expectedOutput: tr.testCase?.expectedOutput ?? null,
              }
            : {}),
        };
      }),
    };

    res.json({ success: true, data: sanitized });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/compiler/queue/status
 * Queue status (admin only).
 */
export async function queueStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    if (
      authReq.user?.role !== "ADMIN" &&
      authReq.user?.role !== "SUPER_ADMIN" &&
      authReq.user?.role !== "CLUB_MEMBER"
    ) {
      throw new ApiError("Admin access required", 403);
    }

    const queue = await getSubmissionQueue();

    if (!queue) {
      res.json({
        success: true,
        data: { available: false, message: "Redis queue unavailable" },
      });
      return;
    }

    const [waiting, active, completed, failed] = await Promise.all([
      queue.getWaitingCount(),
      queue.getActiveCount(),
      queue.getCompletedCount(),
      queue.getFailedCount(),
    ]);

    res.json({
      success: true,
      data: {
        available: true,
        waiting,
        active,
        completed,
        failed,
        total: waiting + active + completed + failed,
      },
    });
  } catch (err) {
    next(err);
  }
}

import { dockerCompiler } from "@/services/compiler/docker.provider";
import os from "os";

export async function monitoringHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const activeProvider = getExecutionProvider();
    const isJudge0 = activeProvider.name === "judge0";
    const isE2b = activeProvider.name === "e2b";
    const [engineMetrics, providerHealth, queue] = await Promise.all([
      isJudge0
        ? Promise.resolve(null)
        : isE2b
        ? Promise.resolve(e2bCompiler.getMetrics())
        : dockerCompiler.getMetrics().catch(() => null),
      isJudge0 || isE2b ? activeProvider.healthCheck().catch(() => null) : Promise.resolve(null),
      getSubmissionQueue(),
    ]);
    let queueStats = { available: false, waiting: 0, active: 0, completed: 0, failed: 0 };
    if (queue) {
      const [waiting, active, completed, failed] = await Promise.all([
        queue.getWaitingCount(),
        queue.getActiveCount(),
        queue.getCompletedCount(),
        queue.getFailedCount(),
      ]);
      queueStats = { available: true, waiting, active, completed, failed };
    }
    const totalMem = os.totalmem();
    const freeMem = os.freemem();

    if (isJudge0) {
      const compilerAvailable = Boolean(
        providerHealth?.healthy &&
          providerHealth?.executionEnabled &&
          process.env.COMPILER_EXECUTION_ENABLED === "true"
      );
      res.json({
        success: true,
        data: {
          provider: "judge0",
          activeTunnelProvider: "Hosted Judge0 CE & Extra CE",
          cloudflareStatus: "Not Required (Cloud)",
          sshFallbackStatus: "Not Required (Cloud)",
          connectionType: "HTTPS Cloud API",
          environmentMode: process.env.NODE_ENV === "production" ? "Production" : "Development",
          compilerAvailable,
          lastConnectivityCheckAt: new Date().toISOString(),
          engineReachable: Boolean(providerHealth?.healthy),
          engine: providerHealth,
          redisQueue: queueStats,
          host: {
            cpuCount: os.cpus().length,
            loadAvg1m: Number(os.loadavg()[0].toFixed(2)),
            memoryUsedPercent: Math.round(((totalMem - freeMem) / totalMem) * 100),
          },
        },
      });
      return;
    }

    const engineUrl = process.env.COMPILER_ENGINE_URL || "";
    const isCloudflare = engineUrl.includes("trycloudflare.com");
    const isSshFallback = engineUrl.includes("lhr.life") || engineUrl.includes("localhost.run");
    const isHttps = engineUrl.startsWith("https://");
    const reachable = Boolean(engineMetrics);
    const compilerAvailable = Boolean(
      reachable &&
        engineMetrics?.executionEnabled &&
        process.env.COMPILER_EXECUTION_ENABLED === "true"
    );

    res.json({
      success: true,
      data: {
        provider: "docker",
        activeTunnelProvider: isCloudflare
          ? "Cloudflare Quick Tunnel"
          : isSshFallback
          ? "localhost.run SSH Fallback"
          : isHttps
          ? "HTTPS Remote Engine"
          : "Local Docker Engine",
        cloudflareStatus: isCloudflare
          ? reachable
            ? "Connected"
            : "Unreachable"
          : isSshFallback
          ? "Degraded / Fallback Active"
          : "Inactive",
        sshFallbackStatus: isSshFallback
          ? reachable
            ? "Connected"
            : "Unreachable"
          : "Standby",
        connectionType: isCloudflare
          ? "Cloudflare Tunnel"
          : isSshFallback
          ? "localhost.run SSH Tunnel"
          : isHttps
          ? "HTTPS Remote Engine"
          : "Local Docker Engine",
        environmentMode: process.env.COMPILER_DEMO_ALLOWLIST?.trim()
          ? "Restricted Demonstration"
          : process.env.NODE_ENV === "production"
          ? "Production"
          : "Development",
        compilerAvailable,
        lastConnectivityCheckAt: new Date().toISOString(),
        engineReachable: reachable,
        engine: engineMetrics,
        redisQueue: queueStats,
        host: {
          cpuCount: os.cpus().length,
          loadAvg1m: Number(os.loadavg()[0].toFixed(2)),
          memoryUsedPercent: Math.round(((totalMem - freeMem) / totalMem) * 100),
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function pauseExecutionHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const data = await dockerCompiler.setPaused(true);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function resumeExecutionHandler(_req: Request, res: Response, next: NextFunction) {
  try {
    const data = await dockerCompiler.setPaused(false);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function cancelQueuedJobHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const queue = await getSubmissionQueue();
    if (!queue) throw new ApiError("Queue unavailable", 503);
    const job = await queue.getJob(req.params.jobId);
    if (!job) throw new ApiError("Job not found", 404);
    await job.remove();
    res.json({ success: true, data: { cancelled: req.params.jobId } });
  } catch (err) {
    next(err);
  }
}

export async function cancelMyQueuedJobHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    const userId = authReq.user?.id;
    if (!userId) throw new ApiError("Authentication required", 401);
    const queue = await getSubmissionQueue();
    if (!queue) throw new ApiError("Queue unavailable", 503);
    const job = await queue.getJob(req.params.jobId);
    if (!job) throw new ApiError("Job not found", 404);
    if (job.data?.userId !== userId && authReq.user?.role !== "ADMIN" && authReq.user?.role !== "SUPER_ADMIN") {
      throw new ApiError("Not authorized to cancel this job", 403);
    }
    await job.remove();
    res.json({ success: true, data: { cancelled: req.params.jobId } });
  } catch (err) {
    next(err);
  }
}

const interactiveOwners = new Map<string, string>();

function getEngineBaseAndKey() {
  const url = (process.env.COMPILER_ENGINE_URL || "http://localhost:4000").replace(/\/$/, "");
  const key = process.env.COMPILER_ENGINE_API_KEY || "";
  if (process.env.COMPILER_EXECUTION_ENABLED !== "true" || !url || !key) {
    throw new ApiError("Compiler execution is temporarily unavailable. Please try again later.", 503);
  }
  return { url, key };
}

export async function interactiveStartHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    const userId = authReq.user?.id;
    if (!userId) throw new ApiError("Authentication required", 401);
    await assertDemoAllowlisted(authReq);
    const data = runCodeSchema.parse(req.body);
    const provider = getExecutionProvider();
    if (userId && authReq.user?.role === "STUDENT") {
      await assertAssessmentNotLocked(userId);
      await assertStudentLabProgramAccess({
        userId,
        problemId: data.problemId,
        subjectCode: data.subjectCode,
        isLabContext: Boolean(data.labMode),
        battleId: data.battleId,
        contestId: data.contestId,
      });
    }

    if (provider.name === "judge0") {
      const outcome = await provider.execute({
        language: data.language,
        code: data.code,
        stdin: data.stdin || "",
        timeoutMs: 10_000,
        memoryLimitMb: 256,
      });

      const chunks: Array<{ seq: number; stream: "stdout" | "stderr"; text: string }> = [];
      if (outcome.stdout) {
        chunks.push({ seq: chunks.length, stream: "stdout", text: outcome.stdout });
      }
      if (outcome.stderr) {
        chunks.push({ seq: chunks.length, stream: "stderr", text: outcome.stderr });
      }

      const mappedStatus =
        outcome.status === SubmissionStatus.COMPILATION_ERROR
          ? "COMPILATION_ERROR"
          : outcome.status === SubmissionStatus.TIME_LIMIT_EXCEEDED
          ? "TIMED_OUT"
          : outcome.status === SubmissionStatus.RUNTIME_ERROR
          ? "RUNTIME_ERROR"
          : outcome.status === SubmissionStatus.SYSTEM_ERROR
          ? "INFRASTRUCTURE_ERROR"
          : "COMPLETED";

      res.json({
        success: true,
        data: {
          sessionId: null,
          status: mappedStatus,
          compileOutput: outcome.compileOutput,
          chunks,
          nextCursor: chunks.length,
          exitCode: outcome.exitCode,
          artifacts: outcome.artifacts || [],
          executionTimeMs: outcome.executionTimeMs,
        },
      });
      return;
    }

    if (provider.name === "e2b") {
      const started = await e2bCompiler.startInteractiveSession({
        userId,
        language: data.language,
        code: data.code,
      });
      if (started.sessionId) {
        interactiveOwners.set(started.sessionId, userId);
        setTimeout(() => interactiveOwners.delete(started.sessionId!), 150_000).unref();
      }
      res.json({ success: true, data: started });
      return;
    }

    const { url, key } = getEngineBaseAndKey();

    const resp = await fetch(`${url}/interactive/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-compiler-api-key": key },
      body: JSON.stringify({ language: data.language, code: data.code }),
      signal: AbortSignal.timeout(15000),
    });
    if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
      throw new ApiError("Compiler execution is temporarily unavailable. Please try again later.", 503);
    }
    const json = (await resp.json()) as any;
    if (!resp.ok || !json?.success) {
      throw new ApiError(json?.error || "Failed to start interactive session", resp.status >= 400 ? resp.status : 503);
    }
    if (json.data?.sessionId) {
      interactiveOwners.set(json.data.sessionId, userId);
      setTimeout(() => interactiveOwners.delete(json.data.sessionId), 120_000).unref();
    }
    res.json({ success: true, data: json.data });
  } catch (err) {
    next(err);
  }
}

export async function interactiveOutputHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    const userId = authReq.user?.id;
    if (!userId) throw new ApiError("Authentication required", 401);
    const { sessionId } = req.params;
    const knownOwner = interactiveOwners.get(sessionId);
    if (knownOwner && knownOwner !== userId) {
      throw new ApiError("Unauthorized access to interactive session", 403);
    }
    const cursor = Number(req.query.cursor || 0);
    if (getExecutionProvider().name === "e2b") {
      const out = e2bCompiler.getSessionOutput(sessionId, userId, cursor);
      res.json({ success: true, data: out });
      return;
    }
    if (!knownOwner) {
      throw new ApiError("Interactive session not found or expired", 404);
    }
    const { url, key } = getEngineBaseAndKey();
    let resp: globalThis.Response;
    try {
      resp = await fetch(`${url}/interactive/${sessionId}/output?cursor=${cursor}`, {
        headers: { "x-compiler-api-key": key },
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new ApiError("Compiler execution is temporarily unavailable. Please try again later.", 503);
    }
    if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
      throw new ApiError("Compiler execution is temporarily unavailable. Please try again later.", 503);
    }
    const json = (await resp.json()) as any;
    res.status(resp.status).json(json);
  } catch (err) {
    next(err);
  }
}

export async function interactiveStdinHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    const userId = authReq.user?.id;
    if (!userId) throw new ApiError("Authentication required", 401);
    if (authReq.user?.role === "STUDENT") {
      await assertAssessmentNotLocked(userId);
    }
    const { sessionId } = req.params;
    const knownOwner = interactiveOwners.get(sessionId);
    if (knownOwner && knownOwner !== userId) {
      throw new ApiError("Unauthorized access to interactive session", 403);
    }
    const input = String(req.body?.input ?? "");
    if (input.length > 16384) throw new ApiError("Input too large", 400);
    if (getExecutionProvider().name === "e2b") {
      const result = await e2bCompiler.sendSessionStdin(
        sessionId,
        userId,
        input,
        Boolean(req.body?.eof)
      );
      res.json({ success: true, data: result });
      return;
    }
    if (!knownOwner) {
      throw new ApiError("Interactive session not found or expired", 404);
    }
    const { url, key } = getEngineBaseAndKey();
    const resp = await fetch(`${url}/interactive/${sessionId}/stdin`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-compiler-api-key": key },
      body: JSON.stringify({ input, eof: Boolean(req.body?.eof) }),
      signal: AbortSignal.timeout(8000),
    });
    if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
      throw new ApiError("Compiler execution is temporarily unavailable. Please try again later.", 503);
    }
    const json = (await resp.json()) as any;
    res.status(resp.status).json(json);
  } catch (err) {
    next(err);
  }
}

export async function interactiveStopHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    const userId = authReq.user?.id;
    const { sessionId } = req.params;
    if (interactiveOwners.get(sessionId) !== userId) {
      res.json({ success: true, data: { stopped: true } });
      return;
    }
    if (getExecutionProvider().name === "e2b") {
      await e2bCompiler.terminateSession(sessionId, "STOPPED");
      interactiveOwners.delete(sessionId);
      res.json({ success: true, data: { stopped: true } });
      return;
    }
    const { url, key } = getEngineBaseAndKey();
    const resp = await fetch(`${url}/interactive/${sessionId}/stop`, {
      method: "POST",
      headers: { "x-compiler-api-key": key },
      signal: AbortSignal.timeout(8000),
    });
    if (resp.status === 404) {
      res.json({ success: true, data: { stopped: true } });
      return;
    }
    if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
      throw new ApiError("Compiler execution is temporarily unavailable. Please try again later.", 503);
    }
    const json = (await resp.json()) as any;
    res.status(resp.status).json(json);
  } catch (err) {
    next(err);
  }
}

export const compilerController = {
  compilerHealth,
  listLanguages,
  runCode: runCodeHandler,
  submitCode: submitCodeHandler,
  getSubmission,
  queueStatus,
  monitoring: monitoringHandler,
  pauseExecution: pauseExecutionHandler,
  resumeExecution: resumeExecutionHandler,
  cancelQueuedJob: cancelQueuedJobHandler,
  cancelMyQueuedJob: cancelMyQueuedJobHandler,
  interactiveStart: interactiveStartHandler,
  interactiveOutput: interactiveOutputHandler,
  interactiveStdin: interactiveStdinHandler,
  interactiveStop: interactiveStopHandler,
};
