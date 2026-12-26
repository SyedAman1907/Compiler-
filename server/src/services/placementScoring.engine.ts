/**
 * Pure, deterministic mathematical scoring engine for the University-Level Placement Leaderboard.
 * Zero database or framework dependencies — safe for thorough unit testing and reuse everywhere.
 */

export interface RelativeWeights {
  completion: number; // default 35
  marks: number; // default 25
  efficiency: number; // default 15
  consistency: number; // default 15
  frequency: number; // default 10
}

export interface AbsoluteWeights {
  laboratory: number; // default 60
  practice: number; // default 20
  assessment: number; // default 15
  competitive: number; // default 5
}

export interface ReadinessWeights {
  absolute: number; // default 30
  dsa: number; // default 25
  independent: number; // default 20
  versatility: number; // default 15
  growth: number; // default 10
}

export interface DifficultyWeights {
  easy: number; // default 1
  medium: number; // default 2
  hard: number; // default 3
}

export interface ReadinessThresholds {
  advancedMin: number; // default 85
  placementMin: number; // default 70
  developingMin: number; // default 50
}

export interface PlacementPolicyConfig {
  version: number;
  label: string;
  relativeWeights: RelativeWeights;
  absoluteWeights: AbsoluteWeights;
  readinessWeights: ReadinessWeights;
  difficultyWeights: DifficultyWeights;
  defaultBenchmarksMin: { easy: number; medium: number; hard: number };
  readinessThresholds: ReadinessThresholds;
  weeklyTarget: number;
  monthlyActiveDayTarget: number;
  practiceWeightedTarget: number;
  minEvaluationCoveragePct: number;
  minSolvedForSpeedRank: number;
  holidayDates: string[];
}

export const DEFAULT_PLACEMENT_POLICY: PlacementPolicyConfig = {
  version: 1,
  label: "Default University Policy (v1)",
  relativeWeights: {
    completion: 35,
    marks: 25,
    efficiency: 15,
    consistency: 15,
    frequency: 10,
  },
  absoluteWeights: {
    laboratory: 60,
    practice: 20,
    assessment: 15,
    competitive: 5,
  },
  readinessWeights: {
    absolute: 30,
    dsa: 25,
    independent: 20,
    versatility: 15,
    growth: 10,
  },
  difficultyWeights: {
    easy: 1,
    medium: 2,
    hard: 3,
  },
  defaultBenchmarksMin: {
    easy: 15,
    medium: 30,
    hard: 60,
  },
  readinessThresholds: {
    advancedMin: 85,
    placementMin: 70,
    developingMin: 50,
  },
  weeklyTarget: 1,
  monthlyActiveDayTarget: 12,
  practiceWeightedTarget: 30,
  minEvaluationCoveragePct: 30,
  minSolvedForSpeedRank: 1,
  holidayDates: [],
};

export type ReadinessCategory =
  | "Advanced Preparation"
  | "Placement Preparation"
  | "Developing Skills"
  | "Additional Training Recommended"
  | "Insufficient Data — Placement Readiness Not Assessed";

