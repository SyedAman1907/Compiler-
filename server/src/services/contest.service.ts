import { Prisma, ContestStatus, UserRole } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export interface CreateContestInput {
  title: string;
  slug: string;
  description?: string;
  bannerUrl?: string | null;
  organizerClubId?: string | null;
  contestLeadId: string;
  type?: "INDIVIDUAL" | "TEAM";
  difficulty?: "EASY" | "MEDIUM" | "HARD";
  registrationStartAt?: string | null;
  registrationEndAt?: string | null;
  contestStartAt?: string | null;
  contestEndAt?: string | null;
  durationMinutes?: number | null;
  maxParticipants?: number | null;
  eligibleDepartments?: string[];
  eligibleYears?: number[];
  eligibleSections?: string[];
  timezone?: string;
  submissionLimitPerProblem?: number;
  wrongSubmissionPenalty?: number;
  scoringMethod?: string;
  leaderboardVisibility?: boolean;
  antiCheatingEnabled?: boolean;
  certificateEligible?: boolean;
  individualParticipation?: boolean;
}

export async function createContest(data: CreateContestInput, actorId: string) {
  const existingSlug = await prisma.contest.findUnique({ where: { slug: data.slug } });
  if (existingSlug) {
    throw new ApiError("Contest slug already exists", 409);
  }

  // Validate schedule
  if (data.registrationStartAt && data.registrationEndAt) {
    if (data.registrationEndAt <= data.registrationStartAt) {
      throw new ApiError("Registration end must be after start", 400);
    }
  }
  if (data.contestStartAt && data.contestEndAt) {
    if (data.contestEndAt <= data.contestStartAt) {
      throw new ApiError("Contest end must be after start", 400);
    }
  }

  // Verify lead exists
  const lead = await prisma.user.findUnique({
    where: { id: data.contestLeadId },
    select: { id: true, role: true, isSuspended: true },
  });
  if (!lead) {
    throw new ApiError("Contest lead not found", 404);
  }
  if (lead.isSuspended) {
    throw new ApiError("Contest lead is suspended", 400);
  }

  const contest = await prisma.contest.create({
    data: {
      title: data.title,
      slug: data.slug,
      description: data.description,
      bannerUrl: data.bannerUrl,
      organizerClubId: data.organizerClubId || null,
      contestLeadId: data.contestLeadId,
      type: data.type || "INDIVIDUAL",
      difficulty: data.difficulty || "MEDIUM",
      status: "DRAFT",
      registrationStartAt: data.registrationStartAt ? new Date(data.registrationStartAt) : null,
      registrationEndAt: data.registrationEndAt ? new Date(data.registrationEndAt) : null,
      contestStartAt: data.contestStartAt ? new Date(data.contestStartAt) : null,
      contestEndAt: data.contestEndAt ? new Date(data.contestEndAt) : null,
      durationMinutes: data.durationMinutes || null,
      maxParticipants: data.maxParticipants || null,
      eligibleDepartments: data.eligibleDepartments || [],
      eligibleYears: data.eligibleYears || [],
      eligibleSections: data.eligibleSections || [],
      timezone: data.timezone || "Asia/Kolkata",
      submissionLimitPerProblem: data.submissionLimitPerProblem ?? 50,
      wrongSubmissionPenalty: data.wrongSubmissionPenalty ?? 0,
      scoringMethod: data.scoringMethod || "marks",
      leaderboardVisibility: data.leaderboardVisibility ?? true,
      antiCheatingEnabled: data.antiCheatingEnabled ?? false,
      certificateEligible: data.certificateEligible ?? true,
      individualParticipation: data.individualParticipation ?? true,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId,
      action: "CREATE_CONTEST",
      resource: "Contest",
      resourceId: contest.id,
      details: { title: contest.title, slug: contest.slug },
    },
  });

  return contest;
}

