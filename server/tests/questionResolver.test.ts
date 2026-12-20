import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/lib/prisma", () => ({
  prisma: {
    problem: { findUnique: vi.fn() },
    question: { findUnique: vi.fn() },
  },
}));

import { resolveQuestion, submissionLinks } from "../src/services/questionResolver.service";

describe("Question Resolver", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves a Problem record", async () => {
    const { prisma } = await import("../src/lib/prisma");
    (prisma.problem.findUnique as any).mockResolvedValue({
      id: "prob-1",
      title: "Two Sum",
      slug: "two-sum",
      description: "Find two numbers that add to target",
      marks: 10,
      difficulty: "EASY",
      supportedLanguages: ["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
      maxTimeLimit: 5000,
      maxMemoryLimit: 256,
      isPublished: true,
      isApproved: true,
      testCases: [
        { id: "tc1", input: "1\n2\n3", expectedOutput: "4", isHidden: false, isSample: true, orderIndex: 0, marks: 50 },
        { id: "tc2", input: "5\n5\n10", expectedOutput: "15", isHidden: true, isSample: false, orderIndex: 1, marks: 50 },
      ],
    });
    (prisma.question.findUnique as any).mockResolvedValue(null);

    const result = await resolveQuestion("prob-1", { requirePublished: false, includeHidden: false });
    expect(result.kind).toBe("problem");
    expect(result.id).toBe("prob-1");
    expect(result.title).toBe("Two Sum");
    expect(result.isPublished).toBe(true);
    // Mock returns all test cases (Prisma where filter not applied in mock)
    expect(result.testCases.length).toBe(2);
  });

  it("resolves a Question record when Problem not found", async () => {
    const { prisma } = await import("../src/lib/prisma");
    (prisma.problem.findUnique as any).mockResolvedValue(null);
    (prisma.question.findUnique as any).mockResolvedValue({
      id: "q-1",
      title: "Lab Question",
      slug: "lab-q",
      description: "Lab question",
      maxMarks: 10,
      marks: 10,
      difficulty: "MEDIUM",
      supportedLanguages: ["PYTHON", "C", "CPP"],
      maxTimeLimit: 10000,
      maxMemoryLimit: 512,
      isPublished: true,
      isApproved: true,
      testCases: [
        { id: "tc1", input: "hello", expectedOutput: "hello", isHidden: false, isSample: true, orderIndex: 0, marks: 100 },
      ],
    });

    const result = await resolveQuestion("q-1", { requirePublished: false, includeHidden: false });
    expect(result.kind).toBe("question");
    expect(result.id).toBe("q-1");
    expect(result.title).toBe("Lab Question");
    expect(result.maxMarks).toBe(10);
  });

  it("throws 404 when neither Problem nor Question exists", async () => {
    const { prisma } = await import("../src/lib/prisma");
    (prisma.problem.findUnique as any).mockResolvedValue(null);
    (prisma.question.findUnique as any).mockResolvedValue(null);

    await expect(resolveQuestion("nonexistent")).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("submissionLinks returns correct fields for Problem", () => {
    const { problemId, questionId } = submissionLinks("problem", "prob-1");
    expect(problemId).toBe("prob-1");
    expect(questionId).toBeNull();
  });

  it("submissionLinks returns correct fields for Question", () => {
    const { problemId, questionId } = submissionLinks("question", "q-1");
    expect(problemId).toBeNull();
    expect(questionId).toBe("q-1");
  });
});
