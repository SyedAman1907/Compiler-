import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock Prisma - factory function to avoid TDZ issues
vi.mock("../src/lib/prisma", () => {
  const mockFindUnique = vi.fn();
  const mockUpsert = vi.fn();
  const mockDelete = vi.fn();
  const mockAuditLogCreate = vi.fn();
  const mockUserUpdate = vi.fn();
  return {
    prisma: {
      platformSettings: {
        findUnique: mockFindUnique,
        upsert: mockUpsert,
        delete: mockDelete,
      },
      user: {
        update: mockUserUpdate,
      },
      auditLog: {
        create: mockAuditLogCreate,
      },
    },
    __mockFindUnique: mockFindUnique,
    __mockUpsert: mockUpsert,
    __mockAuditLogCreate: mockAuditLogCreate,
  };
});

import { env } from "../src/config/env";

// Override env for testing
vi.mock("../src/config/env", () => ({
  env: {
    MAX_ASSESSMENT_VIOLATIONS: "3",
  } as any,
}));

import {
  getHodAntiCheatingPolicy,
  updateHodAntiCheatingPolicy,
} from "../src/services/assessmentPolicy.service";
import { __mockFindUnique, __mockUpsert, __mockAuditLogCreate } from "../src/lib/prisma";

describe("Anti-Cheating Policy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getHodAntiCheatingPolicy returns institutional defaults when no settings exist", async () => {
    __mockFindUnique.mockResolvedValue(null);

    const policy = await getHodAntiCheatingPolicy();
    expect(policy.maxLabViolations).toBe(3);
    expect(policy.maxContestViolations).toBe(3);
    expect(policy.practiceMaxViolations).toBe(3);
    expect(policy.forcedFullscreen).toBe(false);
    expect(policy.automaticMaximization).toBe(false);
    expect(policy.internalNavigationViolation).toBe(false);
    expect(policy.startNewSessionBypass).toBe(false);
    expect(policy.suspensionDurationHours).toBe(24);
    expect(policy.gracePeriodSeconds).toBe(3); // Default 3000ms / 1000
  });

  it("updateHodAntiCheatingPolicy saves clamped values via upsert", async () => {
    const existing = {
      maxLabViolations: 3,
      maxContestViolations: 3,
      gracePeriodMs: 3000,
    };
    const practice = {
      enabled: true,
      maxViolations: 3,
      requireFullscreen: false,
      allowClipboard: true,
      showWatermark: true,
    };
    // Return existing on first call (getHodAntiCheatingPolicy), then upsert saves clamped values
    __mockFindUnique
      .mockResolvedValueOnce({ value: existing, updatedAt: new Date(), updatedBy: "admin-1" })
      .mockResolvedValueOnce({ value: practice, updatedAt: new Date(), updatedBy: "admin-1" });
    __mockUpsert.mockResolvedValue({});
    __mockAuditLogCreate.mockResolvedValue({});

    await updateHodAntiCheatingPolicy("admin-1", {
      maxLabViolations: 10, // Should be clamped to 5
      maxContestViolations: 0, // Should be clamped to 1
      gracePeriodMs: 5000,
    });

    // Check that upsert was called with clamped values
    const upsertCalls = __mockUpsert.mock.calls;
    const cfgUpsertCall = upsertCalls.find(
      (call: any) => call[0]?.where?.key === "assessment_policy_config"
    );
    expect(cfgUpsertCall).toBeDefined();
    const savedCfg = cfgUpsertCall[0].update.value;
    expect(savedCfg.maxLabViolations).toBe(5); // Clamped from 10 to 5
    expect(savedCfg.maxContestViolations).toBe(1); // Clamped from 0 to 1
    expect(savedCfg.gracePeriodMs).toBe(5000);

    expect(__mockUpsert).toHaveBeenCalledTimes(2);
    expect(__mockAuditLogCreate).toHaveBeenCalledTimes(1);
  });
});
