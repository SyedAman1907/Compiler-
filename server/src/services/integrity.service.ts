import { prisma } from "../lib/prisma";
import { IntegritySeverity } from "@prisma/client";
import { ApiError } from "../middleware/error";

export async function logIntegrityEvent(data: {
  contestId: string;
  userId: string;
  type: string;
  severity?: IntegritySeverity;
  description?: string;
}) {
  return prisma.integrityEvent.create({
    data,
    include: {
      user: { select: { id: true, fullName: true, registrationNumber: true } },
    },
  });
}

export async function listIntegrityEvents(filter: {
  contestId?: string;
  userId?: string;
  severity?: IntegritySeverity;
  page?: number;
  limit?: number;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 50, 200);
  const skip = (page - 1) * limit;

  const where: any = {};
  if (filter.contestId) where.contestId = filter.contestId;
  if (filter.userId) where.userId = filter.userId;
  if (filter.severity) where.severity = filter.severity;

  const [events, total] = await Promise.all([
    prisma.integrityEvent.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, fullName: true, registrationNumber: true, section: true } },
        contest: { select: { id: true, title: true } },
      },
    }),
    prisma.integrityEvent.count({ where }),
  ]);

  return { events, total, page, limit, totalPages: Math.ceil(total / limit) };
}
