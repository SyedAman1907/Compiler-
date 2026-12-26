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

describe("placementScoring.engine", () => {
  it("validates default policy weights sum to 100% and rejects invalid sums", () => {
    expect(validatePolicyWeights(DEFAULT_PLACEMENT_POLICY).valid).toBe(true);
    const bad = validatePolicyWeights({
      relativeWeights: { completion: 40, marks: 25, efficiency: 15, consistency: 15, frequency: 10 },
    });
    expect(bad.valid).toBe(false);
    expect(bad.errors[0]).toContain("relativeWeights");
  });

  it("assigns equal competition ranks for tied scores and ignores unranked nulls", () => {
    const items = [
      { reg: "A", score: 85 },
      { reg: "B", score: 90 },
      { reg: "C", score: 85 },
      { reg: "D", score: 70 },
      { reg: "E", score: null },
    ];
    const ranks = assignCompetitionRanks(items, (x) => x.score, (x) => x.reg);
    expect(ranks.get(items[1])).toBe(1);
    expect(ranks.get(items[0])).toBe(2);
    expect(ranks.get(items[2])).toBe(2);
    expect(ranks.get(items[3])).toBe(4);
    expect(ranks.get(items[4])).toBeNull();
  });

  it("computes percentiles safely for single, multiple, and empty cohorts", () => {
    expect(computePercentile(1, 1)).toBe(100);
    expect(computePercentile(1, 10)).toBe(100);
    expect(computePercentile(10, 10)).toBe(0);
    expect(computePercentile(12, 432)).toBeCloseTo(((432 - 12) / 431) * 100, 1);
    expect(computePercentile(null, 10)).toBeNull();
    expect(computePercentile(1, 0)).toBeNull();
  });

  it("computes solving efficiency and rejects zero/invalid/missing durations", () => {
    expect(computeSolvingEfficiency(30, 15)).toBe(100);
    expect(computeSolvingEfficiency(30, 60)).toBe(50);
    expect(computeSolvingEfficiency(30, 0)).toBeNull();
    expect(computeSolvingEfficiency(30, -5)).toBeNull();
    expect(computeSolvingEfficiency(null, 20)).toBeNull();
    expect(computeSolvingEfficiency(30, null)).toBeNull();
  });

  it("computes relative score cleanly with full data and redistributes safely when data is missing", () => {
    const full = computeRelativeScore({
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
    expect(full.completionScore).toBe(100);
    expect(full.marksScore).toBe(90);
    expect(full.score).toBeCloseTo(0.35 * 100 + 0.25 * 90 + 0.15 * 80 + 0.15 * 100 + 0.10 * 100, 2);
    expect(full.isProvisional).toBe(false);

    const partial = computeRelativeScore({
      uniqueAcceptedExperiments: 1,
      eligibleAssignedExperiments: 2,
      reviewedMarksObtained: null,
      maxEvaluatedMarks: null,
      evaluatedExperimentsCount: 0,
      efficiencyScore: null,
      consistencyScore: null,
      activeCodingDays: 6,
      targetCodingDays: 12,
    });
    expect(partial.marksScore).toBeNull();
    expect(partial.efficiencyScore).toBeNull();
    expect(partial.isProvisional).toBe(true);
    expect(partial.score).toBe(50); // both available components (completion & frequency) = 50
  });

  it("computes absolute score counting unique student once and flagging missing components", () => {
    const full = computeAbsoluteScore({
      laboratoryScores: [80, 90],
      practiceScore: 60,
      assessmentScore: 70,
      competitiveScore: 50,
    });
    expect(full.labScore).toBe(85);
    expect(full.score).toBeCloseTo(0.6 * 85 + 0.2 * 60 + 0.15 * 70 + 0.05 * 50, 2);
    expect(full.isProvisional).toBe(false);

    const noContests = computeAbsoluteScore({
      laboratoryScores: [80],
      practiceScore: 0,
      assessmentScore: null,
      competitiveScore: null,
      cohortAvailable: { laboratory: true, practice: true, assessment: false, competitive: false },
    });
    expect(noContests.assessmentScore).toBeNull();
    expect(noContests.competitiveScore).toBeNull();
    expect(noContests.score).toBe(60); // (0.6*80 + 0.2*0)/0.8 = 60
  });

  it("does not break weekly streaks on holidays, cancelled labs, no-experiment weeks, or ongoing weeks", () => {
    const res = computeWeeklyStreaks([
      { weekKey: "2026-W40", status: "COMPLETED" },
      { weekKey: "2026-W41", status: "HOLIDAY" },
      { weekKey: "2026-W42", status: "CANCELLED" },
      { weekKey: "2026-W43", status: "NO_EXPERIMENTS" },
      { weekKey: "2026-W44", status: "COMPLETED" },
      { weekKey: "2026-W45", status: "ONGOING", completedCount: 0, targetCount: 1 },
    ]);
    expect(res.eligibleWeeks).toBe(2);
    expect(res.completedWeeks).toBe(2);
    expect(res.missedWeeks).toBe(0);
    expect(res.currentStreak).toBe(2);
    expect(res.longestStreak).toBe(2);
    expect(res.consistencyScore).toBe(100);
  });

  it("computes daily streaks accurately", () => {
    const s = computeDailyStreaks(["2026-12-23", "2026-12-24", "2026-12-25"], "2026-12-26");
    expect(s.currentStreak).toBe(3);
    expect(s.longestStreak).toBe(3);
    const broken = computeDailyStreaks(["2026-12-20", "2026-12-21"], "2026-12-26");
    expect(broken.currentStreak).toBe(0);
    expect(broken.longestStreak).toBe(2);
  });

  it("computes first attempt accuracy, placement readiness categories, and evidence-based recommendations", () => {
    expect(computeFirstAttemptAccuracy(0, 0)).toBeNull();
    expect(computeFirstAttemptAccuracy(4, 3)).toBe(75);

    const insufficient = computePlacementReadiness({
      absoluteScore: null,
      dsaMasteryScore: null,
      independentScore: null,
      versatilityScore: null,
      growthScore: null,
    });
    expect(insufficient.category).toBe("Evaluation Required");

    const advanced = computePlacementReadiness({
      absoluteScore: 90,
      dsaMasteryScore: 88,
      independentScore: 86,
      versatilityScore: 90,
      growthScore: 85,
    });
    expect(advanced.category).toBe("Advanced Preparation");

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
