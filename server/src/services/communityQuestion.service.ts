import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { invalidateCachePrefix } from "../lib/cache";
import { getExecutionProvider } from "./compiler/execution-router";
import { getIo } from "./submission.service";

export interface CommunityTestCaseInput {
  input: string;
  expectedOutput: string;
  isHidden?: boolean;
  marks?: number;
}

export interface CommunityQuestionInput {
  title: string;
  topic?: string;
  category?: string;
  difficulty: string;
  description: string;
  inputFormat?: string;
  outputFormat?: string;
  constraints?: string;
  sampleInput?: string;
  sampleOutput?: string;
  supportedLanguages?: string[];
  suggestedTimeMinutes?: number;
  maxMarks?: number;
  usageEligibility?: string[];
  originalityDeclared?: boolean;
  referenceSolution?: { language: string; code: string } | null;
  testCases?: CommunityTestCaseInput[];
}

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function detectDuplicateQuestions(
  title: string,
  description: string,
  excludeId?: string
) {
  const existing = await prisma.question.findMany({
    where: excludeId ? { id: { not: excludeId } } : undefined,
    select: { id: true, title: true, description: true, workflowStatus: true },
    take: 250,
  });

  const normTitle = normalizeText(title);
  const titleTokens = new Set(normTitle.split(" ").filter((w) => w.length > 2));
  const alerts: Array<{ id: string; title: string; similarity: number; workflowStatus: string }> = [];

  for (const q of existing) {
    const qNorm = normalizeText(q.title);
    if (!qNorm) continue;
    if (qNorm === normTitle) {
      alerts.push({ id: q.id, title: q.title, similarity: 1, workflowStatus: q.workflowStatus });
      continue;
    }
    const qTokens = new Set(qNorm.split(" ").filter((w) => w.length > 2));
    if (titleTokens.size > 0 && qTokens.size > 0) {
      let overlap = 0;
      for (const t of titleTokens) if (qTokens.has(t)) overlap++;
      const jaccard = overlap / (titleTokens.size + qTokens.size - overlap);
      if (jaccard >= 0.7) {
        alerts.push({
          id: q.id,
          title: q.title,
          similarity: Math.round(jaccard * 100) / 100,
          workflowStatus: q.workflowStatus,
        });
      }
    }
  }
  return alerts.slice(0, 10);
}

/**
 * Idempotently award contribution points into CommunityPointsLedger.
 * Prevents duplicate rewards for the same (userId, action, referenceId).
 */
export async function awardContributionPointsIdempotent(params: {
  userId: string;
  userType: string;
  action: string;
  points: number;
  referenceType: string;
  referenceId: string;
}) {
  if (params.points <= 0) return { awarded: false, points: 0 };

  const existing = await prisma.communityPointsLedger.findFirst({
    where: {
      userId: params.userId,
      action: params.action,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
    },
    select: { id: true },
  });
  if (existing) return { awarded: false, points: 0 };

  await prisma.communityPointsLedger.create({
    data: {
      userId: params.userId,
      userType: params.userType,
      action: params.action,
      points: params.points,
      referenceType: params.referenceType,
      referenceId: params.referenceId,
    },
  });

  await Promise.all([
    invalidateCachePrefix("leaderboard:"),
    invalidateCachePrefix(`student:dashboard:${params.userId}`),
    invalidateCachePrefix("portal:"),
  ]).catch(() => {});

  try {
    getIo()?.emit("leaderboard:updated", {
      reason: "contribution_points",
      userId: params.userId,
      timestamp: new Date().toISOString(),
    });
  } catch {}

  return { awarded: true, points: params.points };
}

