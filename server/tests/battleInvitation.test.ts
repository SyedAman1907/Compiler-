import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockTx, mockPrisma } = vi.hoisted(() => {
  const tx = {
    codingBattle: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    battleParticipant: {
      create: vi.fn(),
      update: vi.fn(),
    },
  };
  const prisma = {
    codingBattle: tx.codingBattle,
    battleParticipant: tx.battleParticipant,
    $transaction: vi.fn(async (cb: any) => cb(tx)),
  };
  return { mockTx: tx, mockPrisma: prisma };
});

vi.mock("../src/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("../src/services/submission.service", () => ({
  enqueueSubmissionProcessing: vi.fn(),
  getIo: vi.fn(() => null),
}));
vi.mock("../src/queues/connection", () => ({ addBattleJob: vi.fn() }));

import {
  createBattle,
  joinByInvitationCode,
  swapParticipants,
} from "../src/features/battles/battle.service";
import { generateInstitutionalEmail } from "../src/services/profile.service";

describe("Battle Shared Invitation Code & Institutional Email", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("generates lowercase institutional email from registration number", () => {
    expect(generateInstitutionalEmail("24091A0514")).toBe("24091a0514@rgmcet.edu.in");
    expect(generateInstitutionalEmail(" 25095A0501 ")).toBe("25095a0501@rgmcet.edu.in");
  });

  it("creates 1v1 lobby with creator registered as 1/2 in Team A and a shared code", async () => {
    mockTx.codingBattle.create.mockResolvedValue({ id: "b-1", invitationCode: "BTL-AABBCC" });
    mockTx.battleParticipant.create.mockResolvedValue({ id: "p-1", team: "A" });
    mockTx.codingBattle.findUnique.mockResolvedValue({
      id: "b-1",
      maxParticipants: 2,
      invitationCode: "BTL-AABBCC",
      participants: [{ userId: "u-1", team: "A", isReady: false }],
    });

    const battle = await createBattle(
      { title: "1v1 Solo Duel", type: "DUEL_1V1", difficulty: "MEDIUM" },
      "u-1"
    );
    expect(mockTx.battleParticipant.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ battleId: "b-1", userId: "u-1", team: "A" }),
      })
    );
    expect(battle.participants).toHaveLength(1);
    expect(battle.maxParticipants).toBe(2);
    expect(battle.invitationCode).toBe("BTL-AABBCC");
  });

  it("allocates joining players FCFS to Team A up to capacity then Team B, and rejects overbooking", async () => {
    mockTx.codingBattle.findFirst.mockResolvedValue({
      id: "b-2v2",
      title: "2v2 Battle",
      status: "WAITING",
      maxParticipants: 4,
      invitationCode: "BTL-112233",
      participants: [
        { userId: "u-1", team: "A" },
        { userId: "u-2", team: "A" },
      ],
    });
    mockTx.battleParticipant.create.mockResolvedValue({ id: "p-3", team: "B" });

    const res = await joinByInvitationCode("BTL-112233", "u-3");
    expect(res.team).toBe("B");

    mockTx.codingBattle.findFirst.mockResolvedValue({
      id: "b-2v2",
      title: "2v2 Battle",
      status: "WAITING",
      maxParticipants: 4,
      invitationCode: "BTL-112233",
      participants: [
        { userId: "u-1", team: "A" },
        { userId: "u-2", team: "A" },
        { userId: "u-3", team: "B" },
        { userId: "u-4", team: "B" },
      ],
    });
    await expect(joinByInvitationCode("BTL-112233", "u-5")).rejects.toThrow(/full/i);
  });

  it("blocks unauthorized non-leader from swapping participants", async () => {
    mockTx.codingBattle.findUnique.mockResolvedValue({
      id: "b-2v2",
      creatorId: "u-1",
      status: "WAITING",
      participants: [
        { id: "p-1", userId: "u-1", team: "A" },
        { id: "p-3", userId: "u-3", team: "B" },
      ],
    });
    await expect(swapParticipants("b-2v2", "u-2", "u-1", "u-3")).rejects.toThrow(/leader/i);
  });
});
