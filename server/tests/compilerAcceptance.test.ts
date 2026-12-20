import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/lib/prisma", () => ({
  prisma: {
    problem: { findUnique: vi.fn() },
    question: { findUnique: vi.fn() },
  },
}));

import { getProblemForStudent } from "../src/services/problem.service";

describe("Compiler acceptance - student-facing solution stripping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getProblemForStudent never returns starterCode/reference solution to students", async () => {
    const { prisma } = await import("../src/lib/prisma");
    (prisma.problem.findUnique as any).mockResolvedValue({
      id: "prob-1",
      title: "Two Sum",
      slug: "two-sum",
      description: "Find two numbers that add to target",
      difficulty: "EASY",
      marks: 10,
      maxTimeLimit: 5000,
      maxMemoryLimit: 256,
      isPublished: true,
      problemTagRelations: [],
      starterCode: {
        language: "PYTHON",
        code: "def solve():\n    return 'THE SOLUTION'\n",
      },
      testCases: [
        { id: "tc1", input: "1\n2", expectedOutput: "3", isSample: true, scoreWeight: 100, orderIndex: 0, marks: 10 },
      ],
    });

    const result = await getProblemForStudent("prob-1");

    // Starter/reference code must not reach the student.
    expect((result as any).starterCode).toBeUndefined();
    expect(result.title).toBe("Two Sum");
    expect(result.description).toBe("Find two numbers that add to target");
    // Public examples are returned; hidden cases are filtered at the DB layer.
    expect(result.testCases.length).toBe(1);
    expect(result.testCases[0].id).toBe("tc1");
    expect(result.testCases[0].expectedOutput).toBe("3");
  });
});