export async function validateQuestionReferenceSolution(questionId: string) {
  const q = await prisma.question.findUnique({
    where: { id: questionId },
    include: { testCases: { orderBy: { orderIndex: "asc" } } },
  });
  if (!q) throw new ApiError("Question not found", 404);

  const ref = q.referenceSolution as { language?: string; code?: string } | null;
  if (!ref?.code?.trim() || !ref?.language) {
    throw new ApiError("Private reference solution (language and code) is required for validation", 400);
  }
  if (q.testCases.length === 0) {
    throw new ApiError("At least one test case is required before validation", 400);
  }

  const provider = getExecutionProvider();
  const results: Array<{
    testCaseId: string;
    passed: boolean;
    expectedOutput: string;
    actualOutput: string;
    error: string | null;
  }> = [];

  for (const tc of q.testCases) {
    const res = await provider.execute({
      language: ref.language as any,
      code: ref.code,
      stdin: tc.input || "",
      timeoutMs: q.maxTimeLimit || 3000,
      memoryLimitMb: q.maxMemoryLimit || 256,
    });
    const actual = (res.stdout || "").trim();
    const expected = (tc.expectedOutput || "").trim();
    const passed = res.status === "ACCEPTED" && actual === expected;
    results.push({
      testCaseId: tc.id,
      passed,
      expectedOutput: expected,
      actualOutput: actual,
      error: res.stderr || res.compileOutput || null,
    });
  }

  const allPassed = results.every((r) => r.passed);
  return { valid: allPassed, passedCount: results.filter((r) => r.passed).length, totalCount: results.length, results };
}

