import { describe, expect, it } from "vitest";
import { evaluateLabRecordEligibility } from "../src/services/labRecord.service";
import { isLegitimateLabExperiment } from "../src/services/labProgramLibrary.service";

describe("Laboratory Record Eligibility (Faculty Approval)", () => {
  it("disables preview and download at 0%", () => {
    expect(evaluateLabRecordEligibility(0, 2, "PENDING")).toEqual({
      rawPct: 0,
      displayPct: 0,
      canPreview: false,
      eligible: false,
      isComplete: false,
      isApproved: false,
    });
  });

  it("allows preview on partial completion, requires 100% completion + APPROVED for final download", () => {
    expect(evaluateLabRecordEligibility(1, 2, "PENDING")).toEqual({
      rawPct: 50,
      displayPct: 50,
      canPreview: true,
      eligible: false,
      isComplete: false,
      isApproved: false,
    });

    expect(evaluateLabRecordEligibility(2, 2, "PENDING")).toEqual({
      rawPct: 100,
      displayPct: 100,
      canPreview: true,
      eligible: false,
      isComplete: true,
      isApproved: false,
    });

    expect(evaluateLabRecordEligibility(2, 2, "APPROVED")).toEqual({
      rawPct: 100,
      displayPct: 100,
      canPreview: true,
      eligible: true,
      isComplete: true,
      isApproved: true,
    });
  });

  it("handles 0/0 ineligible and 1/1 approved complete record", () => {
    expect(evaluateLabRecordEligibility(0, 0, "PENDING").eligible).toBe(false);
    expect(evaluateLabRecordEligibility(1, 1, "APPROVED")).toEqual({
      rawPct: 100,
      displayPct: 100,
      canPreview: true,
      eligible: true,
      isComplete: true,
      isApproved: true,
    });
  });
});

describe("Lab Experiment Filtering", () => {
  it("excludes standalone practice problems like Two Sum", () => {
    expect(isLegitimateLabExperiment({ title: "two sum", slug: "ml-123" })).toBe(false);
    expect(isLegitimateLabExperiment({ title: "Two Sum", slug: "two-sum" })).toBe(false);
    expect(isLegitimateLabExperiment({ title: "Binary Search", slug: "practice-bs" })).toBe(false);
  });

  it("keeps legitimate laboratory experiments", () => {
    expect(
      isLegitimateLabExperiment({
        title: "Intelligent Knowledge Retrieval System using Learning by Rote",
        slug: "ml-rote-1",
      })
    ).toBe(true);
  });
});
