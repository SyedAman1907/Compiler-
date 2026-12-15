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
import {
  runCode,
  submitCode,
} from "@/services/compiler/compiler.service";
import { piston } from "@/services/compiler/piston.service";
import { enqueueSubmissionProcessing } from "@/services/submission.service";
import { getSubmissionQueue } from "@/queues/connection";
import { AuthRequest } from "@/middleware/auth";

const runCodeSchema = z.object({
  problemId: z.string().uuid("Invalid problem ID"),
  language: z.nativeEnum(Language),
  code: z.string().min(1, "Code is required").max(65536, "Code too large"),
  stdin: z.string().optional(),
});

const submitCodeSchema = z.object({
  problemId: z.string().uuid("Invalid problem ID"),
  language: z.nativeEnum(Language),
  code: z.string().min(1, "Code is required").max(65536, "Code too large"),
  stdin: z.string().optional(),
});

const getSubmissionSchema = z.object({
  submissionId: z.string().uuid("Invalid submission ID"),
});

/**
 * GET /api/compiler/health
 * Check Piston execution engine health.
 */
export async function compilerHealth(_req: Request, res: Response, next: NextFunction) {
  try {
    const health = await piston.healthCheck();
    res.json({
      success: true,
      data: {
        provider: "piston",
        configured: piston.isConfigured(),
        ...health,
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/compiler/languages
 * List supported programming languages.
 */
export async function listLanguages(_req: Request, res: Response, next: NextFunction) {
  try {
    if (!piston.isConfigured()) {
      res.json({
        success: true,
        data: {
          configured: false,
          languages: [],
          message: "Piston not configured. Set PISTON_API_URL.",
        },
      });
      return;
    }
    const runtimes: { language: string; version: string; aliases: string[] }[] =
      await piston.getRuntimes();
    const supportedLanguages = [
      "c",
      "c++",
      "java",
      "python",
      "javascript",
      "typescript",
      "go",
      "rust",
      "csharp",
      "sqlite3",
    ];
    const filtered = runtimes.filter((r: { language: string }) =>
      supportedLanguages.includes(r.language)
    );
    res.json({
      success: true,
      data: {
        configured: true,
        languages: filtered.map(
          (r: { language: string; version: string; aliases: string[] }) => ({
            language: r.language,
            version: r.version,
            aliases: r.aliases,
          })
        ),
        count: filtered.length,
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
export async function runCodeHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    const data = runCodeSchema.parse(req.body);
    const userId = authReq.user?.id;

    if (!userId) {
      throw new ApiError("Authentication required", 401);
    }

    const result = await runCode(
      piston,
      data.problemId,
      data.language,
      data.code,
      data.stdin
    );

    res.json({
      success: true,
      data: {
        submissionId: result.submissionId,
        status: result.status,
        score: result.score,
        totalTestCases: result.totalTestCases,
        passedTestCases: result.passedTestCases,
        executionTime: result.executionTime,
        memoryUsed: result.memoryUsed,
        testResults: result.testResults,
        compileOutput: result.compileOutput,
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
    const data = submitCodeSchema.parse(req.body);
    const userId = authReq.user?.id;

    if (!userId) {
      throw new ApiError("Authentication required", 401);
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { isSuspended: true },
    });
    if (user?.isSuspended) {
      throw new ApiError("Account is suspended", 403);
    }

    const submission = await prisma.submission.create({
      data: {
        userId,
        problemId: data.problemId,
        language: data.language,
        code: data.code,
        status: SubmissionStatus.QUEUED,
        score: 0,
        totalTestCases: 0,
        passedTestCases: 0,
        contestId: null,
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
        testResults: { orderBy: { createdAt: "asc" } },
        problem: { select: { id: true, title: true, slug: true } },
        user: { select: { id: true, fullName: true, registrationNumber: true } },
      },
    });

    if (!submission) throw new ApiError("Submission not found", 404);

    if (
      submission.userId !== authReq.user?.id &&
      authReq.user?.role !== "SUPER_ADMIN" &&
      authReq.user?.role !== "CLUB_MEMBER"
    ) {
      throw new ApiError("Not authorized to view this submission", 403);
    }

    res.json({ success: true, data: submission });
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

export const compilerController = {
  compilerHealth,
  listLanguages,
  runCode: runCodeHandler,
  submitCode: submitCodeHandler,
  getSubmission,
  queueStatus,
};
