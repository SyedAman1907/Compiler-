import { describe, expect, it } from "vitest";
import { evaluateLabRecordEligibility } from "../src/services/labRecord.service";
import { isLegitimateLabExperiment } from "../src/services/labProgramLibrary.service";

describe("Laboratory Record Eligibility (>70% Unrounded)", () => {
  it("locks PDF at 0% and strictly at 70% (7/10)", () => {
    expect(evaluateLabRecordEligibility(0, 2)).toEqual({
      rawPct: 0,
      displayPct: 0,
      eligible: false,
      isComplete: false,
    });

    expect(evaluateLabRecordEligibility(7, 10)).toEqual({
      rawPct: 70,
      displayPct: 70,
      eligible: false,
      isComplete: false,
    });
  });

  it("enables PDF at >70% (8/10 = 80%, 9/12 = 75%) and marks 10/10 complete", () => {
    expect(evaluateLabRecordEligibility(8, 10)).toEqual({
      rawPct: 80,
      displayPct: 80,
      eligible: true,
      isComplete: false,
    });

    expect(evaluateLabRecordEligibility(9, 12)).toEqual({
      rawPct: 75,
      displayPct: 75,
      eligible: true,
      isComplete: false,
    });

    expect(evaluateLabRecordEligibility(10, 10)).toEqual({
      rawPct: 100,
      displayPct: 100,
      eligible: true,
      isComplete: true,
    });
  });

  it("handles 0/0 locked and 1/1 eligible complete record", () => {
    expect(evaluateLabRecordEligibility(0, 0).eligible).toBe(false);
    expect(evaluateLabRecordEligibility(1, 1)).toEqual({
      rawPct: 100,
      displayPct: 100,
      eligible: true,
      isComplete: true,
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
