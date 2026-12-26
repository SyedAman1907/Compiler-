import { describe, it, expect } from "vitest";
import {
  DEFAULT_PLACEMENT_POLICY,
  assignCompetitionRanks,
  computeAbsoluteScore,
  computeDailyStreaks,
  computeFirstAttemptAccuracy,
  computePercentile,
  computePlacementReadiness,
  computeRelativeScore,
  computeSolvingEfficiency,
  computeWeeklyStreaks,
  generateTrainingRecommendations,
  validatePolicyWeights,
} from "../src/services/placementScoring.engine";

describe("placementScoring.engine (Audit-Verified Rules)", () => {
  it("validates default policy weights sum to 100% and rejects invalid sums", () => {
    expect(validatePolicyWeights(DEFAULT_PLACEMENT_POLICY).valid).toBe(true);
    const bad = validatePolicyWeights({
      relativeWeights: { completion: 40, marks: 25, efficiency: 15, consistency: 15, frequency: 10 },
    });
    expect(bad.valid).toBe(false);
    expect(bad.errors[0]).toContain("relativeWeights");
  });

  it("assigns equal competition ranks for tied scores and leaves null scores UNRANKED", () => {
    const items = [
      { reg: "A", score: 85 },
      { reg: "B", score: 90 },
      { reg: "C", score: 85 },
      { reg: "D", score: null },
      { reg: "E", score: null },
    ];
    const ranks = assignCompetitionRanks(items, (x) => x.score, (x) => x.reg);
    expect(ranks.get(items[1])).toBe(1);
    expect(ranks.get(items[0])).toBe(2);
    expect(ranks.get(items[2])).toBe(2);
    expect(ranks.get(items[3])).toBeNull();
    expect(ranks.get(items[4])).toBeNull();
  });

  it("returns null percentile when fewer than 2 ranked students exist (never fake 100th percentile)", () => {
    expect(computePercentile(1, 0)).toBeNull();
    expect(computePercentile(1, 1)).toBeNull();
    expect(computePercentile(1, 10)).toBe(100);
    expect(computePercentile(10, 10)).toBe(0);
    expect(computePercentile(12, 432)).toBeCloseTo(((432 - 12) / 431) * 100, 1);
    expect(computePercentile(null, 10)).toBeNull();
  });

  it("prevents cross-subject frequency leakage: zero CNS activity MUST yield UNRANKED (score = null)", () => {
    const cnsNoActivity = computeRelativeScore({
      uniqueAcceptedExperiments: 0,
      eligibleAssignedExperiments: 0,
      reviewedMarksObtained: null,
      maxEvaluatedMarks: null,
      evaluatedExperimentsCount: 0,
      efficiencyScore: null,
      consistencyScore: null,
      activeCodingDays: 1, // global ML coding day
      targetCodingDays: 12,
    });
    expect(cnsNoActivity.score).toBeNull();
    expect(cnsNoActivity.isProvisional).toBe(true);

    const zeroAttemptedWithAssigned = computeRelativeScore({
      uniqueAcceptedExperiments: 0,
      eligibleAssignedExperiments: 3,
      reviewedMarksObtained: null,
      maxEvaluatedMarks: null,
      evaluatedExperimentsCount: 0,
      efficiencyScore: null,
      consistencyScore: null,
      activeCodingDays: 0,
      targetCodingDays: 12,
    });
    expect(zeroAttemptedWithAssigned.score).toBeNull();
    expect(zeroAttemptedWithAssigned.completionScore).toBe(0);
  });

  it("returns null absolute score when student has zero genuine evidence", () => {
    const zeroStudent = computeAbsoluteScore({
      laboratoryScores: [null, null],
      practiceScore: 0,
      assessmentScore: null,
      competitiveScore: null,
    });
    expect(zeroStudent.score).toBeNull();
    expect(zeroStudent.isProvisional).toBe(true);
  });

  it("computes relative and absolute scores accurately when genuine evidence exists", () => {
    const ml = computeRelativeScore({
      uniqueAcceptedExperiments: 3,
      eligibleAssignedExperiments: 3,
      reviewedMarksObtained: 27,
      maxEvaluatedMarks: 30,
      evaluatedExperimentsCount: 3,
      efficiencyScore: 80,
      consistencyScore: 100,
      activeCodingDays: 12,
      targetCodingDays: 12,
    });
    expect(ml.score).toBeCloseTo(0.35 * 100 + 0.25 * 90 + 0.15 * 80 + 0.15 * 100 + 0.10 * 100, 2);
    expect(ml.isProvisional).toBe(false);

    const abs = computeAbsoluteScore({
      laboratoryScores: [ml.score, null],
      practiceScore: 60,
      assessmentScore: 70,
      competitiveScore: 50,
    });
    expect(abs.labScore).toBe(ml.score);
    expect(abs.score).toBeGreaterThan(0);
  });

  it("requires sufficient evidence before assigning Placement Readiness (1 solved problem is NOT assessed)", () => {
    const oneSolved = computePlacementReadiness({
      absoluteScore: 53.57,
      dsaMasteryScore: 100,
      independentScore: null,
      versatilityScore: 33.33,
      growthScore: null,
      uniqueSolvedCount: 1,
      evaluationCoveragePct: 16.67,
      minSolvedForReadiness: 3,
      minEvaluationCoveragePct: 30,
    });
    expect(oneSolved.score).toBeNull();
    expect(oneSolved.category).toBe("Insufficient Data — Placement Readiness Not Assessed");
    expect(oneSolved.insufficientReason).toContain("1/3");

    const advanced = computePlacementReadiness({
      absoluteScore: 90,
      dsaMasteryScore: 88,
      independentScore: 86,
      versatilityScore: 90,
      growthScore: 85,
      uniqueSolvedCount: 12,
      evaluationCoveragePct: 100,
    });
    expect(advanced.category).toBe("Advanced Preparation");
    expect(advanced.score).toBeGreaterThanOrEqual(85);
  });

  it("computes solving efficiency, weekly streaks, daily streaks, and first-attempt accuracy cleanly", () => {
    expect(computeSolvingEfficiency(30, 15)).toBe(100);
    expect(computeSolvingEfficiency(30, 60)).toBe(50);
    expect(computeSolvingEfficiency(30, 0)).toBeNull();
    expect(computeSolvingEfficiency(null, 20)).toBeNull();
    expect(computeFirstAttemptAccuracy(0, 0)).toBeNull();
    expect(computeFirstAttemptAccuracy(4, 3)).toBe(75);

    const w = computeWeeklyStreaks([
      { weekKey: "2026-W40", status: "COMPLETED" },
      { weekKey: "2026-W41", status: "HOLIDAY" },
      { weekKey: "2026-W42", status: "CANCELLED" },
      { weekKey: "2026-W43", status: "NO_EXPERIMENTS" },
      { weekKey: "2026-W44", status: "COMPLETED" },
      { weekKey: "2026-W45", status: "ONGOING", completedCount: 0, targetCount: 1 },
    ]);
    expect(w.currentStreak).toBe(2);
    expect(w.consistencyScore).toBe(100);

    const d = computeDailyStreaks(["2026-12-23", "2026-12-24", "2026-12-25"], "2026-12-26");
    expect(d.currentStreak).toBe(3);
  });

  it("generates evidence-based training recommendations only", () => {
    const recs = generateTrainingRecommendations({
      languagesUsed: [{ language: "PYTHON_ML", uniqueSolved: 3 }],
      firstAttemptAccuracy: 90,
      efficiencyScore: 45,
      labCompletionPct: 80,
      practiceSolved: 0,
      mediumHardSolved: 0,
      consistencyScore: 70,
      weakTopics: ["Graphs", "Dynamic Programming"],
      growthDelta: 8,
    });
    expect(recs.length).toBeGreaterThanOrEqual(4);
  });
});
