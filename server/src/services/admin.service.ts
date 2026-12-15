import { prisma } from "../lib/prisma";

export async function getDashboardStats() {
  const [
    totalStudents,
    activeStudents,
    totalClubMembers,
    totalProblems,
    liveContests,
    upcomingContests,
    pendingApprovals,
    completedContests,
    totalSubmissions,
    acceptedSubmissions,
    suspendedAccounts,
    totalContests,
  ] = await Promise.all([
    prisma.user.count({ where: { role: "STUDENT" } }),
    prisma.user.count({ where: { role: "STUDENT", status: "ACTIVE" } }),
    prisma.clubMembership.count(),
    prisma.problem.count(),
    prisma.contest.count({ where: { status: "LIVE" } }),
    prisma.contest.count({ where: { status: "UPCOMING" } }),
    prisma.contest.count({ where: { status: "PENDING_APPROVAL" } }),
    prisma.contest.count({ where: { status: "COMPLETED" } }),
    prisma.submission.count(),
    prisma.submission.count({ where: { status: "ACCEPTED" } }),
    prisma.user.count({ where: { isSuspended: true } }),
    prisma.contest.count(),
  ]);

  const queueStatus = {
    active: 0,
    completed: totalSubmissions,
    failed: 0,
  };

  return {
    totalStudents,
    activeStudents,
    totalClubMembers,
    totalProblems,
    liveContests,
    upcomingContests,
    pendingApprovals,
    completedContests,
    totalContests,
    totalSubmissions,
    acceptedSubmissions,
    suspendedAccounts,
    queueStatus,
  };
}

export async function getRecentActivity(limit = 20) {
  return prisma.auditLog.findMany({
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      actor: { select: { id: true, fullName: true, email: true } },
    },
  });
}

export async function getSuspiciousActivities(limit = 50) {
  return prisma.integrityEvent.findMany({
    take: limit,
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { id: true, fullName: true, registrationNumber: true } },
      contest: { select: { id: true, title: true } },
    },
  });
}

export async function listContestsForAdmin(filter: {
  status?: string;
  page?: number;
  limit?: number;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: any = {};
  if (filter.status) where.status = filter.status;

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

export async function listProposalsForAdmin(filter: {
  status?: string;
  page?: number;
  limit?: number;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: any = {};
  if (filter.status) where.status = filter.status;

  const [proposals, total] = await Promise.all([
    prisma.contestProposal.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        reviewer: { select: { id: true, fullName: true } },
      },
    }),
    prisma.contestProposal.count({ where }),
  ]);

  return { proposals, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function processProposal(proposalId: string, actorId: string, status: "APPROVED" | "REJECTED" | "MODIFICATIONS_REQUESTED", notes?: string) {
  const proposal = await prisma.contestProposal.findUnique({ where: { id: proposalId } });
  if (!proposal) throw new Error("Proposal not found");

  return prisma.contestProposal.update({
    where: { id: proposalId },
    data: { status, adminNotes: notes, reviewedBy: actorId, reviewedAt: new Date() },
  });
}

export async function getAuditLogs(filter: {
  page?: number;
  limit?: number;
  actorId?: string;
  action?: string;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 50, 200);
  const skip = (page - 1) * limit;

  const where: any = {};
  if (filter.actorId) where.actorId = filter.actorId;
  if (filter.action) where.action = filter.action;

  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: { actor: { select: { id: true, fullName: true } } },
    }),
    prisma.auditLog.count({ where }),
  ]);

  return { logs, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getPlatformSettings() {
  return prisma.platformSettings.findMany();
}

export async function updatePlatformSetting(key: string, value: any, actorId: string) {
  return prisma.platformSettings.upsert({
    where: { key },
    create: { key, value },
    update: { value, updatedAt: new Date(), updatedBy: actorId },
  });
}
