import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockTx, mockPrisma } = vi.hoisted(() => {
  const tx = {
    question: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    testCase: {
      count: vi.fn(),
      createMany: vi.fn(),
    },
    languageStarterCode: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
  };
  const prisma = {
    subject: { findFirst: vi.fn() },
    question: { findUnique: vi.fn() },
    $transaction: vi.fn(async (cb: any) => cb(tx)),
  };
  return { mockTx: tx, mockPrisma: prisma };
});

vi.mock("../src/lib/prisma", () => ({ prisma: mockPrisma }));

import { ensureMlRoteLearningQuestion } from "../src/services/mlRoteQuestion.service";

describe("ensureMlRoteLearningQuestion (P0 FK Regression)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.subject.findFirst.mockResolvedValue({ id: "sub-ml-1" });
  });

  it("creates Question and TestCases inside a transaction without calling languageStarterCode.create on Question.id", async () => {
    mockTx.question.findUnique.mockResolvedValue(null);
    mockTx.question.create.mockResolvedValue({
      id: "q-rote-1",
      slug: "ml-learning-by-rote-retrieval",
      title: "Intelligent Knowledge Retrieval System using Learning by Rote",
      subjectId: "sub-ml-1",
    });
    mockTx.testCase.count.mockResolvedValue(0);
    mockTx.testCase.createMany.mockResolvedValue({ count: 8 });

    const res = await ensureMlRoteLearningQuestion();
    expect(res).toEqual({
      questionId: "q-rote-1",
      subjectId: "sub-ml-1",
      slug: "ml-learning-by-rote-retrieval",
      created: true,
    });
    expect(mockTx.question.create).toHaveBeenCalledTimes(1);
    expect(mockTx.testCase.createMany).toHaveBeenCalledTimes(1);
    expect(mockTx.languageStarterCode.create).not.toHaveBeenCalled();
  });

  it("is idempotent when Question and TestCases already exist", async () => {
    mockTx.question.findUnique.mockResolvedValue({
      id: "q-rote-1",
      slug: "ml-learning-by-rote-retrieval",
      subjectId: "sub-ml-1",
      starterCode: { PYTHON_ML: "print('ok')" },
    });
    mockTx.testCase.count.mockResolvedValue(8);

    const res = await ensureMlRoteLearningQuestion();
    expect(res.created).toBe(false);
    expect(mockTx.question.create).not.toHaveBeenCalled();
    expect(mockTx.testCase.createMany).not.toHaveBeenCalled();
    expect(mockTx.languageStarterCode.create).not.toHaveBeenCalled();
  });
});
