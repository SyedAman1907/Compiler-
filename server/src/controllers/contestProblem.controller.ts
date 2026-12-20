import { Request, Response, NextFunction } from "express";
import { AuthRequest } from "../middleware/auth";
import { ApiError } from "../middleware/error";
import { prisma } from "../lib/prisma";
import { z } from "zod";

const addContestProblemSchema = z.object({
  problemId: z.string().uuid("Invalid problem ID"),
  orderIndex: z.number().int().nonnegative().optional(),
  marks: z.number().int().nonnegative().optional(),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).optional(),
  isHidden: z.boolean().optional(),
  submissionLimit: z.number().int().positive().optional(),
});

const updateContestProblemSchema = z.object({
  orderIndex: z.number().int().nonnegative().optional(),
  marks: z.number().int().nonnegative().optional(),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).optional(),
  isHidden: z.boolean().optional(),
  submissionLimit: z.number().int().positive().optional(),
});

/**
 * Contest Lead: Add a problem to a contest.
 */
export async function addContestProblemHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const data = addContestProblemSchema.parse(req.body);
    const actorId = req.user!.id;

    const contest = await prisma.contest.findUnique({
      where: { id: contestId },
      select: { id: true, contestLeadId: true, status: true },
    });
    if (!contest) throw new ApiError("Contest not found", 404);
    if (contest.contestLeadId !== actorId && req.user!.role !== "SUPER_ADMIN") {
      throw new ApiError("Only the contest lead can add problems", 403);
    }
    if (contest.status !== "DRAFT" && contest.status !== "APPROVED") {
      throw new ApiError("Problems can only be added to draft or approved contests", 400);
    }

    // Verify problem exists and is published/approved
    const problem = await prisma.problem.findUnique({
      where: { id: data.problemId },
      select: { id: true, title: true, isPublished: true, isApproved: true, difficulty: true },
    });
    if (!problem) throw new ApiError("Problem not found", 404);
    if (!problem.isPublished || !problem.isApproved) {
      throw new ApiError("Problem must be published and approved to add to a contest", 400);
    }



    // Check for duplicate
    const existing = await prisma.contestProblem.findUnique({
      where: { contestId_problemId: { contestId, problemId: data.problemId } },
    });
    if (existing) throw new ApiError("Problem already added to this contest", 409);

    const maxOrder = await prisma.contestProblem.aggregate({
      where: { contestId },
      _max: { orderIndex: true },
    });
    const orderIndex = data.orderIndex ?? ((maxOrder._max.orderIndex ?? -1) + 1);

    const contestProblem = await prisma.contestProblem.create({
      data: {
        contestId,
        problemId: data.problemId,
        orderIndex,
        marks: data.marks ?? 0,
        difficulty: data.difficulty ?? problem.difficulty,
        isHidden: data.isHidden ?? false,
        submissionLimit: data.submissionLimit ?? 50,
      },
      include: {
        problem: {
          select: {
            id: true,
            title: true,
            slug: true,
            difficulty: true,
            marks: true,
            inputFormat: true,
            outputFormat: true,
            constraints: true,
            maxTimeLimit: true,
            maxMemoryLimit: true,
            testCases: {
              where: { isHidden: false },
              orderBy: { orderIndex: "asc" },
              select: {
                id: true,
                input: true,
                expectedOutput: true,
                isSample: true,
                orderIndex: true,
              },
            },
          },
        },
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId,
        action: "ADD_CONTEST_PROBLEM",
        resource: "ContestProblem",
        resourceId: contestProblem.id,
        details: { contestId, problemId: data.problemId, orderIndex },
      },
    });

    res.status(201).json({ success: true, data: contestProblem });
  } catch (err) {
    next(err);
  }
}

/**
 * Get contest problems (role-scoped: hidden test cases protected from students).
 */
