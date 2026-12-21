import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    communityPointsLedger: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    question: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("../src/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("../src/lib/cache", () => ({
  invalidateCachePrefix: vi.fn().mockResolvedValue(undefined),
  getOrSetCache: vi.fn((_k: string, _ttl: number, fn: any) => fn()),
}));
vi.mock("../src/services/submission.service", () => ({
  getIo: vi.fn(() => null),
}));

import { computeUnifiedLeaderboardRows } from "../src/services/leetcodeSync.service";
import {
  awardContributionPointsIdempotent,
  selectQuestionsForCompetition,
} from "../src/services/communityQuestion.service";

describe("Unified Overall Leaderboard Scoring", () => {
  it("normalizes categories cleanly and handles zero activity without division errors", () => {
    const rows = computeUnifiedLeaderboardRows(
      [
        {
          registrationNumber: "24091A0501",
          studentName: "Alice",
          section: "A1",
          group: "A",
          leetcodeUsername: "alice",
          leetcodeStatus: "LINKED",
          lastSyncedAt: null,
          leetcodeEasy: 10,
          leetcodeMedium: 5,
          leetcodeHard: 0,
          leetcodeTotal: 15,
          leetcodeWeightedRaw: 25,
          contestPoints: 50,
          contestsParticipated: 1,
          approvedContributions: 1,
          communityPoints: 20,
        },
        {
          registrationNumber: "24091A0502",
          studentName: "Bob",
          section: "A1",
          group: "A",
          leetcodeUsername: null,
          leetcodeStatus: "UNLINKED",
          lastSyncedAt: null,
          leetcodeEasy: 0,
          leetcodeMedium: 0,
          leetcodeHard: 0,
          leetcodeTotal: 0,
          leetcodeWeightedRaw: 0,
          contestPoints: 0,
          contestsParticipated: 0,
          approvedContributions: 0,
          communityPoints: 0,
        },
      ],
      { leetcodeWeight: 40, contestWeight: 40, communityWeight: 20 }
    );

    expect(rows[0].registrationNumber).toBe("24091A0501");
    expect(rows[0].rank).toBe(1);
    expect(rows[0].overallScore).toBe(100);
    expect(rows[1].registrationNumber).toBe("24091A0502");
    expect(rows[1].rank).toBe(2);
    expect(rows[1].overallScore).toBe(0);
  });
});

describe("Contribution Points Ledger & Random Question Selection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("awards contribution points idempotently only once per reference", async () => {
    mockPrisma.communityPointsLedger.findFirst.mockResolvedValueOnce(null);
    mockPrisma.communityPointsLedger.create.mockResolvedValueOnce({ id: "l-1" });

    const first = await awardContributionPointsIdempotent({
      userId: "u-1",
      userType: "STUDENT",
      action: "QUESTION_APPROVED",
      points: 20,
      referenceType: "Question",
      referenceId: "q-1",
    });
    expect(first).toEqual({ awarded: true, points: 20 });

    mockPrisma.communityPointsLedger.findFirst.mockResolvedValueOnce({ id: "l-1" });
    const dup = await awardContributionPointsIdempotent({
      userId: "u-1",
      userType: "STUDENT",
      action: "QUESTION_APPROVED",
      points: 20,
      referenceType: "Question",
      referenceId: "q-1",
    });
    expect(dup).toEqual({ awarded: false, points: 0 });
    expect(mockPrisma.communityPointsLedger.create).toHaveBeenCalledTimes(1);
  });

  it("excludes participant-authored questions and throws when insufficient eligible questions exist", async () => {
    mockPrisma.question.findMany.mockResolvedValue([]);
    await expect(
      selectQuestionsForCompetition({
        mode: "BATTLE",
        count: 3,
        difficulty: "MEDIUM",
        participantUserIds: ["u-author"],
      })
    ).rejects.toThrow(/Insufficient eligible published questions/i);

    const callArg = mockPrisma.question.findMany.mock.calls[0][0];
    expect(callArg.where.workflowStatus).toBe("PUBLISHED");
    expect(callArg.where.OR).toEqual([
      { createdBy: null },
      { createdBy: { notIn: ["u-author"] } },
    ]);
  });
});
