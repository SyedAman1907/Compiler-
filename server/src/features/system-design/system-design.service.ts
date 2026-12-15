import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";

export async function listChallenges(filter: {
  type?: string;
  difficulty?: string;
  page?: number;
  limit?: number;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: Prisma.ProblemWhereInput = {};
  if (filter.difficulty) where.difficulty = filter.difficulty as any;
  if (filter.type) {
    where.problemTagRelations = {
      some: { tag: { name: filter.type } },
    };
  }
  where.isPublished = true;

  const [challenges, total] = await Promise.all([
    prisma.problem.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        problemTagRelations: { include: { tag: true } },
        _count: { select: { submissions: true } },
      },
    }),
    prisma.problem.count({ where }),
  ]);

  return { challenges, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getChallenge(challengeId: string) {
  const challenge = await prisma.problem.findUnique({
    where: { id: challengeId },
    include: {
      problemTagRelations: { include: { tag: true } },
      starterCode: true,
      testCases: {
        where: { isHidden: false },
        select: { id: true, input: true, expectedOutput: true, isSample: true },
      },
    },
  });
  if (!challenge) throw new ApiError("Challenge not found", 404);
  return challenge;
}

export async function submitDesign(challengeId: string, userId: string, data: {
  diagramData: string;
  description: string;
  architectureNotes: string;
}) {
  const submission = await prisma.submission.create({
    data: {
      userId,
      problemId: challengeId,
      language: "PYTHON",
      code: JSON.stringify({
        diagramData: data.diagramData,
        description: data.description,
        architectureNotes: data.architectureNotes,
        submittedAt: new Date().toISOString(),
      }),
      status: "QUEUED",
      score: 0,
    },
  });

  return { submissionId: submission.id, status: "QUEUED", message: "Design submitted for review" };
}

export async function getDesignSubmissions(challengeId: string, filter: {
  page?: number;
  limit?: number;
  userId?: string;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 50, 200);
  const skip = (page - 1) * limit;

  const where: Prisma.SubmissionWhereInput = {
    problemId: challengeId,
  };
  if (filter.userId) where.userId = filter.userId;

  const [submissions, total] = await Promise.all([
    prisma.submission.findMany({
      where,
      skip,
      take: limit,
      orderBy: { submittedAt: "desc" },
      include: {
        user: { select: { id: true, fullName: true, registrationNumber: true } },
      },
    }),
    prisma.submission.count({ where }),
  ]);

  return { submissions, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getSystemDesignProblems(filter: {
  difficulty?: string;
  page?: number;
  limit?: number;
}) {
  return listChallenges(filter);
}