export async function updateContest(contestId: string, data: Partial<CreateContestInput>, actorId: string) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId } });
  if (!contest) throw new ApiError("Contest not found", 404);

  // Only DRAFT or APPROVED can be edited by lead; once LIVE, locked
  if (["LIVE", "COMPLETED", "RESULTS_PUBLISHED"].includes(contest.status)) {
    throw new ApiError("Cannot modify contest after it has started", 400);
  }

  const updated = await prisma.contest.update({
    where: { id: contestId },
    data: {
      ...(data.title !== undefined && { title: data.title }),
      ...(data.slug !== undefined && { slug: data.slug }),
      ...(data.description !== undefined && { description: data.description }),
      ...(data.bannerUrl !== undefined && { bannerUrl: data.bannerUrl }),
      ...(data.registrationStartAt !== undefined && { registrationStartAt: data.registrationStartAt ? new Date(data.registrationStartAt) : null }),
      ...(data.registrationEndAt !== undefined && { registrationEndAt: data.registrationEndAt ? new Date(data.registrationEndAt) : null }),
      ...(data.contestStartAt !== undefined && { contestStartAt: data.contestStartAt ? new Date(data.contestStartAt) : null }),
      ...(data.contestEndAt !== undefined && { contestEndAt: data.contestEndAt ? new Date(data.contestEndAt) : null }),
      ...(data.durationMinutes !== undefined && { durationMinutes: data.durationMinutes }),
      ...(data.maxParticipants !== undefined && { maxParticipants: data.maxParticipants }),
      ...(data.eligibleDepartments !== undefined && { eligibleDepartments: data.eligibleDepartments }),
      ...(data.eligibleYears !== undefined && { eligibleYears: data.eligibleYears }),
      ...(data.eligibleSections !== undefined && { eligibleSections: data.eligibleSections }),
      ...(data.timezone !== undefined && { timezone: data.timezone }),
      ...(data.submissionLimitPerProblem !== undefined && { submissionLimitPerProblem: data.submissionLimitPerProblem }),
      ...(data.wrongSubmissionPenalty !== undefined && { wrongSubmissionPenalty: data.wrongSubmissionPenalty }),
      ...(data.scoringMethod !== undefined && { scoringMethod: data.scoringMethod }),
      ...(data.leaderboardVisibility !== undefined && { leaderboardVisibility: data.leaderboardVisibility }),
      ...(data.antiCheatingEnabled !== undefined && { antiCheatingEnabled: data.antiCheatingEnabled }),
      ...(data.certificateEligible !== undefined && { certificateEligible: data.certificateEligible }),
      ...(data.individualParticipation !== undefined && { individualParticipation: data.individualParticipation }),
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId,
      action: "UPDATE_CONTEST",
      resource: "Contest",
      resourceId: contestId,
      details: { updatedFields: Object.keys(data) },
    },
  });

  return updated;
}

export async function deleteContest(contestId: string, actorId: string) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId } });
  if (!contest) throw new ApiError("Contest not found", 404);
  if (contest.status === "LIVE") {
    throw new ApiError("Cannot delete a live contest", 400);
  }

  await prisma.contest.update({
    where: { id: contestId },
    data: { deletedAt: new Date(), status: "CANCELLED" },
  });

  await prisma.auditLog.create({
    data: {
      actorId,
      action: "DELETE_CONTEST",
      resource: "Contest",
      resourceId: contestId,
    },
  });

  return { message: "Contest cancelled" };
}

export async function submitForApproval(contestId: string, actorId: string) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId } });
  if (!contest) throw new ApiError("Contest not found", 404);
  if (contest.status !== "DRAFT") {
    throw new ApiError("Only draft contests can be submitted for approval", 400);
  }
  if (!contest.contestLeadId) {
    throw new ApiError("A contest lead must be assigned before submission", 400);
  }

  const updated = await prisma.contest.update({
    where: { id: contestId },
    data: { status: "PENDING_APPROVAL" },
  });

  await prisma.auditLog.create({
    data: {
      actorId,
      action: "SUBMIT_FOR_APPROVAL",
      resource: "Contest",
      resourceId: contestId,
    },
  });

  return updated;
}

export async function approveContest(contestId: string, actorId: string, leadId?: string) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId } });
  if (!contest) throw new ApiError("Contest not found", 404);
  if (contest.status !== "PENDING_APPROVAL") {
    throw new ApiError("Only pending contests can be approved", 400);
  }

  const finalLeadId = leadId || contest.contestLeadId;
  if (!finalLeadId) {
    throw new ApiError("Exactly one contest lead must be assigned before approval", 400);
  }

  const updated = await prisma.contest.update({
    where: { id: contestId },
    data: { status: "APPROVED", contestLeadId: finalLeadId },
  });

  await prisma.auditLog.create({
    data: {
      actorId,
      action: "APPROVE_CONTEST",
      resource: "Contest",
      resourceId: contestId,
      details: { leadId: finalLeadId },
    },
  });

  return updated;
}

export async function rejectContest(contestId: string, actorId: string, notes?: string) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId } });
  if (!contest) throw new ApiError("Contest not found", 404);

  const updated = await prisma.contest.update({
    where: { id: contestId },
    data: { status: "REJECTED" },
  });

  await prisma.auditLog.create({
    data: {
      actorId,
      action: "REJECT_CONTEST",
      resource: "Contest",
      resourceId: contestId,
      details: { notes },
    },
  });

  return updated;
}