export async function getContestProblemsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const userId = req.user!.id;
    const userRole = req.user!.role;

    const contest = await prisma.contest.findUnique({
      where: { id: contestId },
      select: {
        id: true,
        status: true,
        contestLeadId: true,
        antiCheatingEnabled: true,
        submissionLimitPerProblem: true,
      },
    });
    if (!contest) throw new ApiError("Contest not found", 404);

    // Authorization: lead/admin can view anytime; students only during LIVE/REGISTRATION_OPEN if registered
    const isLead = contest.contestLeadId === userId;
    const isAdmin = userRole === "SUPER_ADMIN";
    let isRegistered = false;
    if (!isLead && !isAdmin) {
      const reg = await prisma.contestRegistration.findFirst({
        where: { contestId, userId },
        select: { id: true },
      });
      isRegistered = Boolean(reg);
      if (contest.status === "LIVE" && !isRegistered) {
        throw new ApiError("You must register for this contest to view problems", 403);
      }
      if (["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(contest.status)) {
        throw new ApiError("Contest problems are not yet visible", 403);
      }
    }

    const contestProblems = await prisma.contestProblem.findMany({
      where: { contestId },
      orderBy: { orderIndex: "asc" },
      include: {
        problem: {
          select: {
            id: true,
            title: true,
            slug: true,
            description: true,
            inputFormat: true,
            outputFormat: true,
            constraints: true,
            difficulty: true,
            maxTimeLimit: true,
            maxMemoryLimit: true,
            testCases: {
              where: isLead || isAdmin ? {} : { isHidden: false },
              orderBy: { orderIndex: "asc" },
              select: {
                id: true,
                input: true,
                expectedOutput: isLead || isAdmin ? true : undefined,
                isSample: true,
                orderIndex: true,
              },
            },
          },
        },
      },
    });

    res.json({
      success: true,
      data: {
        contestId,
        status: contest.status,
        antiCheatingEnabled: contest.antiCheatingEnabled,
        submissionLimitPerProblem: contest.submissionLimitPerProblem,
        isLead,
        isRegistered: isLead || isAdmin || isRegistered,
        problems: contestProblems.map((cp: any) => ({
          id: cp.id,
          problemId: cp.problemId,
          orderIndex: cp.orderIndex,
          marks: cp.marks,
          difficulty: cp.difficulty,
          isHidden: cp.isHidden,
          submissionLimit: cp.submissionLimit,
          problem: {
            id: cp.problem.id,
            title: cp.problem.title,
            slug: cp.problem.slug,
            description: cp.problem.description,
            inputFormat: cp.problem.inputFormat,
            outputFormat: cp.problem.outputFormat,
            constraints: cp.problem.constraints,
            difficulty: cp.problem.difficulty,
            maxTimeLimit: cp.problem.maxTimeLimit,
            maxMemoryLimit: cp.problem.maxMemoryLimit,
            supportedLanguages: ["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
            testCases: cp.problem.testCases.map((tc: any) => ({
              id: tc.id,
              input: tc.input,
              expectedOutput: tc.expectedOutput,
              isSample: tc.isSample,
              orderIndex: tc.orderIndex,
            })),
          },
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Contest Lead: Update a contest problem's marks/order/difficulty.
 */
export async function updateContestProblemHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId, problemId } = req.params;
    const data = updateContestProblemSchema.parse(req.body);
    const actorId = req.user!.id;

    const contestProblem = await prisma.contestProblem.findUnique({
      where: { contestId_problemId: { contestId, problemId } },
      include: { contest: true },
    });
    if (!contestProblem) throw new ApiError("Contest problem not found", 404);
    if (contestProblem.contest.contestLeadId !== actorId && req.user!.role !== "SUPER_ADMIN") {
      throw new ApiError("Only the contest lead can update problems", 403);
    }
    if (contestProblem.contest.status === "LIVE") {
      throw new ApiError("Cannot modify problems during a live contest", 400);
    }

    const updated = await prisma.contestProblem.update({
      where: { contestId_problemId: { contestId, problemId } },
      data: {
        ...(data.orderIndex !== undefined && { orderIndex: data.orderIndex }),
        ...(data.marks !== undefined && { marks: data.marks }),
        ...(data.difficulty !== undefined && { difficulty: data.difficulty }),
        ...(data.isHidden !== undefined && { isHidden: data.isHidden }),
        ...(data.submissionLimit !== undefined && { submissionLimit: data.submissionLimit }),
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId,
        action: "UPDATE_CONTEST_PROBLEM",
        resource: "ContestProblem",
        resourceId: updated.id,
        details: { contestId, problemId, updatedFields: Object.keys(data) },
      },
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

/**
 * Contest Lead: Remove a problem from a contest.
 */
export async function removeContestProblemHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId, problemId } = req.params;
    const actorId = req.user!.id;

    const contestProblem = await prisma.contestProblem.findUnique({
      where: { contestId_problemId: { contestId, problemId } },
      include: { contest: true },
    });
    if (!contestProblem) throw new ApiError("Contest problem not found", 404);
    if (contestProblem.contest.contestLeadId !== actorId && req.user!.role !== "SUPER_ADMIN") {
      throw new ApiError("Only the contest lead can remove problems", 403);
    }
    if (contestProblem.contest.status === "LIVE") {
      throw new ApiError("Cannot remove problems during a live contest", 400);
    }

    await prisma.contestProblem.delete({
      where: { contestId_problemId: { contestId, problemId } },
    });

    await prisma.auditLog.create({
      data: {
        actorId,
        action: "REMOVE_CONTEST_PROBLEM",
        resource: "ContestProblem",
        resourceId: contestProblem.id,
        details: { contestId, problemId },
      },
    });

    res.json({ success: true, data: { removed: true } });
  } catch (err) {
    next(err);
  }
}

export const contestProblemController = {
  addContestProblem: addContestProblemHandler,
  getContestProblems: getContestProblemsHandler,
  updateContestProblem: updateContestProblemHandler,
  removeContestProblem: removeContestProblemHandler,
};
