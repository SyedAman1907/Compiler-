import { Request, Response, NextFunction } from "express";
import { AuthRequest } from "../middleware/auth";
import { ApiError } from "../middleware/error";
import { prisma } from "../lib/prisma";
import { SubmissionStatus, Language } from "@prisma/client";
import { z } from "zod";

import { normalizedPrismaLanguageSchema } from "@/utils/language";
import { assertAssessmentNotLocked } from "@/services/assessmentPolicy.service";

const submitContestCodeSchema = z.object({
  problemId: z.string().uuid("Invalid problem ID"),
  language: normalizedPrismaLanguageSchema,
  code: z.string().min(1, "Code is required").max(65536, "Code too large"),
  stdin: z.string().max(65536, "Input too large").optional(),
});

/**
 * Student: Submit a solution to a contest problem during a LIVE contest.
 */
export async function submitContestCodeHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const data = submitContestCodeSchema.parse(req.body);
    const userId = req.user!.id;

    const contest = await prisma.contest.findUnique({
      where: { id: contestId },
      select: {
        id: true,
        status: true,
        antiCheatingEnabled: true,
        submissionLimitPerProblem: true,
        contestLeadId: true,
      },
    });
    if (!contest) throw new ApiError("Contest not found", 404);
    if (contest.status !== "LIVE") {
      throw new ApiError("Submissions are only accepted during a live contest", 400);
    }
    if (contest.contestLeadId === userId) {
      throw new ApiError("Contest leads cannot submit to their own contest", 403);
    }

    // Verify registration
    const registration = await prisma.contestRegistration.findUnique({
      where: { contestId_userId: { contestId, userId } },
    });
    if (!registration) {
      throw new ApiError("You must register for this contest before submitting", 403);
    }

    // Verify problem is part of this contest
    const contestProblem = await prisma.contestProblem.findUnique({
      where: { contestId_problemId: { contestId, problemId: data.problemId } },
      select: {
        id: true,
        problemId: true,
        marks: true,
        submissionLimit: true,
        isHidden: true,
      },
    });
    if (!contestProblem) {
      throw new ApiError("Problem is not part of this contest", 400);
    }

    // Check submission limit per problem
    const existingCount = await prisma.submission.count({
      where: {
        contestId,
        userId,
        problemId: data.problemId,
      },
    });
    const limit = contestProblem.submissionLimit ?? contest.submissionLimitPerProblem ?? 50;
    if (existingCount >= limit) {
      throw new ApiError(
        `Submission limit (${limit}) reached for this problem`,
        403
      );
    }

    // Anti-cheating: check if user or contest registration is locked/suspended
    if (registration.isSuspended) {
      throw new ApiError("Contest submission locked pending anti-cheating violation review.", 403);
    }
    await assertAssessmentNotLocked(userId);
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { isSuspended: true },
    });
    if (user?.isSuspended) {
      throw new ApiError("Account is suspended", 403);
    }

    // Create submission linked to the contest
    const submission = await prisma.submission.create({
      data: {
        userId,
        problemId: data.problemId,
        contestId,
        language: data.language,
        code: data.code,
        status: SubmissionStatus.QUEUED,
        score: 0,
        obtainedMarks: 0,
        totalTestCases: 0,
        passedTestCases: 0,
      },
      include: {
        problem: {
          select: { id: true, title: true, slug: true },
        },
      },
    });

    // Emit Socket.IO event for real-time leaderboard update
    const io = (req.app as any).get("io");
    if (io) {
      io.to(`contest:${contestId}`).emit("contest:submission", {
        contestId,
        userId,
        problemId: data.problemId,
        submissionId: submission.id,
        status: SubmissionStatus.QUEUED,
        timestamp: new Date().toISOString(),
      });
    }

    res.status(202).json({
      success: true,
      data: {
        submissionId: submission.id,
        status: SubmissionStatus.QUEUED,
        contestId,
        problemId: data.problemId,
        problemTitle: submission.problem?.title || "Unknown Problem",
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Student: Get their own submissions for a contest.
 */
export async function getMyContestSubmissionsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const userId = req.user!.id;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));

    const [submissions, total] = await Promise.all([
      prisma.submission.findMany({
        where: { contestId, userId },
        orderBy: { submittedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          problem: { select: { id: true, title: true, slug: true } },
        },
      }),
      prisma.submission.count({ where: { contestId, userId } }),
    ]);

    res.json({
      success: true,
      data: {
        submissions,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Contest Lead/Admin: Get all submissions for a contest (for leaderboard/review).
 */
export async function getContestSubmissionsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const userId = req.user!.id;
    const userRole = req.user!.role;

    const contest = await prisma.contest.findUnique({
      where: { id: contestId },
      select: { id: true, contestLeadId: true, status: true },
    });
    if (!contest) throw new ApiError("Contest not found", 404);
    if (
      contest.contestLeadId !== userId &&
      userRole !== "SUPER_ADMIN" &&
      userRole !== "ADMIN"
    ) {
      throw new ApiError("Only the contest lead or admin can view all submissions", 403);
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const status = req.query.status as string | undefined;
    const problemId = req.query.problemId as string | undefined;

    const [submissions, total] = await Promise.all([
      prisma.submission.findMany({
        where: {
          contestId,
          ...(status ? { status: status as any } : {}),
          ...(problemId ? { problemId } : {}),
        },
        orderBy: { submittedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          user: { select: { id: true, fullName: true, registrationNumber: true } },
          problem: { select: { id: true, title: true, slug: true } },
        },
      }),
      prisma.submission.count({
        where: {
          contestId,
          ...(status ? { status: status as any } : {}),
          ...(problemId ? { problemId } : {}),
        },
      }),
    ]);

    res.json({
      success: true,
      data: {
        submissions,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
}

export const contestSubmissionController = {
  submitContestCode: submitContestCodeHandler,
  getMyContestSubmissions: getMyContestSubmissionsHandler,
  getContestSubmissions: getContestSubmissionsHandler,
};
