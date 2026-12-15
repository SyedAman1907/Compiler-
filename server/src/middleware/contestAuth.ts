import { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { ApiError } from "./error";
import { AuthRequest } from "./auth";

// Ensures the authenticated user is the assigned contest lead of :contestId
export async function requireContestLead(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user) {
    return next(new ApiError("Authentication required", 401));
  }

  const contestId = req.params.contestId || req.body.contestId;
  if (!contestId) {
    return next(new ApiError("Contest ID required", 400));
  }

  const contest = await prisma.contest.findUnique({
    where: { id: contestId },
    select: { id: true, contestLeadId: true, status: true },
  });

  if (!contest) {
    return next(new ApiError("Contest not found", 404));
  }

  if (contest.contestLeadId !== req.user.id && req.user.role !== "SUPER_ADMIN") {
    return next(new ApiError("Only the assigned contest lead can perform this action", 403));
  }

  (req as any).contest = contest;
  next();
}

// Ensures the user is not the contest lead (prevents competitive participation in own contest)
export async function requireNotContestLead(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user) {
    return next(new ApiError("Authentication required", 401));
  }

  const contestId = req.params.contestId || req.body.contestId;
  if (!contestId) {
    return next(new ApiError("Contest ID required", 400));
  }

  const contest = await prisma.contest.findUnique({
    where: { id: contestId },
    select: { id: true, contestLeadId: true, status: true },
  });

  if (!contest) {
    return next(new ApiError("Contest not found", 404));
  }

  if (contest.contestLeadId === req.user.id) {
    return next(
      new ApiError("Contest leads cannot participate competitively in their own contest", 403)
    );
  }

  (req as any).contest = contest;
  next();
}

export async function requireContestAccess(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user) {
    return next(new ApiError("Authentication required", 401));
  }

  const contestId = req.params.contestId || req.body.contestId;
  if (!contestId) {
    return next(new ApiError("Contest ID required", 400));
  }

  const contest = await prisma.contest.findUnique({
    where: { id: contestId },
    select: {
      id: true,
      status: true,
      contestLeadId: true,
      leaderboardVisibility: true,
    },
  });

  if (!contest) {
    return next(new ApiError("Contest not found", 404));
  }

  const isLead = contest.contestLeadId === req.user.id;
  const isAdmin = req.user.role === "SUPER_ADMIN";
  const isRegistered = await prisma.contestRegistration.findFirst({
    where: { contestId, userId: req.user.id },
    select: { id: true },
  });

  // LIVE contests: only registered users, lead, or admin can view problems
  if (contest.status === "LIVE") {
    if (!isLead && !isAdmin && !isRegistered) {
      return next(new ApiError("You must register for this contest to participate", 403));
    }
  }

  // Before registration open / draft: only lead or admin
  if (["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(contest.status)) {
    if (!isLead && !isAdmin) {
      return next(new ApiError("Contest is not open yet", 403));
    }
  }

  (req as any).contest = contest;
  next();
}
