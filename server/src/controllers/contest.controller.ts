import { Request, Response, NextFunction } from "express";
import * as contestService from "../services/contest.service";
import { z } from "zod";
import { ApiError } from "../middleware/error";

const createContestSchema = z.object({
  title: z.string().min(2),
  slug: z.string().min(2),
  description: z.string().optional(),
  bannerUrl: z.string().url().optional().nullable(),
  organizerClubId: z.string().optional().nullable(),
  contestLeadId: z.string().min(1),
  type: z.enum(["INDIVIDUAL", "TEAM"]).optional(),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).optional(),
  registrationStartAt: z.string().datetime().optional().nullable(),
  registrationEndAt: z.string().datetime().optional().nullable(),
  contestStartAt: z.string().datetime().optional().nullable(),
  contestEndAt: z.string().datetime().optional().nullable(),
  durationMinutes: z.number().int().positive().optional().nullable(),
  maxParticipants: z.number().int().positive().optional().nullable(),
  eligibleDepartments: z.array(z.string()).optional(),
  eligibleYears: z.array(z.number()).optional(),
  eligibleSections: z.array(z.string()).optional(),
  timezone: z.string().optional(),
  submissionLimitPerProblem: z.number().int().positive().optional(),
  wrongSubmissionPenalty: z.number().int().nonnegative().optional(),
  scoringMethod: z.string().optional(),
  leaderboardVisibility: z.boolean().optional(),
  antiCheatingEnabled: z.boolean().optional(),
  certificateEligible: z.boolean().optional(),
  individualParticipation: z.boolean().optional(),
});

export async function createContest(req: Request, res: Response, next: NextFunction) {
  try {
    const data = createContestSchema.parse(req.body);
    const authReq = req as any;
    const actorId = authReq.user?.id;
    if (!actorId) return next(new ApiError("Authentication required", 401));
    const contest = await contestService.createContest(data, actorId);
    res.status(201).json({ success: true, data: contest });
  } catch (err) {
    next(err);
  }
}

export async function updateContest(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const data = createContestSchema.partial().parse(req.body);
    const authReq = req as any;
    const actorId = authReq.user?.id;
    if (!actorId) return next(new ApiError("Authentication required", 401));
    const contest = await contestService.updateContest(contestId, data, actorId);
    res.json({ success: true, data: contest });
  } catch (err) {
    next(err);
  }
}

export async function deleteContest(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const authReq = req as any;
    const actorId = authReq.user?.id;
    if (!actorId) return next(new ApiError("Authentication required", 401));
    const result = await contestService.deleteContest(contestId, actorId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function submitForApproval(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const authReq = req as any;
    const actorId = authReq.user?.id;
    if (!actorId) return next(new ApiError("Authentication required", 401));
    const contest = await contestService.submitForApproval(contestId, actorId);
    res.json({ success: true, data: contest });
  } catch (err) {
    next(err);
  }
}

export async function approveContest(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const { leadId } = req.body;
    const authReq = req as any;
    const actorId = authReq.user?.id;
    if (!actorId) return next(new ApiError("Authentication required", 401));
    const contest = await contestService.approveContest(contestId, actorId, leadId);
    res.json({ success: true, data: contest });
  } catch (err) {
    next(err);
  }
}

export async function rejectContest(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const { notes } = req.body;
    const authReq = req as any;
    const actorId = authReq.user?.id;
    if (!actorId) return next(new ApiError("Authentication required", 401));
    const contest = await contestService.rejectContest(contestId, actorId, notes);
    res.json({ success: true, data: contest });
  } catch (err) {
    next(err);
  }
}

export async function assignContestLead(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const { leadId } = req.body;
    const authReq = req as any;
    const actorId = authReq.user?.id;
    if (!actorId) return next(new ApiError("Authentication required", 401));
    const contest = await contestService.assignContestLead(contestId, leadId, actorId);
    res.json({ success: true, data: contest });
  } catch (err) {
    next(err);
  }
}

export async function registerForContest(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const authReq = req as any;
    const userId = authReq.user?.id;
    if (!userId) return next(new ApiError("Authentication required", 401));
    const registration = await contestService.registerForContest(contestId, userId);
    res.status(201).json({ success: true, data: registration });
  } catch (err) {
    next(err);
  }
}

export async function getContest(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const contest = await contestService.getContestWithLead(contestId);
    if (!contest) return next(new ApiError("Contest not found", 404));
    res.json({ success: true, data: contest });
  } catch (err) {
    next(err);
  }
}

export async function listContests(req: Request, res: Response, next: NextFunction) {
  try {
    const filter = {
      status: req.query.status as any,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
      search: req.query.search as string,
      organizerClubId: req.query.organizerClubId as string,
    };
    const result = await contestService.listContests(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function updateContestStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const { status } = z.object({ status: z.enum(["DRAFT", "PENDING_APPROVAL", "APPROVED", "REGISTRATION_OPEN", "UPCOMING", "LIVE", "COMPLETED", "RESULTS_PUBLISHED", "REJECTED", "CANCELLED"]) }).parse(req.body);
    const contest = await contestService.updateContestStatus(contestId, status);
    res.json({ success: true, data: contest });
  } catch (err) {
    next(err);
  }
}