export async function createCommunityQuestion(
  userId: string,
  role: string,
  input: CommunityQuestionInput
) {
  if (!input.title?.trim() || !input.description?.trim()) {
    throw new ApiError("Question title and Markdown problem statement are required", 400);
  }
  if (!input.originalityDeclared) {
    throw new ApiError("You must confirm the originality declaration before saving", 400);
  }

  const upperRole = String(role || "STUDENT").toUpperCase();
  const slug = `comm-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
  const maxMarks = Math.max(1, Number(input.maxMarks ?? 10));
  const testCases = Array.isArray(input.testCases) ? input.testCases : [];
  const eligibility =
    Array.isArray(input.usageEligibility) && input.usageEligibility.length > 0
      ? input.usageEligibility.map((e) => e.toUpperCase())
      : ["PRACTICE", "BATTLE", "CONTEST"];

  const created = await prisma.question.create({
    data: {
      title: input.title.trim(),
      slug,
      topic: input.topic?.trim() || null,
      category: input.category?.trim() || null,
      description: input.description.trim(),
      inputFormat: input.inputFormat?.trim() || null,
      outputFormat: input.outputFormat?.trim() || null,
      constraints: input.constraints?.trim() || null,
      sampleInput: input.sampleInput ?? null,
      sampleOutput: input.sampleOutput ?? null,
      difficulty: (input.difficulty || "MEDIUM").toUpperCase(),
      source: "MANUAL",
      marks: Math.round(maxMarks),
      maxMarks,
      suggestedTimeMinutes: Math.max(5, Number(input.suggestedTimeMinutes ?? 30)),
      supportedLanguages:
        Array.isArray(input.supportedLanguages) && input.supportedLanguages.length > 0
          ? input.supportedLanguages
          : ["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
      usageEligibility: eligibility,
      referenceSolution: (input.referenceSolution || null) as any,
      originalityDeclared: Boolean(input.originalityDeclared),
      authorRole: upperRole === "ADMIN" || upperRole === "SUPER_ADMIN" ? "ADMIN" : upperRole,
      workflowStatus: "DRAFT",
      isPublished: false,
      isApproved: false,
      createdBy: userId,
      ...(testCases.length > 0
        ? {
            testCases: {
              create: testCases.map((tc, idx) => ({
                input: String(tc.input ?? ""),
                expectedOutput: String(tc.expectedOutput ?? ""),
                isHidden: Boolean(tc.isHidden),
                isSample: !tc.isHidden,
                orderIndex: idx,
                marks: Number(tc.marks ?? Math.max(1, Math.floor(maxMarks / Math.max(1, testCases.length)))),
                scoreWeight: Math.round(Number(tc.marks ?? 1)),
              })),
            },
          }
        : {}),
    },
    include: { testCases: { orderBy: { orderIndex: "asc" } } },
  });

  const duplicates = await detectDuplicateQuestions(created.title, created.description, created.id);
  return { question: created, duplicates };
}

export async function updateCommunityQuestion(
  userId: string,
  role: string,
  questionId: string,
  input: Partial<CommunityQuestionInput>
) {
  const existing = await prisma.question.findUnique({
    where: { id: questionId },
    include: { testCases: true },
  });
  if (!existing) throw new ApiError("Question not found", 404);

  const upperRole = String(role || "STUDENT").toUpperCase();
  const isHod = upperRole === "ADMIN" || upperRole === "SUPER_ADMIN";
  if (!isHod && existing.createdBy !== userId) {
    throw new ApiError("You are only authorized to edit your own contributed questions", 403);
  }
  if (!isHod && (existing.workflowStatus === "PUBLISHED" || existing.battleUsageCount > 0 || existing.contestUsageCount > 0)) {
    throw new ApiError("Published questions used in competitions cannot be modified by students", 403);
  }

  const maxMarks = input.maxMarks !== undefined ? Math.max(1, Number(input.maxMarks)) : Number(existing.maxMarks);

  const updated = await prisma.$transaction(async (tx) => {
    if (Array.isArray(input.testCases)) {
      await tx.testCase.deleteMany({ where: { questionId } });
      if (input.testCases.length > 0) {
        await tx.testCase.createMany({
          data: input.testCases.map((tc, idx) => ({
            questionId,
            input: String(tc.input ?? ""),
            expectedOutput: String(tc.expectedOutput ?? ""),
            isHidden: Boolean(tc.isHidden),
            isSample: !tc.isHidden,
            orderIndex: idx,
            marks: Number(tc.marks ?? 1),
            scoreWeight: Math.round(Number(tc.marks ?? 1)),
          })),
        });
      }
    }

    return tx.question.update({
      where: { id: questionId },
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.topic !== undefined ? { topic: input.topic?.trim() || null } : {}),
        ...(input.category !== undefined ? { category: input.category?.trim() || null } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() } : {}),
        ...(input.inputFormat !== undefined ? { inputFormat: input.inputFormat?.trim() || null } : {}),
        ...(input.outputFormat !== undefined ? { outputFormat: input.outputFormat?.trim() || null } : {}),
        ...(input.constraints !== undefined ? { constraints: input.constraints?.trim() || null } : {}),
        ...(input.sampleInput !== undefined ? { sampleInput: input.sampleInput } : {}),
        ...(input.sampleOutput !== undefined ? { sampleOutput: input.sampleOutput } : {}),
        ...(input.difficulty !== undefined ? { difficulty: input.difficulty.toUpperCase() } : {}),
        ...(input.maxMarks !== undefined ? { maxMarks, marks: Math.round(maxMarks) } : {}),
        ...(input.suggestedTimeMinutes !== undefined
          ? { suggestedTimeMinutes: Math.max(5, Number(input.suggestedTimeMinutes)) }
          : {}),
        ...(Array.isArray(input.supportedLanguages)
          ? { supportedLanguages: input.supportedLanguages }
          : {}),
        ...(Array.isArray(input.usageEligibility)
          ? { usageEligibility: input.usageEligibility.map((e) => e.toUpperCase()) }
          : {}),
        ...(input.referenceSolution !== undefined
          ? { referenceSolution: input.referenceSolution as any }
          : {}),
        version: { increment: 1 },
      },
      include: { testCases: { orderBy: { orderIndex: "asc" } } },
    });
  });

  return updated;
}

export async function submitCommunityQuestion(userId: string, role: string, questionId: string) {
  const q = await prisma.question.findUnique({
    where: { id: questionId },
    include: { testCases: true },
  });
  if (!q) throw new ApiError("Question not found", 404);

  const upperRole = String(role || "STUDENT").toUpperCase();
  const isHod = upperRole === "ADMIN" || upperRole === "SUPER_ADMIN";
  const isFaculty = upperRole === "FACULTY";
  if (!isHod && q.createdBy !== userId) {
    throw new ApiError("You can only submit your own questions", 403);
  }
  if (!q.originalityDeclared) {
    throw new ApiError("Originality declaration is required before submission", 400);
  }

  // Validate reference solution against configured test cases using E2B
  const validation = await validateQuestionReferenceSolution(questionId);
  if (!validation.valid) {
    throw new ApiError(
      `Reference solution failed ${validation.totalCount - validation.passedCount}/${validation.totalCount} test case(s). Fix before submitting.`,
      400
    );
  }

  // Faculty & HOD publish directly without HOD approval; Student goes to PENDING_REVIEW
  if (isFaculty || isHod) {
    const updated = await prisma.question.update({
      where: { id: questionId },
      data: {
        workflowStatus: "PUBLISHED",
        isPublished: true,
        isApproved: true,
        reviewedBy: userId,
        reviewedAt: new Date(),
      },
    });
    return { question: updated, validation };
  }

  const updated = await prisma.question.update({
    where: { id: questionId },
    data: {
      workflowStatus: "PENDING_REVIEW",
      isPublished: false,
      isApproved: false,
    },
  });
  return { question: updated, validation };
}

export async function reviewCommunityQuestion(
  hodId: string,
  questionId: string,
  input: {
    action: "APPROVE" | "REQUEST_CHANGES" | "REJECT" | "ARCHIVE";
    feedback?: string;
    difficulty?: string;
    maxMarks?: number;
  }
) {
  const q = await prisma.question.findUnique({ where: { id: questionId } });
  if (!q) throw new ApiError("Question not found", 404);

  const action = String(input.action || "").toUpperCase();
  let workflowStatus = q.workflowStatus;
  let isPublished = q.isPublished;
  let isApproved = q.isApproved;

  if (action === "APPROVE") {
    const validation = await validateQuestionReferenceSolution(questionId);
    if (!validation.valid) {
      throw new ApiError("Cannot publish: private reference solution failed configured test cases", 400);
    }
    workflowStatus = "PUBLISHED";
    isPublished = true;
    isApproved = true;
  } else if (action === "REQUEST_CHANGES") {
    workflowStatus = "CHANGES_REQUESTED";
    isPublished = false;
    isApproved = false;
  } else if (action === "REJECT") {
    workflowStatus = "REJECTED";
    isPublished = false;
    isApproved = false;
  } else if (action === "ARCHIVE") {
    workflowStatus = "ARCHIVED";
    isPublished = false;
    isApproved = false;
  } else {
    throw new ApiError("Invalid review action", 400);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.question.update({
      where: { id: questionId },
      data: {
        workflowStatus,
        isPublished,
        isApproved,
        reviewFeedback: input.feedback?.trim() || null,
        reviewedBy: hodId,
        reviewedAt: new Date(),
        ...(input.difficulty ? { difficulty: input.difficulty.toUpperCase() } : {}),
        ...(input.maxMarks !== undefined
          ? { maxMarks: Number(input.maxMarks), marks: Math.round(Number(input.maxMarks)) }
          : {}),
      },
    });

    await tx.auditLog.create({
      data: {
        actorId: hodId,
        action: `COMMUNITY_QUESTION_${action}`,
        resource: "Question",
        resourceId: questionId,
        details: { workflowStatus, feedback: input.feedback || null },
      },
    });

    if (q.createdBy) {
      await tx.notification.create({
        data: {
          userId: q.createdBy,
          type: action === "APPROVE" ? "SUCCESS" : action === "REJECT" ? "WARNING" : "INFO",
          title: `Question Review: ${q.title}`,
          content:
            action === "APPROVE"
              ? "Your contributed question was approved and published to the Central Question Bank (+20 points)."
              : `Status updated to ${workflowStatus}${input.feedback ? `: ${input.feedback}` : "."}`,
          link: "/student/contributions",
        },
      });
    }

    return saved;
  });

  if (action === "APPROVE" && q.createdBy && q.authorRole === "STUDENT") {
    await awardContributionPointsIdempotent({
      userId: q.createdBy,
      userType: "STUDENT",
      action: "QUESTION_APPROVED",
      points: 20,
      referenceType: "Question",
      referenceId: questionId,
    });
  }

  return updated;
}

export async function getMyContributions(userId: string) {
  const [questions, ledger] = await Promise.all([
    prisma.question.findMany({
      where: { createdBy: userId },
      orderBy: { updatedAt: "desc" },
      include: {
        testCases: { orderBy: { orderIndex: "asc" } },
      },
    }),
    prisma.communityPointsLedger.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const contributionPoints = ledger.reduce((sum, l) => sum + l.points, 0);

  return {
    summary: {
      total: questions.length,
      drafts: questions.filter((q) => q.workflowStatus === "DRAFT").length,
      pendingReview: questions.filter((q) => q.workflowStatus === "PENDING_REVIEW").length,
      approved: questions.filter((q) => q.workflowStatus === "APPROVED" || q.workflowStatus === "PUBLISHED").length,
      published: questions.filter((q) => q.workflowStatus === "PUBLISHED" && q.isPublished).length,
      changesRequested: questions.filter((q) => q.workflowStatus === "CHANGES_REQUESTED").length,
      rejected: questions.filter((q) => q.workflowStatus === "REJECTED").length,
      battleUsageCount: questions.reduce((s, q) => s + q.battleUsageCount, 0),
      contestUsageCount: questions.reduce((s, q) => s + q.contestUsageCount, 0),
      contributionPoints,
    },
    questions,
    ledger,
  };
}

export async function getHodQuestionBankOverview(params: {
  status?: string;
  difficulty?: string;
  topic?: string;
  search?: string;
}) {
  const where: any = {};
  if (params.status && params.status !== "ALL") {
    if (params.status === "FACULTY") where.authorRole = "FACULTY";
    else where.workflowStatus = params.status;
  }
  if (params.difficulty && params.difficulty !== "ALL") {
    where.difficulty = params.difficulty.toUpperCase();
  }
  if (params.topic && params.topic !== "ALL") {
    where.topic = { contains: params.topic, mode: "insensitive" };
  }
  if (params.search?.trim()) {
    where.title = { contains: params.search.trim(), mode: "insensitive" };
  }

  const [
    total,
    pendingStudentApprovals,
    facultyContributions,
    published,
    rejected,
    archived,
    allMeta,
    questions,
  ] = await Promise.all([
    prisma.question.count(),
    prisma.question.count({ where: { workflowStatus: "PENDING_REVIEW" } }),
    prisma.question.count({ where: { authorRole: "FACULTY" } }),
    prisma.question.count({ where: { workflowStatus: "PUBLISHED", isPublished: true } }),
    prisma.question.count({ where: { workflowStatus: "REJECTED" } }),
    prisma.question.count({ where: { workflowStatus: "ARCHIVED" } }),
    prisma.question.findMany({
      select: { id: true, title: true, difficulty: true, topic: true, workflowStatus: true, createdBy: true, battleUsageCount: true, contestUsageCount: true },
    }),
    prisma.question.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }],
      take: 150,
      include: {
        _count: { select: { testCases: true } },
      },
    }),
  ]);

  const difficultyDistribution: Record<string, number> = { EASY: 0, MEDIUM: 0, HARD: 0 };
  const topicDistribution: Record<string, number> = {};
  const titleMap = new Map<string, Array<{ id: string; title: string }>>();

  for (const m of allMeta) {
    difficultyDistribution[m.difficulty] = (difficultyDistribution[m.difficulty] || 0) + 1;
    const t = m.topic || "General";
    topicDistribution[t] = (topicDistribution[t] || 0) + 1;
    const nt = normalizeText(m.title);
    if (nt) {
      const arr = titleMap.get(nt) || [];
      arr.push({ id: m.id, title: m.title });
      titleMap.set(nt, arr);
    }
  }

  const duplicateAlerts = Array.from(titleMap.values()).filter((g) => g.length > 1);

  const authorIds = Array.from(new Set(questions.map((q) => q.createdBy).filter(Boolean) as string[]));
  const authors = authorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: authorIds } },
        select: { id: true, fullName: true, registrationNumber: true, role: true },
      })
    : [];
  const authorMap = new Map(authors.map((a) => [a.id, a]));

  return {
    counts: {
      total,
      pendingStudentApprovals,
      facultyContributions,
      published,
      rejected,
      archived,
      duplicateAlertCount: duplicateAlerts.length,
    },
    difficultyDistribution,
    topicDistribution,
    duplicateAlerts,
    questions: questions.map((q) => ({
      ...q,
      referenceSolution: undefined,
      author: q.createdBy ? authorMap.get(q.createdBy) || null : null,
    })),
  };
}

/**
 * Automatic random question selection for Battles & Contests.
 * Excludes questions authored by any participant so authors never receive their own problems.
 */
export async function selectQuestionsForCompetition(params: {
  mode: "BATTLE" | "CONTEST";
  count: number;
  difficulty?: string | null;
  topic?: string | null;
  language?: string | null;
  participantUserIds: string[];
}) {
  const count = Math.max(1, params.count);
  const where: any = {
    isPublished: true,
    isApproved: true,
    workflowStatus: "PUBLISHED",
    usageEligibility: { has: params.mode },
    ...(params.participantUserIds.length > 0
      ? { OR: [{ createdBy: null }, { createdBy: { notIn: params.participantUserIds } }] }
      : {}),
  };

  if (params.difficulty && params.difficulty !== "MIXED") {
    where.difficulty = params.difficulty.toUpperCase();
  }
  if (params.topic) {
    where.topic = { contains: params.topic, mode: "insensitive" };
  }
  if (params.language) {
    where.supportedLanguages = { has: params.language.toUpperCase() };
  }

  let pool = await prisma.question.findMany({
    where,
    select: {
      id: true,
      difficulty: true,
      maxMarks: true,
      createdBy: true,
      authorRole: true,
      battleUsageCount: true,
      contestUsageCount: true,
    },
  });

  // Fallback without difficulty filter if strict filter returned 0, still excluding participants & unapproved
  if (pool.length === 0 && params.difficulty && params.difficulty !== "MIXED") {
    const relaxedWhere = { ...where };
    delete relaxedWhere.difficulty;
    pool = await prisma.question.findMany({
      where: relaxedWhere,
      select: {
        id: true,
        difficulty: true,
        maxMarks: true,
        createdBy: true,
        authorRole: true,
        battleUsageCount: true,
        contestUsageCount: true,
      },
    });
  }

  if (pool.length === 0) {
    throw new ApiError(
      `Insufficient eligible published questions for ${params.mode.toLowerCase()} (excluding participant-authored questions).`,
      400
    );
  }

  // Fisher-Yates shuffle using crypto.randomInt
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const selected = shuffled.slice(0, Math.min(count, shuffled.length));

  // Increment usage counts & award first-time usage points to student authors
  for (const q of selected) {
    await prisma.question.update({
      where: { id: q.id },
      data:
        params.mode === "BATTLE"
          ? { battleUsageCount: { increment: 1 } }
          : { contestUsageCount: { increment: 1 } },
    });
    if (q.createdBy && q.authorRole === "STUDENT") {
      await awardContributionPointsIdempotent({
        userId: q.createdBy,
        userType: "STUDENT",
        action: params.mode === "BATTLE" ? "FIRST_BATTLE_USAGE" : "FIRST_CONTEST_USAGE",
        points: params.mode === "BATTLE" ? 5 : 10,
        referenceType: "Question",
        referenceId: q.id,
      });
    }
  }

  return selected;
}
