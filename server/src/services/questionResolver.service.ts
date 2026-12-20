import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export type QuestionKind = "problem" | "question";

export interface ResolvedTestCase {
  id: string;
  input: string;
  expectedOutput: string;
  isHidden: boolean;
  isSample: boolean;
  marks: number;
  orderIndex: number;
}

export interface ResolvedQuestion {
  id: string;
  kind: QuestionKind;
  title: string;
  slug: string;
  description: string;
  marks: number;
  maxMarks: number;
  difficulty: string;
  allowedLanguages: string[];
  maxTimeLimit: number;
  maxMemoryLimit: number;
  isPublished: boolean;
  isApproved: boolean;
  testCases: ResolvedTestCase[];
}

/**
 * Canonical question resolver.
 *
 * Resolves a single question reference across the Problem and Question tables
 * into one normalized shape, so Run and Submit always evaluate the same
 * published question version without creating duplicate records.
 */
export async function resolveQuestion(
  questionId: string,
  opts: { requirePublished?: boolean; includeHidden?: boolean } = {}
): Promise<ResolvedQuestion> {
  const { requirePublished = false, includeHidden = false } = opts;

  const [problemRow, questionRow] = await Promise.all([
    prisma.problem.findUnique({
      where: { id: questionId },
      include: {
        testCases: {
          where: includeHidden ? {} : { isHidden: false },
          orderBy: { orderIndex: "asc" },
        },
      },
    }),
    prisma.question.findUnique({
      where: { id: questionId },
      include: {
        testCases: {
          where: includeHidden ? {} : { isHidden: false },
          orderBy: { orderIndex: "asc" },
        },
      },
    }),
  ]);

  const row: any = problemRow ?? questionRow;
  if (!row) {
    throw new ApiError("Question or problem not found", 404);
  }

  const kind: QuestionKind = problemRow ? "problem" : "question";
  const isPublished = kind === "problem" ? row.isPublished : row.isPublished;
  const isApproved = kind === "problem" ? row.isApproved : row.isApproved;

  if (requirePublished && !isPublished) {
    throw new ApiError("Question is not published", 403);
  }

  return {
    id: row.id,
    kind,
    title: row.title,
    slug: row.slug,
    description: row.description,
    marks: Number(row.marks ?? 0),
    maxMarks: Number(kind === "problem" ? row.marks : row.maxMarks ?? row.marks ?? 10),
    difficulty: row.difficulty ?? "MEDIUM",
    allowedLanguages: Array.isArray(row.supportedLanguages)
      ? row.supportedLanguages
      : Array.isArray((row as any).allowedLanguages)
        ? (row as any).allowedLanguages
        : ["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
    maxTimeLimit: Number(row.maxTimeLimit ?? 5000),
    maxMemoryLimit: Number(row.maxMemoryLimit ?? 256),
    isPublished,
    isApproved,
    testCases: row.testCases.map((tc: any) => ({
      id: tc.id,
      input: tc.input,
      expectedOutput: tc.expectedOutput,
      isHidden: Boolean(tc.isHidden),
      isSample: Boolean(tc.isSample),
      marks: Number(tc.marks ?? 0),
      orderIndex: tc.orderIndex,
    })),
  };
}

/**
 * Resolve the submission link fields (problemId / questionId) for a resolved question.
 */
export function submissionLinks(kind: QuestionKind, id: string) {
  return kind === "problem"
    ? { problemId: id, questionId: null }
    : { problemId: null, questionId: id };
}