export function clamp100(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function round2(value: number | null | undefined): number | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function sumWeights(obj: Record<string, number>): number {
  return Object.values(obj).reduce((acc, v) => acc + (Number(v) || 0), 0);
}

export function validatePolicyWeights(
  policy: Partial<PlacementPolicyConfig>
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const check = (name: string, obj?: Record<string, number>) => {
    if (!obj) return;
    for (const [k, v] of Object.entries(obj)) {
      if (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 100) {
        errors.push(`${name}.${k} must be between 0 and 100`);
      }
    }
    const total = sumWeights(obj);
    if (Math.abs(total - 100) > 0.01) {
      errors.push(`${name} must sum to exactly 100% (currently ${round2(total)}%)`);
    }
  };
  check("relativeWeights", policy.relativeWeights as any);
  check("absoluteWeights", policy.absoluteWeights as any);
  check("readinessWeights", policy.readinessWeights as any);

  if (policy.readinessThresholds) {
    const { advancedMin, placementMin, developingMin } = policy.readinessThresholds;
    if (!(advancedMin > placementMin && placementMin > developingMin && developingMin >= 0 && advancedMin <= 100)) {
      errors.push("readinessThresholds must satisfy 100 >= advancedMin > placementMin > developingMin >= 0");
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Standard competition ranking (1, 1, 3, ...).
 * Equal rounded scores ALWAYS receive equal ranks.
 * Null/undefined scores receive rank = null (unranked).
 */
export function assignCompetitionRanks<T>(
  items: T[],
  getScore: (item: T) => number | null | undefined,
  getTieBreakDisplay?: (item: T) => string
): Map<T, number | null> {
  const rankMap = new Map<T, number | null>();
  const scored = items
    .map((item) => ({
      item,
      score: getScore(item),
      tb: getTieBreakDisplay ? getTieBreakDisplay(item) : "",
    }))
    .filter((x): x is { item: T; score: number; tb: string } => typeof x.score === "number" && Number.isFinite(x.score))
    .sort((a, b) => b.score - a.score || a.tb.localeCompare(b.tb));

  let prevScore: number | null = null;
  let currentRank = 0;
  for (let i = 0; i < scored.length; i++) {
    const rounded = Math.round(scored[i].score * 100) / 100;
    if (prevScore === null || rounded < prevScore) {
      currentRank = i + 1;
      prevScore = rounded;
    }
    rankMap.set(scored[i].item, currentRank);
  }
  for (const item of items) {
    if (!rankMap.has(item)) rankMap.set(item, null);
  }
  return rankMap;
}

/**
 * Percentile = ((N - Rank) / (N - 1)) * 100.
 * Requires at least 2 ranked students to avoid misleading 100th percentile when only 1 student is active.
 */
export function computePercentile(rank: number | null | undefined, rankedCohortSize: number): number | null {
  if (rank === null || rank === undefined || rankedCohortSize < 2 || rank <= 0) return null;
  return round2(clamp100(((rankedCohortSize - rank) / (rankedCohortSize - 1)) * 100));
}

/**
 * Individual solving efficiency score: Ti = min(100, (Benchmark / Active) * 100).
 * Rejects invalid, missing, negative, or zero-duration active times.
 */
export function computeSolvingEfficiency(
  benchmarkMinutes: number | null | undefined,
  activeMinutes: number | null | undefined
): number | null {
  if (
    benchmarkMinutes === null ||
    benchmarkMinutes === undefined ||
    activeMinutes === null ||
    activeMinutes === undefined
  ) {
    return null;
  }
  if (!Number.isFinite(benchmarkMinutes) || !Number.isFinite(activeMinutes)) return null;
  if (benchmarkMinutes <= 0 || activeMinutes <= 0) return null;
  return round2(clamp100((benchmarkMinutes / activeMinutes) * 100));
}

export function computeFirstAttemptAccuracy(
  uniqueProblemsSubmitted: number,
  acceptedOnFirstAttempt: number
): number | null {
  if (uniqueProblemsSubmitted <= 0) return null;
  return round2(clamp100((acceptedOnFirstAttempt / uniqueProblemsSubmitted) * 100));
}

export interface WeeklyStatusEntry {
  weekKey: string; // e.g. "2026-W50"
  status: "COMPLETED" | "PARTIAL" | "MISSED" | "HOLIDAY" | "CANCELLED" | "NO_EXPERIMENTS" | "UPCOMING" | "ONGOING";
  completedCount?: number;
  targetCount?: number;
}

/**
 * Calculates weekly streaks cleanly:
 * - HOLIDAY, CANCELLED, NO_EXPERIMENTS, UPCOMING, ONGOING never break streaks and are excluded from eligibleWeeks.
 * - Ongoing week is never counted as MISSED.
 */
export function computeWeeklyStreaks(weeks: WeeklyStatusEntry[]): {
  currentStreak: number;
  longestStreak: number;
  completedWeeks: number;
  partialWeeks: number;
  missedWeeks: number;
  eligibleWeeks: number;
  consistencyScore: number | null;
} {
  let completedWeeks = 0;
  let partialWeeks = 0;
  let missedWeeks = 0;
  let eligibleWeeks = 0;
  let longestStreak = 0;
  let runningStreak = 0;

  for (const w of weeks) {
    if (
      w.status === "HOLIDAY" ||
      w.status === "CANCELLED" ||
      w.status === "NO_EXPERIMENTS" ||
      w.status === "UPCOMING"
    ) {
      continue;
    }
    if (w.status === "ONGOING") {
      // Ongoing week can extend streak if already completed, never breaks streak if not yet complete
      if (w.completedCount !== undefined && w.targetCount !== undefined && w.targetCount > 0 && w.completedCount >= w.targetCount) {
        runningStreak += 1;
        longestStreak = Math.max(longestStreak, runningStreak);
      }
      continue;
    }
    eligibleWeeks += 1;
    if (w.status === "COMPLETED") {
      completedWeeks += 1;
      runningStreak += 1;
      longestStreak = Math.max(longestStreak, runningStreak);
    } else if (w.status === "PARTIAL") {
      partialWeeks += 1;
      runningStreak = 0;
    } else if (w.status === "MISSED") {
      missedWeeks += 1;
      runningStreak = 0;
    }
  }

  const currentStreak = runningStreak;
  const consistencyScore =
    eligibleWeeks > 0 ? round2(clamp100((completedWeeks / eligibleWeeks) * 100)) : null;

  return {
    currentStreak,
    longestStreak,
    completedWeeks,
    partialWeeks,
    missedWeeks,
    eligibleWeeks,
    consistencyScore,
  };
}

export function computeDailyStreaks(activeDatesIso: string[], todayIso: string): {
  currentStreak: number;
  longestStreak: number;
} {
  const unique = Array.from(new Set(activeDatesIso.filter(Boolean))).sort();
  if (unique.length === 0) return { currentStreak: 0, longestStreak: 0 };

  const toDayNum = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
  };

  let longest = 1;
  let run = 1;
  for (let i = 1; i < unique.length; i++) {
    const diff = toDayNum(unique[i]) - toDayNum(unique[i - 1]);
    if (diff === 1) {
      run += 1;
      if (run > longest) longest = run;
    } else if (diff > 1) {
      run = 1;
    }
  }

  const todayNum = toDayNum(todayIso);
  const lastNum = toDayNum(unique[unique.length - 1]);
  let current = 0;
  if (todayNum - lastNum <= 1) {
    current = 1;
    for (let i = unique.length - 2; i >= 0; i--) {
      if (toDayNum(unique[i + 1]) - toDayNum(unique[i]) === 1) current += 1;
      else break;
    }
  }

  return { currentStreak: current, longestStreak: longest };
}

export interface RelativeScoreInputs {
  uniqueAcceptedExperiments: number;
  eligibleAssignedExperiments: number;
  reviewedMarksObtained: number | null;
  maxEvaluatedMarks: number | null;
  evaluatedExperimentsCount: number;
  efficiencyScore: number | null;
  consistencyScore: number | null;
  activeCodingDays: number;
  targetCodingDays: number;
  minEvaluationCoveragePct?: number;
}

export interface RelativeScoreResult {
  score: number | null;
  completionScore: number | null;
  marksScore: number | null;
  efficiencyScore: number | null;
  consistencyScore: number | null;
  frequencyScore: number | null;
  evaluationCoveragePct: number;
  effectiveWeights: Record<string, number>;
  unavailableComponents: string[];
  isProvisional: boolean;
}

export function computeRelativeScore(
  inputs: RelativeScoreInputs,
  weights: RelativeWeights = DEFAULT_PLACEMENT_POLICY.relativeWeights
): RelativeScoreResult {
  const minCov = inputs.minEvaluationCoveragePct ?? DEFAULT_PLACEMENT_POLICY.minEvaluationCoveragePct;

  const hasEligibleSubjectActivity =
    inputs.uniqueAcceptedExperiments > 0 ||
    (inputs.reviewedMarksObtained !== null && inputs.maxEvaluatedMarks !== null && inputs.maxEvaluatedMarks > 0);

  // CRITICAL: A student with NO eligible evaluated submissions in THIS specific laboratory
  // MUST be UNRANKED (score = null). Global coding frequency from another subject must NEVER
  // leak into this subject's relative score!
  if (inputs.eligibleAssignedExperiments === 0 || !hasEligibleSubjectActivity) {
    return {
      score: null,
      completionScore: inputs.eligibleAssignedExperiments > 0 ? 0 : null,
      marksScore: null,
      efficiencyScore: null,
      consistencyScore: null,
      frequencyScore: inputs.targetCodingDays > 0 && inputs.activeCodingDays > 0
        ? round2(clamp100((inputs.activeCodingDays / inputs.targetCodingDays) * 100))
        : null,
      evaluationCoveragePct: 0,
      effectiveWeights: {},
      unavailableComponents: [
        ...(inputs.eligibleAssignedExperiments === 0 ? ["completion"] : []),
        "marks",
        "efficiency",
        "consistency",
      ],
      isProvisional: true,
    };
  }

  const completionScore = round2(
    clamp100(
      (Math.min(inputs.uniqueAcceptedExperiments, inputs.eligibleAssignedExperiments) /
        inputs.eligibleAssignedExperiments) *
        100
    )
  );

  const marksScore =
    inputs.reviewedMarksObtained !== null &&
    inputs.maxEvaluatedMarks !== null &&
    inputs.maxEvaluatedMarks > 0
      ? round2(clamp100((inputs.reviewedMarksObtained / inputs.maxEvaluatedMarks) * 100))
      : null;

  const efficiencyScore =
    inputs.efficiencyScore !== null ? round2(clamp100(inputs.efficiencyScore)) : null;

  const consistencyScore =
    inputs.consistencyScore !== null ? round2(clamp100(inputs.consistencyScore)) : null;

  const frequencyScore =
    inputs.targetCodingDays > 0
      ? round2(clamp100((inputs.activeCodingDays / inputs.targetCodingDays) * 100))
      : null;

  const evaluationCoveragePct = round2(
    clamp100((inputs.evaluatedExperimentsCount / inputs.eligibleAssignedExperiments) * 100)
  ) ?? 0;

  const parts: Array<{ key: keyof RelativeWeights; val: number | null; w: number }> = [
    { key: "completion", val: completionScore, w: weights.completion },
    { key: "marks", val: marksScore, w: weights.marks },
    { key: "efficiency", val: efficiencyScore, w: weights.efficiency },
    { key: "consistency", val: consistencyScore, w: weights.consistency },
    { key: "frequency", val: frequencyScore, w: weights.frequency },
  ];

  const available = parts.filter((p) => p.val !== null && p.w > 0);
  const unavailableComponents = parts.filter((p) => p.val === null && p.w > 0).map((p) => p.key);
  const availableWeightSum = available.reduce((s, p) => s + p.w, 0);

  const effectiveWeights: Record<string, number> = {};
  let score: number | null = null;

  if (availableWeightSum > 0) {
    let weighted = 0;
    for (const p of available) {
      const ew = (p.w / availableWeightSum) * 100;
      effectiveWeights[p.key] = round2(ew) ?? 0;
      weighted += (p.val as number) * (p.w / availableWeightSum);
    }
    score = round2(clamp100(weighted));
  }

  const isProvisional =
    inputs.eligibleAssignedExperiments === 0 ||
    unavailableComponents.length > 0 ||
    evaluationCoveragePct < minCov;

  return {
    score,
    completionScore,
    marksScore,
    efficiencyScore,
    consistencyScore,
    frequencyScore,
    evaluationCoveragePct,
    effectiveWeights,
    unavailableComponents,
    isProvisional,
  };
}

export interface AbsoluteScoreInputs {
  laboratoryScores: Array<number | null>; // e.g. [R_ML, R_CNS]
  practiceScore: number | null; // P
  assessmentScore: number | null; // E
  competitiveScore: number | null; // K
  cohortAvailable?: {
    laboratory?: boolean;
    practice?: boolean;
    assessment?: boolean;
    competitive?: boolean;
  };
}

export interface AbsoluteScoreResult {
  score: number | null;
  labScore: number | null;
  practiceScore: number | null;
  assessmentScore: number | null;
  competitiveScore: number | null;
  effectiveWeights: Record<string, number>;
  unavailableComponents: string[];
  isProvisional: boolean;
}

export function computeAbsoluteScore(
  inputs: AbsoluteScoreInputs,
  weights: AbsoluteWeights = DEFAULT_PLACEMENT_POLICY.absoluteWeights
): AbsoluteScoreResult {
  const validLabs = inputs.laboratoryScores.filter(
    (x): x is number => typeof x === "number" && Number.isFinite(x)
  );
  const labScore =
    validLabs.length > 0
      ? round2(clamp100(validLabs.reduce((a, b) => a + b, 0) / validLabs.length))
      : null;
  const practiceScore = inputs.practiceScore !== null ? round2(clamp100(inputs.practiceScore)) : null;
  const assessmentScore = inputs.assessmentScore !== null ? round2(clamp100(inputs.assessmentScore)) : null;
  const competitiveScore = inputs.competitiveScore !== null ? round2(clamp100(inputs.competitiveScore)) : null;

  const hasAnyEvidence =
    validLabs.length > 0 ||
    (practiceScore !== null && practiceScore > 0) ||
    (assessmentScore !== null && assessmentScore > 0) ||
    (competitiveScore !== null && competitiveScore > 0);

  if (!hasAnyEvidence) {
    return {
      score: null,
      labScore: null,
      practiceScore: null,
      assessmentScore: null,
      competitiveScore: null,
      effectiveWeights: {},
      unavailableComponents: ["laboratory", "practice", "assessment", "competitive"],
      isProvisional: true,
    };
  }

  const avail = inputs.cohortAvailable || {};
  const parts: Array<{ key: keyof AbsoluteWeights; val: number | null; w: number; cohortHas: boolean }> = [
    { key: "laboratory", val: labScore, w: weights.laboratory, cohortHas: avail.laboratory !== false },
    { key: "practice", val: practiceScore, w: weights.practice, cohortHas: avail.practice !== false },
    { key: "assessment", val: assessmentScore, w: weights.assessment, cohortHas: avail.assessment !== false },
    { key: "competitive", val: competitiveScore, w: weights.competitive, cohortHas: avail.competitive !== false },
  ];

  // Redistribute weights ONLY for components available with real evidence (never fabricate 0s)
  const active = parts.filter((p) => p.val !== null && p.cohortHas && p.w > 0);
  const unavailableComponents = parts.filter((p) => p.val === null || !p.cohortHas).map((p) => p.key);
  const wSum = active.reduce((s, p) => s + p.w, 0);

  const effectiveWeights: Record<string, number> = {};
  let score: number | null = null;
  if (wSum > 0) {
    let weighted = 0;
    for (const p of active) {
      effectiveWeights[p.key] = round2((p.w / wSum) * 100) ?? 0;
      weighted += (p.val as number) * (p.w / wSum);
    }
    score = round2(clamp100(weighted));
  }

  const isProvisional = unavailableComponents.length > 0 || validLabs.length === 0;

  return {
    score,
    labScore,
    practiceScore,
    assessmentScore,
    competitiveScore,
    effectiveWeights,
    unavailableComponents,
    isProvisional,
  };
}

export interface ReadinessInputs {
  absoluteScore: number | null; // A
  dsaMasteryScore: number | null; // D
  independentScore: number | null; // I
  versatilityScore: number | null; // V
  growthScore: number | null; // G (normalized 0..100, e.g. 50 = no change)
  uniqueSolvedCount?: number;
  evaluationCoveragePct?: number;
  minSolvedForReadiness?: number;
  minEvaluationCoveragePct?: number;
}

export interface ReadinessResult {
  score: number | null;
  category: ReadinessCategory;
  contributions: Record<string, number | null>;
  effectiveWeights: Record<string, number>;
  isProvisional: boolean;
  insufficientReason: string | null;
}

export function computePlacementReadiness(
  inputs: ReadinessInputs,
  weights: ReadinessWeights = DEFAULT_PLACEMENT_POLICY.readinessWeights,
  thresholds: ReadinessThresholds = DEFAULT_PLACEMENT_POLICY.readinessThresholds
): ReadinessResult {
  const minSolved = inputs.minSolvedForReadiness ?? 3;
  const minCov = inputs.minEvaluationCoveragePct ?? DEFAULT_PLACEMENT_POLICY.minEvaluationCoveragePct;
  const solvedCount = inputs.uniqueSolvedCount ?? 0;
  const covPct = inputs.evaluationCoveragePct ?? 0;

  const parts: Array<{ key: keyof ReadinessWeights; val: number | null; w: number }> = [
    { key: "absolute", val: inputs.absoluteScore !== null ? clamp100(inputs.absoluteScore) : null, w: weights.absolute },
    { key: "dsa", val: inputs.dsaMasteryScore !== null ? clamp100(inputs.dsaMasteryScore) : null, w: weights.dsa },
    { key: "independent", val: inputs.independentScore !== null ? clamp100(inputs.independentScore) : null, w: weights.independent },
    { key: "versatility", val: inputs.versatilityScore !== null ? clamp100(inputs.versatilityScore) : null, w: weights.versatility },
    { key: "growth", val: inputs.growthScore !== null ? clamp100(inputs.growthScore) : null, w: weights.growth },
  ];

  const available = parts.filter((p) => p.val !== null && p.w > 0);
  const wSum = available.reduce((s, p) => s + p.w, 0);
  const contributions: Record<string, number | null> = {};
  const effectiveWeights: Record<string, number> = {};
  for (const p of parts) contributions[p.key] = null;

  // Enforce sufficient evidence before assigning any readiness score or training classification!
  const missingAssessment = inputs.independentScore === null;
  const notEnoughSolved = inputs.uniqueSolvedCount !== undefined && solvedCount < minSolved;
  const notEnoughCoverage = inputs.evaluationCoveragePct !== undefined && covPct < minCov;

  if (wSum <= 0 || available.length < 3 || (notEnoughSolved && missingAssessment) || (notEnoughCoverage && notEnoughSolved)) {
    const reasons: string[] = [];
    if (inputs.uniqueSolvedCount !== undefined && solvedCount < minSolved) {
      reasons.push(`only ${solvedCount}/${minSolved} minimum evaluated problems solved`);
    }
    if (inputs.evaluationCoveragePct !== undefined && covPct < minCov) {
      reasons.push(`evaluation coverage ${covPct}% below ${minCov}% threshold`);
    }
    if (missingAssessment) reasons.push("no published timed/internal assessment score");
    if (available.length < 3) reasons.push("fewer than 3 measurable readiness components");
    return {
      score: null,
      category: "Insufficient Data — Placement Readiness Not Assessed",
      contributions,
      effectiveWeights,
      isProvisional: true,
      insufficientReason: reasons.join("; ") || "Insufficient evaluation evidence",
    };
  }

  let total = 0;
  for (const p of parts) {
    if (p.val !== null && p.w > 0) {
      const ew = p.w / wSum;
      effectiveWeights[p.key] = round2(ew * 100) ?? 0;
      const c = p.val * ew;
      contributions[p.key] = round2(c);
      total += c;
    }
  }

  const score = round2(clamp100(total)) ?? 0;
  let category: ReadinessCategory = "Additional Training Recommended";
  if (score >= thresholds.advancedMin) category = "Advanced Preparation";
  else if (score >= thresholds.placementMin) category = "Placement Preparation";
  else if (score >= thresholds.developingMin) category = "Developing Skills";

  return {
    score,
    category,
    contributions,
    effectiveWeights,
    isProvisional: available.length < parts.filter((p) => p.w > 0).length,
    insufficientReason: null,
  };
}

export interface RecommendationInput {
  languagesUsed: Array<{ language: string; uniqueSolved: number }>;
  firstAttemptAccuracy: number | null;
  efficiencyScore: number | null;
  labCompletionPct: number | null;
  practiceSolved: number;
  mediumHardSolved: number;
  consistencyScore: number | null;
  weakTopics: string[];
  growthDelta: number | null;
}

export function generateTrainingRecommendations(m: RecommendationInput): string[] {
  const recs: string[] = [];
  const pythonSolved = m.languagesUsed
    .filter((l) => l.language === "PYTHON" || l.language === "PYTHON_ML")
    .reduce((a, b) => a + b.uniqueSolved, 0);
  const javaSolved = m.languagesUsed
    .filter((l) => l.language === "JAVA")
    .reduce((a, b) => a + b.uniqueSolved, 0);
  const cppSolved = m.languagesUsed
    .filter((l) => l.language === "CPP")
    .reduce((a, b) => a + b.uniqueSolved, 0);

  if (pythonSolved >= 2 && javaSolved === 0 && cppSolved === 0) {
    recs.push("Strong Python activity with limited Java/C++ practice — assign cross-language placement sets.");
  }
  if ((m.firstAttemptAccuracy ?? 0) >= 75 && m.efficiencyScore !== null && m.efficiencyScore < 60) {
    recs.push("Good accuracy but slow solving efficiency — practice timed medium problems to build speed.");
  }
  if ((m.labCompletionPct ?? 0) >= 60 && m.practiceSolved === 0) {
    recs.push("Good laboratory progress but limited independent practice — assign weekly DSA practice targets.");
  }
  if ((m.consistencyScore ?? 0) >= 60 && m.mediumHardSolved === 0 && (m.practiceSolved + (m.labCompletionPct ? 1 : 0)) > 0) {
    recs.push("Consistent coding habit but insufficient medium/hard problem coverage — escalate difficulty gradually.");
  }
  if (m.weakTopics.length > 0) {
    recs.push(`Strengthen evaluated weak topics: ${m.weakTopics.slice(0, 3).join(", ")}.`);
  }
  if (m.growthDelta !== null && m.growthDelta > 5 && m.weakTopics.length > 0) {
    recs.push(`Positive performance growth (+${round2(m.growthDelta)}) — sustain momentum with targeted problem sets.`);
  }
  if (m.practiceSolved === 0 && (m.labCompletionPct ?? 0) === 0) {
    recs.push("No accepted submissions recorded yet — schedule onboarding practice and faculty check-in.");
  }
  return recs;
}
