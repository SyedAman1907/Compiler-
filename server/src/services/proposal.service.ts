import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export async function createProposal(data: {
  title: string;
  objective?: string;
  expectedParticipants?: number;
  proposedSchedule?: any;
  problemTopics?: string[];
  reason?: string;
  clubId?: string;
}, userId: string) {
  return prisma.contestProposal.create({
    data: {
      userId,
      clubId: data.clubId || null,
      title: data.title,
      objective: data.objective || null,
      expectedParticipants: data.expectedParticipants || null,
      proposedSchedule: data.proposedSchedule ? (JSON.stringify(data.proposedSchedule) as any) : null,
      problemTopics: data.problemTopics || [],
      reason: data.reason || null,
      status: "PENDING",
    },
  });
}

export async function listProposals(filter: {
  status?: string;
  userId?: string;
  page?: number;
  limit?: number;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;
  const where: any = {};
  if (filter.status) where.status = filter.status;
  if (filter.userId) where.userId = filter.userId;

  const [proposals, total] = await Promise.all([
    prisma.contestProposal.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: { user: { select: { id: true, fullName: true, email: true } } },
    }),
    prisma.contestProposal.count({ where }),
  ]);
  return { proposals, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getProposal(proposalId: string) {
  const proposal = await prisma.contestProposal.findUnique({
    where: { id: proposalId },
    include: { user: { select: { id: true, fullName: true, email: true } } },
  });
  if (!proposal) throw new ApiError("Proposal not found", 404);
  return proposal;
}