export async function assignContestLead(contestId: string, leadId: string, actorId: string) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId } });
  if (!contest) throw new ApiError("Contest not found", 404);

  const lead = await prisma.user.findUnique({
    where: { id: leadId },
    select: { id: true, role: true, isSuspended: true },
  });
  if (!lead) throw new ApiError("User not found", 404);
  if (lead.isSuspended) throw new ApiError("User is suspended", 400);

  const updated = await prisma.contest.update({
    where: { id: contestId },
    data: { contestLeadId: leadId },
  });

  await prisma.auditLog.create({
    data: {
      actorId,
      action: "ASSIGN_LEAD",
      resource: "Contest",
      resourceId: contestId,
      details: { leadId },
    },
  });

  return updated;
}

export async function registerForContest(contestId: string, userId: string) {
  const contest = await prisma.contest.findUnique({
    where: { id: contestId },
    select: {
      id: true,
      status: true,
      registrationStartAt: true,
      registrationEndAt: true,
      maxParticipants: true,
      individualParticipation: true,
      contestLeadId: true,
      eligibleDepartments: true,
      eligibleYears: true,
      eligibleSections: true,
    },
  });
  if (!contest) throw new ApiError("Contest not found", 404);

  if (contest.status !== "REGISTRATION_OPEN" && contest.status !== "APPROVED") {
    throw new ApiError("Registration is not open for this contest", 400);
  }

  if (contest.contestLeadId === userId) {
    throw new ApiError("Contest leads cannot register for their own contest", 400);
  }

  const existing = await prisma.contestRegistration.findFirst({
    where: { contestId, userId },
  });
  if (existing) {
    throw new ApiError("Already registered for this contest", 409);
  }

  if (contest.maxParticipants) {
    const count = await prisma.contestRegistration.count({ where: { contestId } });
    if (count >= contest.maxParticipants) {
      throw new ApiError("Contest is full", 400);
    }
  }

  // Eligibility checks
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { department: true, year: true, section: true },
  });
  if (user) {
    if (contest.eligibleDepartments.length && !contest.eligibleDepartments.includes(user.department!)) {
      throw new ApiError("Your department is not eligible for this contest", 403);
    }
    if (contest.eligibleYears.length && !contest.eligibleYears.includes(user.year!)) {
      throw new ApiError("Your year is not eligible for this contest", 403);
    }
    if (contest.eligibleSections.length && !contest.eligibleSections.includes(user.section!)) {
      throw new ApiError("Your section is not eligible for this contest", 403);
    }
  }

  const registration = await prisma.contestRegistration.create({
    data: { contestId, userId },
  });

  await prisma.auditLog.create({
    data: {
      actorId: userId,
      action: "REGISTER_CONTEST",
      resource: "ContestRegistration",
      resourceId: registration.id,
    },
  });

  return registration;
}

export async function getContestWithLead(contestId: string) {
  return prisma.contest.findUnique({
    where: { id: contestId },
    include: {
      contestLead: {
        select: { id: true, fullName: true, email: true, registrationNumber: true },
      },
      organizerClub: { select: { id: true, name: true, slug: true } },
      _count: { select: { registrations: true, problems: true } },
    },
  });
}

export async function listContests(filter: {
  status?: ContestStatus;
  page?: number;
  limit?: number;
  search?: string;
  organizerClubId?: string;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: Prisma.ContestWhereInput = {};
  if (filter.status) where.status = filter.status;
  if (filter.search) {
    where.OR = [
      { title: { contains: filter.search, mode: "insensitive" } },
      { slug: { contains: filter.search, mode: "insensitive" } },
    ];
  }
  if (filter.organizerClubId) where.organizerClubId = filter.organizerClubId;

  const [contests, total] = await Promise.all([
    prisma.contest.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        contestLead: { select: { id: true, fullName: true } },
        organizerClub: { select: { id: true, name: true } },
        _count: { select: { registrations: true } },
      },
    }),
    prisma.contest.count({ where }),
  ]);

  return { contests, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function updateContestStatus(contestId: string, status: ContestStatus) {
  return prisma.contest.update({
    where: { id: contestId },
    data: { status },
  });
}

export async function getContestsNeedingStatusUpdate() {
  const now = new Date();
  return prisma.contest.findMany({
    where: {
      status: { in: ["REGISTRATION_OPEN", "UPCOMING", "LIVE", "COMPLETED"] },
    },
  });
}
