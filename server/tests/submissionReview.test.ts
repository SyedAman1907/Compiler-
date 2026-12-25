import { describe, it, expect, vi, beforeEach } from "vitest";

const tx = {
  submission: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  labAllocation: {
    findFirst: vi.fn(),
  },
  submissionReviewAudit: {
    create: vi.fn(),
  },
  laboratoryRecord: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  labRecordEntry: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  notification: {
    create: vi.fn(),
  },
};

vi.mock("../src/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    facultyMaster: { findMany: vi.fn() },
    $transaction: vi.fn(async (cb: any) => cb(tx)),
  },
}));

vi.mock("../src/lib/cache", () => ({
  invalidateCachePrefix: vi.fn(async () => {}),
}));

vi.mock("../src/services/submission.service", () => ({
  getIo: vi.fn(() => null),
}));

import { prisma } from "../src/lib/prisma";
import { reviewSubmissionDecision } from "../src/services/submissionReview.service";

const BASE_SUB = {
  id: "sub-1",
  userId: "stu-user-1",
  facultyReviewStatus: "PENDING_REVIEW",
  decisionEditCount: 0,
  labAllocationId: "alloc-ml-1",
  user: { id: "stu-user-1", fullName: "Test Student", registrationNumber: "24091A0514" },
  question: {
    id: "q-1",
    title: "Linear Regression",
    subject: { code: "ML" },
    labQuestions: [{ orderIndex: 0 }],
  },
  problem: null,
  labSchedule: null,
  labAllocation: { id: "alloc-ml-1", subjectCode: "ML" },
};

describe("Faculty Submission Approval & Strict One-Time Decision Edit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (prisma.user.findUnique as any).mockResolvedValue({
      id: "fac-user-1",
      fullName: "Dr. K. Nageswara Reddy",
      email: "k.nageswarareddy@rgmcet.edu.in",
      role: "FACULTY",
      registrationNumber: "FACML01",
      facultyProfile: { employeeId: "FACML01" },
    });
    (prisma.facultyMaster.findMany as any).mockResolvedValue([
      { id: "fm-ml-1", name: "Dr. K. Nageswara Reddy", email: "k.nageswarareddy@rgmcet.edu.in", employeeId: "FACML01" },
    ]);
    tx.labAllocation.findFirst.mockResolvedValue({ id: "alloc-ml-1", subjectCode: "ML" });
    tx.laboratoryRecord.findFirst.mockResolvedValue({ id: "rec-1" });
    tx.labRecordEntry.findUnique.mockResolvedValue({ id: "entry-1" });
    tx.labRecordEntry.findMany.mockResolvedValue([{ entryApprovalStatus: "APPROVED" }]);
    tx.submissionReviewAudit.create.mockResolvedValue({});
    tx.notification.create.mockResolvedValue({});
  });

  it("blocks HOD from approving, rejecting, or editing (403)", async () => {
    await expect(
      reviewSubmissionDecision("sub-1", "hod-1", "ADMIN", { action: "APPROVE" })
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      reviewSubmissionDecision("sub-1", "hod-1", "SUPER_ADMIN", { action: "REJECT", remarks: "x" })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("blocks unrelated faculty not assigned to subject allocation (403)", async () => {
    tx.submission.findUnique.mockResolvedValue(BASE_SUB);
    tx.labAllocation.findFirst.mockResolvedValue(null);
    await expect(
      reviewSubmissionDecision("sub-1", "fac-other", "FACULTY", { action: "APPROVE" })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("requires a reason on initial rejection (400)", async () => {
    tx.submission.findUnique.mockResolvedValue(BASE_SUB);
    await expect(
      reviewSubmissionDecision("sub-1", "fac-user-1", "FACULTY", { action: "REJECT", remarks: "   " })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("initial approval keeps decisionEditCount = 0 (1/1 remaining) and approves lab record", async () => {
    tx.submission.findUnique
      .mockResolvedValueOnce(BASE_SUB)
      .mockResolvedValueOnce({
        id: "sub-1",
        userId: "stu-user-1",
        facultyReviewStatus: "APPROVED",
        facultyReviewedBy: "fac-user-1",
        facultyReviewedAt: new Date(),
        facultyReviewRemarks: "Well implemented",
        decisionEditCount: 0,
      });
    tx.submission.updateMany.mockResolvedValue({ count: 1 });

    const res = await reviewSubmissionDecision("sub-1", "fac-user-1", "FACULTY", {
      action: "APPROVE",
      remarks: "Well implemented",
    });

    expect(res.facultyReviewStatus).toBe("APPROVED");
    expect(res.decisionEditCount).toBe(0);
    expect(res.decisionEditsRemaining).toBe(1);
    expect(res.isFinalLocked).toBe(false);
    expect(tx.laboratoryRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ approvalStatus: "APPROVED" }) })
    );
    expect(tx.submissionReviewAudit.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "INITIAL_APPROVE", editNumber: 0 }) })
    );
  });

  it("one-time edit APPROVED -> REJECTED requires reason, increments count to 1, and locks record", async () => {
    tx.submission.findUnique
      .mockResolvedValueOnce({ ...BASE_SUB, facultyReviewStatus: "APPROVED", decisionEditCount: 0 })
      .mockResolvedValueOnce({
        id: "sub-1",
        userId: "stu-user-1",
        facultyReviewStatus: "REJECTED",
        facultyReviewedBy: "fac-user-1",
        facultyReviewedAt: new Date(),
        facultyReviewRemarks: "Wrong normalization formula",
        decisionEditCount: 1,
      });
    tx.submission.updateMany.mockResolvedValue({ count: 1 });
    tx.labRecordEntry.findMany.mockResolvedValue([{ entryApprovalStatus: "CORRECTION_REQUIRED" }]);

    const res = await reviewSubmissionDecision("sub-1", "fac-user-1", "FACULTY", {
      action: "REJECT",
      remarks: "Wrong normalization formula",
    });

    expect(res.facultyReviewStatus).toBe("REJECTED");
    expect(res.decisionEditCount).toBe(1);
    expect(res.decisionEditsRemaining).toBe(0);
    expect(res.isFinalLocked).toBe(true);
    expect(tx.submission.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "sub-1", decisionEditCount: 0, facultyReviewStatus: "APPROVED" }),
      })
    );
    expect(tx.laboratoryRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ approvalStatus: "PENDING" }) })
    );
    expect(tx.submissionReviewAudit.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "EDIT_APPROVE_TO_REJECT", editNumber: 1 }) })
    );
  });

  it("blocks second or concurrent edit with 409 Final Decision Locked", async () => {
    tx.submission.findUnique.mockResolvedValue({
      ...BASE_SUB,
      facultyReviewStatus: "REJECTED",
      decisionEditCount: 1,
    });
    tx.submission.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      reviewSubmissionDecision("sub-1", "fac-user-1", "FACULTY", {
        action: "APPROVE",
        remarks: "Trying to bypass lock",
      })
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});
