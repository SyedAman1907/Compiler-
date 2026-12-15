import { Prisma, PlacementResourceType, PlacementDifficulty } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";

export async function listRoadmaps(filter: {
  targetRole?: string;
  targetCompany?: string;
  isPublic?: boolean;
  page?: number;
  limit?: number;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: Prisma.PlacementRoadmapWhereInput = {};
  if (filter.targetRole) where.targetRole = filter.targetRole;
  if (filter.targetCompany) where.targetCompany = filter.targetCompany;
  if (filter.isPublic !== undefined) where.isPublic = filter.isPublic;

  const [roadmaps, total] = await Promise.all([
    prisma.placementRoadmap.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        items: {
          orderBy: [{ weekNumber: "asc" }, { dayNumber: "asc" }, { orderIndex: "asc" }],
        },
        _count: { select: { items: true } },
      },
    }),
    prisma.placementRoadmap.count({ where }),
  ]);

  return { roadmaps, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getRoadmap(roadmapId: string) {
  const roadmap = await prisma.placementRoadmap.findUnique({
    where: { id: roadmapId },
    include: {
      items: {
        orderBy: [{ weekNumber: "asc" }, { dayNumber: "asc" }, { orderIndex: "asc" }],
      },
    },
  });
  if (!roadmap) throw new ApiError("Roadmap not found", 404);
  return roadmap;
}

export async function listQuestions(filter: {
  company?: string;
  role?: string;
  type?: PlacementResourceType;
  difficulty?: PlacementDifficulty;
  page?: number;
  limit?: number;
  search?: string;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: Prisma.PlacementQuestionWhereInput = {};
  if (filter.company) where.company = filter.company;
  if (filter.role) where.role = filter.role;
  if (filter.type) where.type = filter.type;
  if (filter.difficulty) where.difficulty = filter.difficulty;
  if (filter.search) {
    where.OR = [
      { title: { contains: filter.search, mode: "insensitive" } },
      { description: { contains: filter.search, mode: "insensitive" } },
    ];
  }
  where.isActive = true;

  const [questions, total] = await Promise.all([
    prisma.placementQuestion.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
    }),
    prisma.placementQuestion.count({ where }),
  ]);

  return { questions, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getQuestion(questionId: string) {
  const question = await prisma.placementQuestion.findUnique({
    where: { id: questionId },
  });
  if (!question) throw new ApiError("Question not found", 404);
  return question;
}

export async function getCompanies() {
  const companies = await prisma.placementQuestion.findMany({
    where: { isActive: true },
    select: { company: true },
    distinct: ["company"],
  });
  return companies.map((c) => c.company).filter(Boolean);
}

export async function getRoles() {
  const roles = await prisma.placementQuestion.findMany({
    where: { isActive: true },
    select: { role: true },
    distinct: ["role"],
  });
  return roles.map((r) => r.role).filter(Boolean);
}
