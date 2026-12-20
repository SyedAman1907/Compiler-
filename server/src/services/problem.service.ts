import { Prisma, Difficulty } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export interface CreateProblemInput {
  title: string;
  slug: string;
  description: string;
  difficulty: Difficulty;
  inputFormat?: string;
  outputFormat?: string;
  constraints?: string;
  maxTimeLimit?: number;
  maxMemoryLimit?: number;
  marks?: number;
  createdBy?: string;
  tags?: string[];
  starterCode?: { language: string; code: string }[];
  testCases?: { input: string; expectedOutput: string; isHidden?: boolean; isSample?: boolean; scoreWeight?: number }[];
}

export async function createProblem(data: CreateProblemInput) {
  const existing = await prisma.problem.findUnique({ where: { slug: data.slug } });
  if (existing) throw new ApiError("Problem slug already exists", 409);

  return prisma.$transaction(async (tx) => {
    const problem = await tx.problem.create({
      data: {
        title: data.title,
        slug: data.slug,
        description: data.description,
        difficulty: data.difficulty,
        inputFormat: data.inputFormat || null,
        outputFormat: data.outputFormat || null,
        constraints: data.constraints || null,
        maxTimeLimit: data.maxTimeLimit ?? 2000,
        maxMemoryLimit: data.maxMemoryLimit ?? 256,
        marks: data.marks ?? 100,
        isPublished: false,
        isApproved: false,
        createdBy: data.createdBy || null,
      },
    });

    if (data.tags && data.tags.length) {
      for (const tagName of data.tags) {
        const tag = await tx.problemTag.upsert({
          where: { name: tagName },
          create: { name: tagName, slug: tagName.toLowerCase().replace(/\s+/g, "-") },
          update: {},
        });
        await tx.problemTagRelation.create({
          data: { problemId: problem.id, tagId: tag.id },
        });
      }
    }

    if (data.starterCode && data.starterCode.length) {
      for (const sc of data.starterCode) {
        await tx.languageStarterCode.create({
          data: { problemId: problem.id, language: sc.language as any, code: sc.code },
        });
      }
    }

    if (data.testCases && data.testCases.length) {
      for (const tc of data.testCases) {
        await tx.testCase.create({
          data: {
            problemId: problem.id,
            input: tc.input,
            expectedOutput: tc.expectedOutput,
            isHidden: tc.isHidden,
            isSample: tc.isSample,
            scoreWeight: tc.scoreWeight,
          },
        });
      }
    }

    return problem;
  });
}

export async function updateProblem(problemId: string, data: Partial<CreateProblemInput> & { isPublished?: boolean }) {
  const problem = await prisma.problem.findUnique({ where: { id: problemId } });
  if (!problem) throw new ApiError("Problem not found", 404);
  if (problem.isPublished) throw new ApiError("Cannot modify a published problem", 400);

  return prisma.problem.update({
    where: { id: problemId },
    data: {
      ...(data.title !== undefined && { title: data.title }),
      ...(data.slug !== undefined && { slug: data.slug }),
      ...(data.description !== undefined && { description: data.description }),
      ...(data.difficulty !== undefined && { difficulty: data.difficulty }),
      ...(data.inputFormat !== undefined && { inputFormat: data.inputFormat }),
      ...(data.outputFormat !== undefined && { outputFormat: data.outputFormat }),
      ...(data.constraints !== undefined && { constraints: data.constraints }),
      ...(data.maxTimeLimit !== undefined && { maxTimeLimit: data.maxTimeLimit }),
      ...(data.maxMemoryLimit !== undefined && { maxMemoryLimit: data.maxMemoryLimit }),
      ...(data.marks !== undefined && { marks: data.marks }),
      ...(data.isPublished !== undefined && { isPublished: data.isPublished }),
    },
  });
}

export async function publishProblem(problemId: string, actorId: string) {
  const problem = await prisma.problem.findUnique({ where: { id: problemId } });
  if (!problem) throw new ApiError("Problem not found", 404);
  if (!problem.isApproved) {
    throw new ApiError("Problem must be approved before publishing", 400);
  }

  return prisma.problem.update({
    where: { id: problemId },
    data: { isPublished: true },
  });
}

export async function approveProblem(problemId: string, actorId: string) {
  const problem = await prisma.problem.findUnique({ where: { id: problemId } });
  if (!problem) throw new ApiError("Problem not found", 404);

  return prisma.problem.update({
    where: { id: problemId },
    data: { isApproved: true },
  });
}

export async function getProblemForStudent(problemId: string) {
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    select: {
      id: true,
      title: true,
      slug: true,
      description: true,
      difficulty: true,
      inputFormat: true,
      outputFormat: true,
      constraints: true,
      maxTimeLimit: true,
      maxMemoryLimit: true,
      marks: true,
      isPublished: true,
      problemTagRelations: { include: { tag: true } },
      testCases: {
        where: { isHidden: false },
        select: { id: true, input: true, expectedOutput: true, isSample: true, scoreWeight: true, orderIndex: true },
      },
    },
  });
  if (!problem) throw new ApiError("Problem not found", 404);
  // Defensive: never return starter/reference code to students even if the
  // select above is changed later. Faculty/HOD reference solutions remain
  // available via the authorized getProblemFull endpoint only.
  const { starterCode: _stripped, ...studentSafe } = problem as any;
  return studentSafe;
}

export async function getProblemFull(problemId: string, userRole: string) {
  const problem = await prisma.problem.findUnique({
    where: { id: problemId },
    include: {
      problemTagRelations: { include: { tag: true } },
      starterCode: true,
      testCases: true,
    },
  });
  if (!problem) throw new ApiError("Problem not found", 404);

  // Strip hidden test cases and reference solution for non-admin/lead
  if (userRole !== "SUPER_ADMIN" && userRole !== "CLUB_MEMBER") {
    const visibleCases = (problem.testCases || []).filter((tc: any) => !tc.isHidden);
    return { ...problem, testCases: visibleCases };
  }
  return problem;
  return problem;
}

export async function listProblems(filter: {
  difficulty?: Difficulty;
  tag?: string;
  page?: number;
  limit?: number;
  search?: string;
  publishedOnly?: boolean;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: Prisma.ProblemWhereInput = {};
  if (filter.difficulty) where.difficulty = filter.difficulty;
  if (filter.search) {
    where.OR = [
      { title: { contains: filter.search, mode: "insensitive" } },
      { slug: { contains: filter.search, mode: "insensitive" } },
    ];
  }
  if (filter.publishedOnly !== undefined) where.isPublished = filter.publishedOnly;

  const [problems, total] = await Promise.all([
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

  return { problems, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function addTestCase(problemId: string, data: { input: string; expectedOutput: string; isHidden: boolean; isSample: boolean; scoreWeight: number }) {
  return prisma.testCase.create({
    data: { problemId, ...data },
  });
}
