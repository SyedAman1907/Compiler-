import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";

export async function createClarification(contestId: string, userId: string, question: string, isPublic: boolean) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId } });
  if (!contest) throw new ApiError("Contest not found", 404);
  return prisma.contestClarification.create({
    data: { contestId, userId, question, isPublic },
    include: { user: { select: { id: true, fullName: true } } },
  });
}

export async function listClarifications(contestId: string) {
  return prisma.contestClarification.findMany({
    where: { contestId, isPublic: true },
    orderBy: { createdAt: "desc" },
    include: { user: { select: { id: true, fullName: true } } },
  });
}

export async function answerClarification(clarificationId: string, answererId: string, answer: string, isPublic: boolean) {
  const clarification = await prisma.contestClarification.findUnique({ where: { id: clarificationId } });
  if (!clarification) throw new ApiError("Clarification not found", 404);
  return prisma.contestClarification.update({
    where: { id: clarificationId },
    data: { answer, isPublic, answeredBy: answererId, answeredAt: new Date() },
    include: { user: { select: { id: true, fullName: true } } },
  });
}

export async function createDispute(contestId: string, submissionId: string, userId: string, reason: string) {
  const submission = await prisma.submission.findUnique({ where: { id: submissionId } });
  if (!submission) throw new ApiError("Submission not found", 404);
  if (submission.contestId !== contestId) throw new ApiError("Submission not in this contest", 400);
  if (submission.userId !== userId) throw new ApiError("Not your submission", 403);
  return prisma.contestDispute.create({
    data: { contestId, submissionId, userId, reason },
    include: { user: { select: { id: true, fullName: true } } },
  });
}

export async function listDisputes(contestId: string) {
  return prisma.contestDispute.findMany({
    where: { contestId },
    orderBy: { createdAt: "desc" },
    include: { user: { select: { id: true, fullName: true } }, resolver: { select: { id: true, fullName: true } } },
  });
}

export async function resolveDispute(disputeId: string, resolverId: string, resolution: string, status: "RESOLVED" | "REJECTED") {
  const dispute = await prisma.contestDispute.findUnique({ where: { id: disputeId } });
  if (!dispute) throw new ApiError("Dispute not found", 404);
  return prisma.contestDispute.update({
    where: { id: disputeId },
    data: { resolution, status, resolvedBy: resolverId, resolvedAt: new Date() },
    include: { user: { select: { id: true, fullName: true } }, resolver: { select: { id: true, fullName: true } } },
  });
}

export async function createWaitlist(contestId: string, userId: string) {
  const contest = await prisma.contest.findUnique({ where: { id: contestId } });
  if (!contest) throw new ApiError("Contest not found", 404);
  const existing = await prisma.contestWaitlist.findUnique({ where: { contestId_userId: { contestId, userId } } });
  if (existing) throw new ApiError("Already on waitlist", 409);
  const last = await prisma.contestWaitlist.findFirst({ where: { contestId }, orderBy: { position: "desc" } });
  return prisma.contestWaitlist.create({
    data: { contestId, userId, position: (last?.position || 0) + 1 },
    include: { user: { select: { id: true, fullName: true } } },
  });
}

export async function listWaitlists(contestId: string) {
  return prisma.contestWaitlist.findMany({
    where: { contestId },
    orderBy: { position: "asc" },
    include: { user: { select: { id: true, fullName: true } } },
  });
}

export async function admitWaitlist(waitlistId: string, admitterId: string) {
  const waitlist = await prisma.contestWaitlist.findUnique({ where: { id: waitlistId } });
  if (!waitlist) throw new ApiError("Waitlist entry not found", 404);
  return prisma.contestWaitlist.update({
    where: { id: waitlistId },
    data: { admitted: true },
    include: { user: { select: { id: true, fullName: true } } },
  });
}

export async function createTemplate(createdBy: string, name: string, description: string | undefined, isPublic: boolean, config: any, problemIds: string[]) {
  return prisma.contestTemplate.create({
    data: { name, description, createdBy, isPublic, config, problemIds },
    include: { creator: { select: { id: true, fullName: true } } },
  });
}

export async function listTemplates() {
  return prisma.contestTemplate.findMany({
    where: { isPublic: true },
    orderBy: { createdAt: "desc" },
    include: { creator: { select: { id: true, fullName: true } } },
  });
}

export async function cloneTemplate(templateId: string, createdBy: string, title: string, contestData: any) {
  const template = await prisma.contestTemplate.findUnique({ where: { id: templateId } });
  if (!template) throw new ApiError("Template not found", 404);
  return prisma.contest.create({
    data: {
      title,
      slug: title.toLowerCase().replace(/\s+/g, "-") + "-" + Date.now().toString(36),
      description: contestData?.description || template.description,
      status: "DRAFT",
      contestLeadId: createdBy,
      ...(contestData || {}),
    },
  });
}

export async function createRejudge(submissionId: string, createdBy: string, reason: string) {
  const submission = await prisma.submission.findUnique({ where: { id: submissionId } });
  if (!submission) throw new ApiError("Submission not found", 404);
  return prisma.rejudgeJob.create({
    data: { submissionId, reason, createdBy },
    include: { creator: { select: { id: true, fullName: true } } },
  });
}

export async function listRejudgeJobs() {
  return prisma.rejudgeJob.findMany({
    orderBy: { createdAt: "desc" },
    include: { submission: { select: { id: true, status: true } }, creator: { select: { id: true, fullName: true } } },
  });
}

export async function processRejudge(jobId: string, processedBy: string) {
  const job = await prisma.rejudgeJob.findUnique({ where: { id: jobId } });
  if (!job) throw new ApiError("Rejudge job not found", 404);
  return prisma.rejudgeJob.update({
    where: { id: jobId },
    data: { status: "COMPLETED", completedAt: new Date() },
    include: { submission: true, creator: { select: { id: true, fullName: true } } },
  });
}
