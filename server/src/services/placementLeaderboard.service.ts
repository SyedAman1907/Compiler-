import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { cacheAside, invalidateCachePrefix } from "../lib/cache";
import { formatFacultyName } from "../utils/formatters";
import { isLegitimateLabExperiment } from "./labProgramLibrary.service";
import { triggerPlacementRecalc } from "./placementSync.service";
import {
  DEFAULT_PLACEMENT_POLICY,
  type PlacementPolicyConfig,
  assignCompetitionRanks,
  clamp100,
  computeAbsoluteScore,
  computeDailyStreaks,
  computeFirstAttemptAccuracy,
  computePercentile,
  computePlacementReadiness,
  computeRelativeScore,
  computeSolvingEfficiency,
  computeWeeklyStreaks,
  generateTrainingRecommendations,
  round2,
  validatePolicyWeights,
  type WeeklyStatusEntry,
} from "./placementScoring.engine";

export interface PlacementViewer {
  userId: string;
  role: string;
  registrationNumber?: string | null;
}

export interface PlacementFilters {
  academicYear?: string;
  department?: string;
  year?: number;
  semester?: number;
  subjectCode?: string;
  facultyId?: string;
  section?: string;
  group?: string;
  range?: "today" | "week" | "month" | "semester" | "custom";
  startDate?: string;
  endDate?: string;
  search?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  page?: number;
  limit?: number;
}

const INSTITUTION_HEADER = {
  college: "RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING & TECHNOLOGY",
  subtitle: "(AUTONOMOUS) · NANDYAL – 518501",
  department: "Department of Computer Science & Engineering",
  platform: "RGMCSE Compiler — Academic Coding Platform",
};

const IST_TZ = "Asia/Kolkata";

function toIstDateStr(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: IST_TZ });
}

function getIsoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((dt.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function shiftIstDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function resolveDateRange(filters: PlacementFilters): { fromStr: string | null; toStr: string | null } {
  const todayStr = toIstDateStr(new Date());
  const range = filters.range || "semester";
  if (range === "today") return { fromStr: todayStr, toStr: todayStr };
  if (range === "week") return { fromStr: shiftIstDate(todayStr, -6), toStr: todayStr };
  if (range === "month") return { fromStr: shiftIstDate(todayStr, -29), toStr: todayStr };
  if (range === "custom") {
    return {
      fromStr: filters.startDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.startDate) ? filters.startDate : null,
      toStr: filters.endDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.endDate) ? filters.endDate : null,
    };
  }
  return { fromStr: null, toStr: null };
}

function inDateRange(dateStr: string, fromStr: string | null, toStr: string | null): boolean {
  if (fromStr && dateStr < fromStr) return false;
  if (toStr && dateStr > toStr) return false;
  return true;
}

function isPlaceholderEmail(email: string | null | undefined, regNo: string): boolean {
  if (!email) return true;
  const lower = email.trim().toLowerCase();
  return (
    !lower ||
    lower.endsWith("@college.edu") ||
    lower.endsWith("@example.com") ||
    lower === `${regNo.toLowerCase()}@rgmcet.edu.in`
  );
}

function isStaffRole(role: string): boolean {
  const u = role.toUpperCase();
  return u === "ADMIN" || u === "SUPER_ADMIN" || u === "FACULTY";
}

function isHodRole(role: string): boolean {
  const u = role.toUpperCase();
  return u === "ADMIN" || u === "SUPER_ADMIN";
}

async function resolveFacultyMasterIds(userId: string): Promise<string[]> {
  const actor = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      registrationNumber: true,
      facultyProfile: { select: { employeeId: true } },
    },
  });
  if (!actor) return [];
  const or: any[] = [];
  if (actor.email) {
    or.push({ email: { equals: actor.email, mode: "insensitive" } });
    const prefix = actor.email.split("@")[0];
    if (prefix) or.push({ email: { startsWith: `${prefix}@`, mode: "insensitive" } });
  }
  if (actor.facultyProfile?.employeeId) {
    or.push({ employeeId: { equals: actor.facultyProfile.employeeId, mode: "insensitive" } });
  }
  if (actor.registrationNumber) {
    or.push({ employeeId: { equals: actor.registrationNumber, mode: "insensitive" } });
  }
  if (or.length === 0) return [];
  const fms = await prisma.facultyMaster.findMany({ where: { OR: or }, select: { id: true } });
  return fms.map((f) => f.id);
}

// ---------------------------------------------------------------------------
// Policy Management (versioned, audited, never rewrites historical snapshots)
// ---------------------------------------------------------------------------

function mapPolicyRow(row: any): PlacementPolicyConfig & { id: string; createdAt: string; reason: string | null } {
  return {
    id: row.id,
    version: row.version,
    label: row.label || `Policy v${row.version}`,
    relativeWeights: { ...DEFAULT_PLACEMENT_POLICY.relativeWeights, ...(row.relativeWeights || {}) },
    absoluteWeights: { ...DEFAULT_PLACEMENT_POLICY.absoluteWeights, ...(row.absoluteWeights || {}) },
    readinessWeights: { ...DEFAULT_PLACEMENT_POLICY.readinessWeights, ...(row.readinessWeights || {}) },
    difficultyWeights: { ...DEFAULT_PLACEMENT_POLICY.difficultyWeights, ...(row.difficultyWeights || {}) },
    defaultBenchmarksMin: { ...DEFAULT_PLACEMENT_POLICY.defaultBenchmarksMin, ...(row.defaultBenchmarksMin || {}) },
    readinessThresholds: { ...DEFAULT_PLACEMENT_POLICY.readinessThresholds, ...(row.readinessThresholds || {}) },
    weeklyTarget: Number(row.weeklyTarget) > 0 ? Number(row.weeklyTarget) : DEFAULT_PLACEMENT_POLICY.weeklyTarget,
    monthlyActiveDayTarget:
      Number(row.monthlyActiveDayTarget) > 0
        ? Number(row.monthlyActiveDayTarget)
        : DEFAULT_PLACEMENT_POLICY.monthlyActiveDayTarget,
    practiceWeightedTarget:
      Number(row.practiceWeightedTarget) > 0
        ? Number(row.practiceWeightedTarget)
        : DEFAULT_PLACEMENT_POLICY.practiceWeightedTarget,
    minEvaluationCoveragePct:
      Number.isFinite(Number(row.minEvaluationCoveragePct))
        ? Number(row.minEvaluationCoveragePct)
        : DEFAULT_PLACEMENT_POLICY.minEvaluationCoveragePct,
    minSolvedForSpeedRank:
      Number(row.minSolvedForSpeedRank) > 0
        ? Number(row.minSolvedForSpeedRank)
        : DEFAULT_PLACEMENT_POLICY.minSolvedForSpeedRank,
    holidayDates: Array.isArray(row.holidayDates) ? row.holidayDates : [],
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString(),
    reason: row.reason || null,
  };
}

export async function getActivePlacementPolicy(): Promise<PlacementPolicyConfig & { id: string; createdAt: string; reason: string | null }> {
  const active = await prisma.placementRankingPolicy
    .findFirst({
      where: { isActive: true },
      orderBy: { version: "desc" },
    })
    .catch(() => null);
  if (active) return mapPolicyRow(active);

  const created = await prisma.placementRankingPolicy
    .create({
      data: {
        version: 1,
        isActive: true,
        label: DEFAULT_PLACEMENT_POLICY.label,
        relativeWeights: DEFAULT_PLACEMENT_POLICY.relativeWeights as any,
        absoluteWeights: DEFAULT_PLACEMENT_POLICY.absoluteWeights as any,
        readinessWeights: DEFAULT_PLACEMENT_POLICY.readinessWeights as any,
        difficultyWeights: DEFAULT_PLACEMENT_POLICY.difficultyWeights as any,
        defaultBenchmarksMin: DEFAULT_PLACEMENT_POLICY.defaultBenchmarksMin as any,
        readinessThresholds: DEFAULT_PLACEMENT_POLICY.readinessThresholds as any,
        weeklyTarget: DEFAULT_PLACEMENT_POLICY.weeklyTarget,
        monthlyActiveDayTarget: DEFAULT_PLACEMENT_POLICY.monthlyActiveDayTarget,
        practiceWeightedTarget: DEFAULT_PLACEMENT_POLICY.practiceWeightedTarget,
        minEvaluationCoveragePct: DEFAULT_PLACEMENT_POLICY.minEvaluationCoveragePct,
        minSolvedForSpeedRank: DEFAULT_PLACEMENT_POLICY.minSolvedForSpeedRank,
        holidayDates: DEFAULT_PLACEMENT_POLICY.holidayDates as any,
        reason: "Initial default university policy",
      },
    })
    .catch(async () => {
      const retry = await prisma.placementRankingPolicy.findFirst({ orderBy: { version: "desc" } });
      if (retry) return retry;
      return null;
    });

  if (created) return mapPolicyRow(created);
  return {
    id: "default-in-memory",
    ...DEFAULT_PLACEMENT_POLICY,
    createdAt: new Date().toISOString(),
    reason: "Default fallback",
  };
}

export async function listPlacementPolicyHistory() {
  const [policies, audits, benchmarks] = await Promise.all([
    prisma.placementRankingPolicy.findMany({ orderBy: { version: "desc" }, take: 30 }).catch(() => []),
    prisma.placementRankingAudit.findMany({ orderBy: { createdAt: "desc" }, take: 50 }).catch(() => []),
    prisma.placementBenchmark.findMany({ orderBy: { updatedAt: "desc" }, take: 200 }).catch(() => []),
  ]);
  return {
    policies: policies.map(mapPolicyRow),
    audits,
    benchmarks,
  };
}

export async function savePlacementPolicy(
  draft: Partial<PlacementPolicyConfig> & { reason?: string },
  actor: { userId: string; role: string }
) {
  const current = await getActivePlacementPolicy();
  const next: PlacementPolicyConfig = {
    version: current.version + 1,
    label: draft.label?.trim() || `Policy v${current.version + 1}`,
    relativeWeights: draft.relativeWeights || current.relativeWeights,
    absoluteWeights: draft.absoluteWeights || current.absoluteWeights,
    readinessWeights: draft.readinessWeights || current.readinessWeights,
    difficultyWeights: draft.difficultyWeights || current.difficultyWeights,
    defaultBenchmarksMin: draft.defaultBenchmarksMin || current.defaultBenchmarksMin,
    readinessThresholds: draft.readinessThresholds || current.readinessThresholds,
    weeklyTarget: Math.max(1, Number(draft.weeklyTarget ?? current.weeklyTarget)),
    monthlyActiveDayTarget: Math.max(1, Math.min(31, Number(draft.monthlyActiveDayTarget ?? current.monthlyActiveDayTarget))),
    practiceWeightedTarget: Math.max(1, Number(draft.practiceWeightedTarget ?? current.practiceWeightedTarget)),
    minEvaluationCoveragePct: Math.max(0, Math.min(100, Number(draft.minEvaluationCoveragePct ?? current.minEvaluationCoveragePct))),
    minSolvedForSpeedRank: Math.max(1, Number(draft.minSolvedForSpeedRank ?? current.minSolvedForSpeedRank)),
    holidayDates: Array.isArray(draft.holidayDates)
      ? draft.holidayDates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)))
      : current.holidayDates,
  };

  const validation = validatePolicyWeights(next);
  if (!validation.valid) {
    throw new ApiError(validation.errors.join("; "), 400);
  }

  const maxRow = await prisma.placementRankingPolicy.findFirst({ orderBy: { version: "desc" }, select: { version: true } });
  const nextVersion = (maxRow?.version || 0) + 1;

  const created = await prisma.$transaction(async (tx) => {
    await tx.placementRankingPolicy.updateMany({
      where: { isActive: true },
      data: { isActive: false },
    });
    const p = await tx.placementRankingPolicy.create({
      data: {
        version: nextVersion,
        isActive: true,
        label: next.label,
        relativeWeights: next.relativeWeights as any,
        absoluteWeights: next.absoluteWeights as any,
        readinessWeights: next.readinessWeights as any,
        difficultyWeights: next.difficultyWeights as any,
        defaultBenchmarksMin: next.defaultBenchmarksMin as any,
        readinessThresholds: next.readinessThresholds as any,
        weeklyTarget: next.weeklyTarget,
        monthlyActiveDayTarget: next.monthlyActiveDayTarget,
        practiceWeightedTarget: next.practiceWeightedTarget,
        minEvaluationCoveragePct: next.minEvaluationCoveragePct,
        minSolvedForSpeedRank: next.minSolvedForSpeedRank,
        holidayDates: next.holidayDates as any,
        reason: draft.reason || "HOD updated placement ranking policy",
        createdBy: actor.userId,
      },
    });
    await tx.placementRankingAudit.create({
      data: {
        policyId: p.id,
        action: "POLICY_UPDATED",
        actorId: actor.userId,
        actorRole: actor.role,
        reason: draft.reason || "HOD updated placement ranking policy",
        previousConfig: current as any,
        newConfig: mapPolicyRow(p) as any,
      },
    });
    return p;
  });

  await invalidateCachePrefix("placement:");
  triggerPlacementRecalc("policy_updated", { version: nextVersion });
  return mapPolicyRow(created);
}

export async function restoreDefaultPlacementPolicy(actor: { userId: string; role: string }) {
  return savePlacementPolicy(
    {
      ...DEFAULT_PLACEMENT_POLICY,
      label: "Restored Default University Policy",
      reason: "HOD restored default ranking policy",
    },
    actor
  );
}

export async function upsertProblemBenchmark(
  payload: { entityType: "QUESTION" | "PROBLEM"; entityId: string; difficulty?: string; benchmarkMinutes: number },
  actor: { userId: string; role: string }
) {
  const mins = Number(payload.benchmarkMinutes);
  if (!Number.isFinite(mins) || mins <= 0 || mins > 600) {
    throw new ApiError("Benchmark time must be between 1 and 600 minutes", 400);
  }
  const saved = await prisma.placementBenchmark.upsert({
    where: { entityType_entityId: { entityType: payload.entityType, entityId: payload.entityId } },
    create: {
      entityType: payload.entityType,
      entityId: payload.entityId,
      difficulty: String(payload.difficulty || "MEDIUM").toUpperCase(),
      benchmarkMinutes: mins,
      updatedBy: actor.userId,
    },
    update: {
      difficulty: String(payload.difficulty || "MEDIUM").toUpperCase(),
      benchmarkMinutes: mins,
      updatedBy: actor.userId,
    },
  });
  await prisma.placementRankingAudit.create({
    data: {
      action: "BENCHMARK_UPDATED",
      actorId: actor.userId,
      actorRole: actor.role,
      reason: `Updated benchmark for ${payload.entityType}:${payload.entityId} to ${mins}m`,
      newConfig: saved as any,
    },
  });
  await invalidateCachePrefix("placement:");
  return saved;
}

// ---------------------------------------------------------------------------
// Validated Activity & Active Solving Time Tracking (Anti-Manipulation)
// ---------------------------------------------------------------------------

export async function recordCodingActivityEvent(
  userId: string,
  payload: {
    eventType: "EDITOR_ACTIVE" | "VALID_SUBMISSION" | "ACCEPTED_SUBMISSION" | "LAB_COMPLETED";
    entityType?: "QUESTION" | "PROBLEM" | "COMPILER";
    entityId?: string;
    sessionId?: string;
    tabId?: string;
    codeLength?: number;
    activeSeconds?: number;
    idleSeconds?: number;
    infraDelaySeconds?: number;
  }
) {
  // Reject empty editor opens / trivial activity
  if (payload.eventType === "EDITOR_ACTIVE" && (payload.codeLength ?? 0) < 10) {
    return { recorded: false, reason: "Insufficient meaningful code activity" };
  }
  const activeSeconds = Math.max(0, Math.min(600, Math.round(Number(payload.activeSeconds) || 0)));
  const idleSeconds = Math.max(0, Math.min(3600, Math.round(Number(payload.idleSeconds) || 0)));
  const infraDelaySeconds = Math.max(0, Math.min(600, Math.round(Number(payload.infraDelaySeconds) || 0)));

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, registrationNumber: true },
  });
  if (!user) throw new ApiError("User not found", 404);

  const todayIst = toIstDateStr(new Date());
  // Deduplicate heartbeats per 60s bucket so multi-tab / repeated clicks cannot inflate frequency or active time
  const minuteBucket = Math.floor(Date.now() / 60000);
  const dedupeKey = `${user.id}:${payload.eventType}:${payload.entityType || "COMPILER"}:${payload.entityId || "GEN"}:${todayIst}:${payload.eventType === "EDITOR_ACTIVE" ? minuteBucket : payload.sessionId || minuteBucket}`;

  await prisma.codingActivityEvent
    .upsert({
      where: { dedupeKey },
      create: {
        userId: user.id,
        registrationNumber: user.registrationNumber?.toUpperCase() || null,
        eventType: payload.eventType,
        entityType: payload.entityType || "COMPILER",
        entityId: payload.entityId || null,
        sessionId: payload.sessionId || null,
        activeSeconds,
        idleSeconds,
        infraDelaySeconds,
        activityDateIst: todayIst,
        dedupeKey,
      },
      update: {},
    })
    .catch(() => null);

  if (
    payload.entityType &&
    (payload.entityType === "QUESTION" || payload.entityType === "PROBLEM") &&
    payload.entityId &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.entityId)
  ) {
    const existing = await prisma.problemSolvingSession.findUnique({
      where: {
        userId_entityType_entityId: {
          userId: user.id,
          entityType: payload.entityType,
          entityId: payload.entityId,
        },
      },
    });
    const now = new Date();
    if (!existing) {
      await prisma.problemSolvingSession.create({
        data: {
          userId: user.id,
          registrationNumber: user.registrationNumber?.toUpperCase() || null,
          entityType: payload.entityType,
          entityId: payload.entityId,
          firstActivityAt: now,
          activeSeconds,
          idleSeconds,
          infraWaitSeconds: infraDelaySeconds,
          lastHeartbeatAt: now,
          lastTabId: payload.tabId || null,
        },
      });
    } else if (!existing.firstAcceptedAt) {
      // Prevent multi-tab inflation: credit at most elapsed wall-clock since last heartbeat (capped to 120s)
      const elapsedSec = existing.lastHeartbeatAt
        ? Math.max(0, Math.min(120, Math.round((now.getTime() - existing.lastHeartbeatAt.getTime()) / 1000)))
        : 0;
      const creditedActive = Math.min(activeSeconds, Math.max(elapsedSec, 0));
      await prisma.problemSolvingSession.update({
        where: { id: existing.id },
        data: {
          activeSeconds: existing.activeSeconds + creditedActive,
          idleSeconds: existing.idleSeconds + idleSeconds,
          infraWaitSeconds: existing.infraWaitSeconds + infraDelaySeconds,
          lastHeartbeatAt: now,
          lastTabId: payload.tabId || existing.lastTabId,
        },
      });
    }
  }

  return { recorded: true, activityDateIst: todayIst };
}

// ---------------------------------------------------------------------------
// Cohort Computation Core (Single Source of Truth — Zero N+1!)
// ---------------------------------------------------------------------------

export interface SubjectMetricRow {
  subjectCode: string;
  subjectName: string;
  section: string;
  group: string;
  facultyId: string;
  facultyName: string;
  relativeRank: number | null;
  cohortSize: number;
  rankedCohortSize: number;
  relativeScore: number | null;
  relativePercentile: number | null;
  completionScore: number | null;
  marksScore: number | null;
  efficiencyScore: number | null;
  consistencyScore: number | null;
  frequencyScore: number | null;
  evaluationCoveragePct: number;
  isProvisional: boolean;
  assignedExperiments: number;
  acceptedExperiments: number;
  approvedExperiments: number;
  pendingReviews: number;
  rejectedExperiments: number;
  reviewedMarksObtained: number | null;
  maxEvaluatedMarks: number | null;
  weeklyStreaks: {
    currentStreak: number;
    longestStreak: number;
    completedWeeks: number;
    partialWeeks: number;
    missedWeeks: number;
    eligibleWeeks: number;
    consistencyScore: number | null;
    heatmap: WeeklyStatusEntry[];
  };
}

export interface ComputedStudentRow {
  studentMasterId: string;
  userId: string | null;
  registrationNumber: string;
  fullName: string;
  department: string;
  academicYear: string;
  year: number;
  semester: number;
  globalSection: string;
  group: string;
  email: string | null;
  mobileNumber: string | null;
  // Subject-specific allocations (independent ML / CNS!)
  ml: SubjectMetricRow | null;
  cns: SubjectMetricRow | null;
  subjects: Record<string, SubjectMetricRow>;
  // Overall unique coding metrics
  uniqueProblemsSolved: number;
  labExperimentsSolved: number;
  practiceProblemsSolved: number;
  totalSubmissions: number;
  acceptedSubmissions: number;
  failedSubmissions: number;
  acceptanceRate: number | null;
  firstAttemptAccuracy: number | null;
  errorRecoveryCount: number;
  difficultyCounts: { easy: number; medium: number; hard: number };
  // Time & Frequency
  avgActiveSolvingMinutes: number | null;
  efficiencyScore: number | null;
  efficiencyRank: number | null;
  activeCodingDays: number;
  weeklyActiveDays: number;
  monthlyActiveDays: number;
  meaningfulSessions: number;
  dailyStreakCurrent: number;
  dailyStreakLongest: number;
  frequencyScore: number | null;
  frequencyRank: number | null;
  consistencyScore: number | null;
  consistencyRank: number | null;
  consistencyCurrentStreak: number;
  consistencyLongestStreak: number;
  // Absolute & Readiness
  absoluteScore: number | null;
  absoluteRank: number | null;
  absolutePercentile: number | null;
  relativeScoreAvg: number | null;
  relativeRankOverall: number | null;
  labScore: number | null;
  practiceScore: number | null;
  assessmentScore: number | null;
  competitiveScore: number | null;
  effectiveWeights: Record<string, number>;
  unavailableComponents: string[];
  evaluationCoveragePct: number;
  isProvisional: boolean;
  readinessScore: number | null;
  readinessCategory: string;
  readinessInsufficientReason: string | null;
  readinessContributions: Record<string, number | null>;
  absoluteRankedPopulation: number;
  scoreCalculation: {
    formula: string;
    absoluteComponents: Array<{
      key: string;
      label: string;
      value: number | null;
      configuredWeight: number;
      effectiveWeight: number | null;
      contribution: number | null;
    }>;
    missingMetrics: string[];
    policyVersion: number;
    dataSource: string;
    lastCalculatedAt: string;
  };
  // Growth vs previous snapshot
  previousAbsoluteScore: number | null;
  previousAbsoluteRank: number | null;
  growthDelta: number | null;
  rankMovement: number | null; // positive = moved UP
  // Languages & Topics
  languages: Array<{
    language: string;
    uniqueSolved: number;
    submissions: number;
    acceptedSubmissions: number;
    acceptanceRate: number | null;
    firstAttemptAccuracy: number | null;
    difficulty: { easy: number; medium: number; hard: number };
    efficiencyScore: number | null;
    recentActiveAt: string | null;
    skillScore: number | null;
  }>;
  topics: Array<{ topic: string; uniqueSolved: number; attempted: number; accuracy: number | null }>;
  // External profile (display only — NEVER affects official score by default)
  leetcode: {
    linked: boolean;
    username: string | null;
    totalSolved: number;
    easySolved: number;
    mediumSolved: number;
    hardSolved: number;
    verified: boolean;
    lastSyncStatus: string;
    lastSyncedAt: string | null;
  };
  recommendations: string[];
  activityHeatmap: Array<{ date: string; count: number; level: number }>;
  problemSpeedEntries: Array<{
    entityType: string;
    entityId: string;
    title: string;
    difficulty: string;
    benchmarkMinutes: number;
    activeMinutes: number;
    attempts: number;
    efficiency: number;
    acceptedAt: string;
  }>;
}

interface CohortBundle {
  policy: PlacementPolicyConfig & { id: string; createdAt: string; reason: string | null };
  rows: ComputedStudentRow[];
  subjectsCatalog: Array<{ code: string; name: string }>;
  filterOptions: {
    academicYears: string[];
    departments: string[];
    yearSemesters: string[];
    subjects: Array<{ code: string; name: string }>;
    faculties: Array<{ id: string; name: string }>;
    sections: string[];
    groups: string[];
  };
  cohortHas: {
    laboratory: boolean;
    practice: boolean;
    assessment: boolean;
    competitive: boolean;
  };
  summary: {
    totalEligibleStudents: number;
    activeCodingStudents: number;
    totalUniqueProblemsSolved: number;
    avgLabCompletion: number | null;
    avgSolvingEfficiency: number | null;
    avgConsistency: number | null;
    studentsRequiringTraining: number;
    insufficientDataStudents: number;
    rankedAbsoluteStudents: number;
  };
  fastestSolutions: Array<{
    rank: number;
    registrationNumber: string;
    studentName: string;
    section: string;
    problemId: string;
    problemTitle: string;
    difficulty: string;
    benchmarkMinutes: number;
    activeMinutes: number;
    attempts: number;
    efficiency: number;
    acceptedAt: string;
  }>;
  languageAggregate: Array<{
    language: string;
    activeStudents: number;
    uniqueSolved: number;
    submissions: number;
    acceptanceRate: number | null;
    avgEfficiency: number | null;
  }>;
  topicAggregate: Array<{
    topic: string;
    activeStudents: number;
    uniqueSolved: number;
    attempted: number;
    accuracy: number | null;
  }>;
}

function normalizeDifficulty(d?: string | null): "EASY" | "MEDIUM" | "HARD" {
  const u = String(d || "MEDIUM").toUpperCase();
  if (u === "EASY") return "EASY";
  if (u === "HARD") return "HARD";
  return "MEDIUM";
}

function inferTopicsFromQuestion(q: { topic?: string | null; category?: string | null; title?: string | null; subjectCode?: string | null }): string[] {
  const out = new Set<string>();
  const raw = [q.topic, q.category].filter(Boolean).join(",");
  for (const part of raw.split(/[,;/|]+/)) {
    const t = part.trim();
    if (t.length >= 2 && t.length <= 40) out.add(t);
  }
  if (q.subjectCode === "ML") out.add("Machine Learning");
  if (q.subjectCode === "CNS") {
    out.add("Cryptography");
    out.add("Network Security");
  }
  return Array.from(out);
}

export async function computeCohortBundle(
  filters: PlacementFilters,
  policyOverride?: PlacementPolicyConfig & { id: string; createdAt: string; reason: string | null }
): Promise<CohortBundle> {
  const policy = policyOverride || (await getActivePlacementPolicy());
  const { fromStr, toStr } = resolveDateRange(filters);
  const cacheKey = `placement:cohort:v${policy.version}:${filters.academicYear || "ALL"}:${filters.department || "ALL"}:${filters.year || "ALL"}:${filters.semester || "ALL"}:${fromStr || "ALL"}:${toStr || "ALL"}`;

  return cacheAside(cacheKey, 45, async () => {
    const studentWhere: any = { isActive: true };
    if (filters.academicYear && filters.academicYear !== "ALL") studentWhere.academicYear = filters.academicYear;
    if (filters.department && filters.department !== "ALL") studentWhere.department = filters.department;
    if (filters.year) studentWhere.year = Number(filters.year);
    if (filters.semester) studentWhere.semester = Number(filters.semester);

    // Parallel batch queries — ZERO N+1!
    const [
      students,
      allocations,
      users,
      subjects,
      questions,
      problems,
      problemTagRels,
      submissions,
      internalEntries,
      contestParts,
      battleParts,
      labSchedules,
      solvingSessions,
      activityEvents,
      benchmarks,
      latestSnapshots,
    ] = await Promise.all([
      prisma.studentMaster.findMany({
        where: studentWhere,
        select: {
          id: true,
          registrationNumber: true,
          fullName: true,
          email: true,
          mobileNumber: true,
          department: true,
          academicYear: true,
          year: true,
          semester: true,
          section: true,
          group: true,
        },
        orderBy: { registrationNumber: "asc" },
      }),
      prisma.labAllocation.findMany({
        where: { isActive: true },
        include: {
          faculty: { select: { id: true, title: true, fullName: true } },
        },
      }),
      prisma.user.findMany({
        where: { deletedAt: null, role: "STUDENT" },
        select: {
          id: true,
          registrationNumber: true,
          email: true,
          studentProfile: {
            select: {
              id: true,
              codingProfile: {
                select: {
                  leetcodeUsername: true,
                  totalSolved: true,
                  easySolved: true,
                  mediumSolved: true,
                  hardSolved: true,
                  verified: true,
                  lastSyncStatus: true,
                  lastSyncedAt: true,
                },
              },
            },
          },
        },
      }),
      prisma.subject.findMany({ select: { id: true, code: true, name: true } }),
      prisma.question
        .findMany({
          where: { isPublished: true },
          select: {
            id: true,
            title: true,
            slug: true,
            source: true,
            subjectId: true,
            difficulty: true,
            topic: true,
            category: true,
            marks: true,
            maxMarks: true,
            usageEligibility: true,
            workflowStatus: true,
            createdAt: true,
          },
        })
        .catch(() => []),
      prisma.problem
        .findMany({
          where: { isPublished: true, deletedAt: null },
          select: { id: true, title: true, difficulty: true, marks: true },
        })
        .catch(() => []),
      prisma.problemTagRelation
        .findMany({ include: { tag: { select: { name: true } } } })
        .catch(() => []),
      prisma.submission.findMany({
        select: {
          id: true,
          userId: true,
          questionId: true,
          problemId: true,
          contestId: true,
          language: true,
          status: true,
          score: true,
          obtainedMarks: true,
          facultyReviewStatus: true,
          facultyAwardedMarks: true,
          executionTime: true,
          submittedAt: true,
        },
        orderBy: { submittedAt: "asc" },
      }),
      prisma.internalMarkEntry
        .findMany({
          where: { status: "PUBLISHED" },
          select: {
            registrationNumber: true,
            subjectCode: true,
            totalMarks: true,
            maxTotal: true,
          },
        })
        .catch(() => []),
      prisma.contestParticipant
        .findMany({ select: { studentId: true, score: true, rank: true } })
        .catch(() => []),
      prisma.battleParticipant
        .findMany({
          select: {
            userId: true,
            score: true,
            battle: { select: { status: true, winnerId: true } },
          },
        })
        .catch(() => []),
      prisma.labSchedule
        .findMany({
          select: {
            id: true,
            scheduledStartAt: true,
            status: true,
            subject: { select: { code: true } },
            section: { select: { name: true } },
          },
        })
        .catch(() => []),
      prisma.problemSolvingSession.findMany({ where: { isValid: true } }).catch(() => []),
      prisma.codingActivityEvent.findMany({
        select: { userId: true, activityDateIst: true, eventType: true, activeSeconds: true },
      }).catch(() => []),
      prisma.placementBenchmark.findMany().catch(() => []),
      prisma.placementRankingSnapshot
        .findMany({
          orderBy: { createdAt: "desc" },
          take: 2000,
        })
        .catch(() => []),
    ]);

    const subjectCodeById = new Map(subjects.map((s) => [s.id, s.code.toUpperCase()]));
    const subjectNameByCode = new Map(subjects.map((s) => [s.code.toUpperCase(), s.name]));
    const questionById = new Map(questions.map((q) => [q.id, q]));
    const problemById = new Map(problems.map((p) => [p.id, p]));

    const benchmarkByEntity = new Map<string, number>();
    for (const b of benchmarks) {
      benchmarkByEntity.set(`${b.entityType}:${b.entityId}`, b.benchmarkMinutes);
    }
    const getBenchmarkMin = (entityType: "QUESTION" | "PROBLEM", entityId: string, diff: string) => {
      const custom = benchmarkByEntity.get(`${entityType}:${entityId}`);
      if (custom && custom > 0) return custom;
      const d = normalizeDifficulty(diff);
      return d === "EASY"
        ? policy.defaultBenchmarksMin.easy
        : d === "HARD"
        ? policy.defaultBenchmarksMin.hard
        : policy.defaultBenchmarksMin.medium;
    };

    // Problem tags lookup
    const tagsByProblemId = new Map<string, string[]>();
    for (const rel of problemTagRels) {
      const arr = tagsByProblemId.get(rel.problemId) || [];
      if (rel.tag?.name) arr.push(rel.tag.name);
      tagsByProblemId.set(rel.problemId, arr);
    }

    // Legitimate published lab experiments grouped by subjectCode
    const labExperimentsBySubj = new Map<string, typeof questions>();
    const labExperimentIdSet = new Set<string>();
    for (const q of questions) {
      if (!isLegitimateLabExperiment(q as any)) continue;
      const code = q.subjectId ? subjectCodeById.get(q.subjectId) : undefined;
      if (!code) continue;
      labExperimentIdSet.add(q.id);
      const list = labExperimentsBySubj.get(code) || [];
      list.push(q);
      labExperimentsBySubj.set(code, list);
    }

    // User lookup by regNo
    const userByReg = new Map<string, (typeof users)[number]>();
    const regByUserId = new Map<string, string>();
    const profileIdToReg = new Map<string, string>();
    for (const u of users) {
      if (!u.registrationNumber) continue;
      const reg = u.registrationNumber.toUpperCase();
      userByReg.set(reg, u);
      regByUserId.set(u.id, reg);
      if (u.studentProfile?.id) profileIdToReg.set(u.studentProfile.id, reg);
    }

    // Allocations grouped by studentMasterId
    const allocsByStudentId = new Map<string, typeof allocations>();
    const facultyMap = new Map<string, string>();
    const sectionSet = new Set<string>();
    const subjectSet = new Map<string, string>();
    for (const a of allocations) {
      const code = a.subjectCode.toUpperCase();
      subjectSet.set(code, a.subjectName || subjectNameByCode.get(code) || code);
      if (a.section) sectionSet.add(a.section.toUpperCase());
      if (a.faculty) {
        facultyMap.set(a.facultyId, formatFacultyName(a.faculty.title, a.faculty.fullName));
      }
      const list = allocsByStudentId.get(a.studentId) || [];
      list.push(a);
      allocsByStudentId.set(a.studentId, list);
    }

    // Filter submissions by date range (when specified)
    const filteredSubs = submissions.filter((s) => {
      if (!fromStr && !toStr) return true;
      return inDateRange(toIstDateStr(new Date(s.submittedAt)), fromStr, toStr);
    });

    // Group submissions by userId
    const subsByUser = new Map<string, typeof submissions>();
    for (const s of filteredSubs) {
      const arr = subsByUser.get(s.userId) || [];
      arr.push(s);
      subsByUser.set(s.userId, arr);
    }

    // Solving sessions grouped by userId
    const sessionsByUser = new Map<string, typeof solvingSessions>();
    for (const ss of solvingSessions) {
      const arr = sessionsByUser.get(ss.userId) || [];
      arr.push(ss);
      sessionsByUser.set(ss.userId, arr);
    }

    // Activity events grouped by userId (for validated active days / sessions)
    const eventsByUser = new Map<string, typeof activityEvents>();
    for (const ev of activityEvents) {
      if (fromStr || toStr) {
        if (!inDateRange(ev.activityDateIst, fromStr, toStr)) continue;
      }
      const arr = eventsByUser.get(ev.userId) || [];
      arr.push(ev);
      eventsByUser.set(ev.userId, arr);
    }

    // Assessments grouped by regNo
    const assessmentsByReg = new Map<string, { obtained: number; max: number }>();
    for (const entry of internalEntries) {
      if (entry.totalMarks === null || entry.totalMarks === undefined || !entry.maxTotal) continue;
      const reg = entry.registrationNumber.toUpperCase();
      const cur = assessmentsByReg.get(reg) || { obtained: 0, max: 0 };
      cur.obtained += Number(entry.totalMarks);
      cur.max += Number(entry.maxTotal);
      assessmentsByReg.set(reg, cur);
    }

    // Contests & Battles grouped by regNo
    const contestByReg = new Map<string, { score: number; count: number; maxPossible: number }>();
    for (const cp of contestParts) {
      const reg = profileIdToReg.get(cp.studentId);
      if (!reg) continue;
      const cur = contestByReg.get(reg) || { score: 0, count: 0, maxPossible: 0 };
      cur.score += cp.score || 0;
      cur.count += 1;
      cur.maxPossible += 100;
      contestByReg.set(reg, cur);
    }
    const battlesByUser = new Map<string, { played: number; wins: number; score: number }>();
    for (const bp of battleParts) {
      if (bp.battle.status !== "COMPLETED") continue;
      const cur = battlesByUser.get(bp.userId) || { played: 0, wins: 0, score: 0 };
      cur.played += 1;
      if (bp.battle.winnerId === bp.userId) cur.wins += 1;
      cur.score += bp.score || 0;
      battlesByUser.set(bp.userId, cur);
    }

    // Previous snapshot per student (latest snapshot strictly earlier than today OR latest stored)
    const todayIst = toIstDateStr(new Date());
    const prevSnapshotByReg = new Map<string, (typeof latestSnapshots)[number]>();
    for (const snap of latestSnapshots) {
      if (snap.scopeKey !== "ALL") continue;
      const reg = snap.registrationNumber.toUpperCase();
      if (prevSnapshotByReg.has(reg)) continue;
      if (snap.snapshotDate < todayIst) {
        prevSnapshotByReg.set(reg, snap);
      }
    }

    // Weekly schedule status map per subjectCode
    const holidays = new Set(policy.holidayDates || []);
    const weekKeysBySubj = new Map<string, Map<string, "ASSIGNED" | "CANCELLED" | "HOLIDAY">>();
    for (const sch of labSchedules) {
      const sc = (sch.subject?.code || "").toUpperCase();
      if (!sc) continue;
      const dStr = toIstDateStr(new Date(sch.scheduledStartAt));
      const wk = getIsoWeekKey(dStr);
      const map = weekKeysBySubj.get(sc) || new Map();
      const status = holidays.has(dStr)
        ? "HOLIDAY"
        : String(sch.status).toUpperCase() === "CANCELLED"
        ? "CANCELLED"
        : "ASSIGNED";
      map.set(wk, status);
      weekKeysBySubj.set(sc, map);
    }
    const currentWeekKey = getIsoWeekKey(todayIst);
    // Generate last 12 weeks for horizontal heatmap
    const recentWeekKeys: string[] = [];
    for (let i = 11; i >= 0; i--) {
      const wk = getIsoWeekKey(shiftIstDate(todayIst, -i * 7));
      if (!recentWeekKeys.includes(wk)) recentWeekKeys.push(wk);
    }

    const diffW = policy.difficultyWeights;
    const cohortHas = {
      laboratory: labExperimentIdSet.size > 0,
      practice: problems.length > 0 || questions.some((q) => !labExperimentIdSet.has(q.id)),
      assessment: internalEntries.some((e) => e.totalMarks !== null && e.totalMarks !== undefined && e.maxTotal > 0),
      competitive: contestParts.length > 0 || battleParts.some((b) => b.battle.status === "COMPLETED"),
    };

    const computedRows: ComputedStudentRow[] = [];
    const fastestSolutions: CohortBundle["fastestSolutions"] = [];
    const langAggMap = new Map<string, { students: Set<string>; uniqueSolved: number; submissions: number; accepted: number; effSum: number; effCount: number }>();
    const topicAggMap = new Map<string, { students: Set<string>; uniqueSolved: number; attempted: number; acceptedFirst: number }>();

    // Heatmap date window: last 112 days (16 full weeks x 7 days)
    const heatmapDates: string[] = [];
    for (let i = 111; i >= 0; i--) heatmapDates.push(shiftIstDate(todayIst, -i));
    const weekAgoStr = shiftIstDate(todayIst, -6);
    const monthAgoStr = shiftIstDate(todayIst, -29);

    for (const stu of students) {
      const reg = stu.registrationNumber.toUpperCase();
      const user = userByReg.get(reg) || null;
      const stuAllocs = allocsByStudentId.get(stu.id) || [];
      const uSubs = user ? subsByUser.get(user.id) || [] : [];
      const uSessions = user ? sessionsByUser.get(user.id) || [] : [];
      const uEvents = user ? eventsByUser.get(user.id) || [] : [];

      const sessionByEntity = new Map<string, (typeof solvingSessions)[number]>();
      for (const ss of uSessions) {
        sessionByEntity.set(`${ss.entityType}:${ss.entityId}`, ss);
      }

      // Unique coding metrics, first-attempt accuracy, language & topic mastery
      const allSubmittedKeys = new Set<string>();
      const allAcceptedKeys = new Set<string>();
      const firstSubByKey = new Map<string, (typeof submissions)[number]>();
      const failedBeforeAcceptKeys = new Set<string>();
      const acceptedDaysAll = new Set<string>();
      const activeDayCounts = new Map<string, number>();
      const activeDaysWeek = new Set<string>();
      const activeDaysMonth = new Set<string>();
      const practiceAcceptedKeys = new Set<string>();
      const labAcceptedKeys = new Set<string>();
      const diffCounts = { easy: 0, medium: 0, hard: 0 };
      let practiceWeighted = 0;

      const langStats = new Map<
        string,
        {
          subs: number;
          accepted: number;
          solvedKeys: Set<string>;
          submittedKeys: Set<string>;
          firstAcceptKeys: Set<string>;
          diff: { easy: number; medium: number; hard: number };
          effSum: number;
          effCount: number;
          lastAt: Date | null;
        }
      >();
      const topicStats = new Map<string, { attemptedKeys: Set<string>; solvedKeys: Set<string>; firstAcceptKeys: Set<string> }>();
      const problemSpeedEntries: ComputedStudentRow["problemSpeedEntries"] = [];
      const effScoresAll: number[] = [];
      const activeMinAll: number[] = [];
      const weeklyAcceptedBySubj = new Map<string, Map<string, Set<string>>>();

      for (const s of uSubs) {
        const key = s.questionId ? `Q:${s.questionId}` : s.problemId ? `P:${s.problemId}` : null;
        const dStr = toIstDateStr(new Date(s.submittedAt));
        const isAccepted = s.status === "ACCEPTED";
        const isMeaningful = isAccepted || s.status === "WRONG_ANSWER" || s.status === "TIME_LIMIT_EXCEEDED" || s.status === "RUNTIME_ERROR" || s.status === "COMPILATION_ERROR";

        if (isMeaningful) {
          activeDayCounts.set(dStr, (activeDayCounts.get(dStr) || 0) + 1);
          if (dStr >= weekAgoStr) activeDaysWeek.add(dStr);
          if (dStr >= monthAgoStr) activeDaysMonth.add(dStr);
        }

        const qObj = s.questionId ? questionById.get(s.questionId) : undefined;
        const pObj = s.problemId ? problemById.get(s.problemId) : undefined;
        const subjCode = qObj?.subjectId ? subjectCodeById.get(qObj.subjectId) : undefined;
        const rawLang = String(s.language || "OTHER").toUpperCase();
        const displayLang = rawLang === "PYTHON" && subjCode === "ML" ? "PYTHON_ML" : rawLang;

        const ls = langStats.get(displayLang) || {
          subs: 0,
          accepted: 0,
          solvedKeys: new Set(),
          submittedKeys: new Set(),
          firstAcceptKeys: new Set(),
          diff: { easy: 0, medium: 0, hard: 0 },
          effSum: 0,
          effCount: 0,
          lastAt: null,
        };
        ls.subs += 1;
        if (!ls.lastAt || s.submittedAt > ls.lastAt) ls.lastAt = s.submittedAt;
        if (key) ls.submittedKeys.add(key);

        if (key) {
          allSubmittedKeys.add(key);
          if (!firstSubByKey.has(key)) {
            firstSubByKey.set(key, s);
            if (isAccepted) ls.firstAcceptKeys.add(key);
          } else if (isAccepted && firstSubByKey.get(key)?.status !== "ACCEPTED") {
            failedBeforeAcceptKeys.add(key);
          }
        }

        const diff = normalizeDifficulty(qObj?.difficulty || pObj?.difficulty);
        const topics = qObj
          ? inferTopicsFromQuestion({ topic: qObj.topic, category: qObj.category, title: qObj.title, subjectCode: subjCode })
          : pObj
          ? tagsByProblemId.get(pObj.id) || []
          : [];

        if (key) {
          for (const t of topics) {
            const ts = topicStats.get(t) || { attemptedKeys: new Set(), solvedKeys: new Set(), firstAcceptKeys: new Set() };
            ts.attemptedKeys.add(key);
            if (isAccepted) {
              ts.solvedKeys.add(key);
              if (firstSubByKey.get(key)?.status === "ACCEPTED") ts.firstAcceptKeys.add(key);
            }
            topicStats.set(t, ts);
          }
        }

        if (isAccepted) {
          ls.accepted += 1;
          acceptedDaysAll.add(dStr);
          if (key && !allAcceptedKeys.has(key)) {
            allAcceptedKeys.add(key);
            ls.solvedKeys.add(key);
            if (diff === "EASY") {
              diffCounts.easy += 1;
              ls.diff.easy += 1;
            } else if (diff === "HARD") {
              diffCounts.hard += 1;
              ls.diff.hard += 1;
            } else {
              diffCounts.medium += 1;
              ls.diff.medium += 1;
            }

            if (s.questionId && labExperimentIdSet.has(s.questionId)) {
              labAcceptedKeys.add(key);
            } else {
              practiceAcceptedKeys.add(key);
              practiceWeighted += diff === "EASY" ? diffW.easy : diff === "HARD" ? diffW.hard : diffW.medium;
            }

            // Active solving time (validated ProblemSolvingSession only — never fake compiler exec time!)
            const entityType: "QUESTION" | "PROBLEM" = s.questionId ? "QUESTION" : "PROBLEM";
            const entityId = (s.questionId || s.problemId)!;
            const sess = sessionByEntity.get(`${entityType}:${entityId}`);
            if (sess && sess.activeSeconds > 0 && sess.isValid) {
              const activeMin = round2(sess.activeSeconds / 60);
              const benchMin = getBenchmarkMin(entityType, entityId, diff);
              const eff = computeSolvingEfficiency(benchMin, activeMin);
              if (activeMin !== null && eff !== null) {
                effScoresAll.push(eff);
                activeMinAll.push(activeMin);
                ls.effSum += eff;
                ls.effCount += 1;
                const title = qObj?.title || pObj?.title || "Coding Problem";
                problemSpeedEntries.push({
                  entityType,
                  entityId,
                  title,
                  difficulty: diff,
                  benchmarkMinutes: benchMin,
                  activeMinutes: activeMin,
                  attempts: Math.max(1, sess.attemptCount || 1),
                  efficiency: eff,
                  acceptedAt: new Date(s.submittedAt).toISOString(),
                });
                fastestSolutions.push({
                  rank: 0,
                  registrationNumber: reg,
                  studentName: stu.fullName,
                  section: stu.section || "-",
                  problemId: entityId,
                  problemTitle: title,
                  difficulty: diff,
                  benchmarkMinutes: benchMin,
                  activeMinutes: activeMin,
                  attempts: Math.max(1, sess.attemptCount || 1),
                  efficiency: eff,
                  acceptedAt: new Date(s.submittedAt).toISOString(),
                });
              }
            }
          }

          if (subjCode && s.questionId) {
            const wk = getIsoWeekKey(dStr);
            const sm = weeklyAcceptedBySubj.get(subjCode) || new Map<string, Set<string>>();
            const ws = sm.get(wk) || new Set<string>();
            ws.add(s.questionId);
            sm.set(wk, ws);
            weeklyAcceptedBySubj.set(subjCode, sm);
          }
        }

        langStats.set(displayLang, ls);
      }

      // Include validated CodingActivityEvent days (meaningful editor activity only)
      let meaningfulSessions = 0;
      for (const ev of uEvents) {
        if (ev.eventType === "EDITOR_ACTIVE" || ev.eventType === "VALID_SUBMISSION" || ev.eventType === "ACCEPTED_SUBMISSION") {
          activeDayCounts.set(ev.activityDateIst, (activeDayCounts.get(ev.activityDateIst) || 0) + 1);
          if (ev.activityDateIst >= weekAgoStr) activeDaysWeek.add(ev.activityDateIst);
          if (ev.activityDateIst >= monthAgoStr) activeDaysMonth.add(ev.activityDateIst);
          meaningfulSessions += 1;
        }
      }
      meaningfulSessions = Math.max(meaningfulSessions, activeDayCounts.size);

      const allActiveDates = Array.from(activeDayCounts.keys()).sort();
      const dailyStreaks = computeDailyStreaks(allActiveDates, todayIst);

      const firstAttemptAcceptedCount = Array.from(firstSubByKey.values()).filter((s) => s.status === "ACCEPTED").length;
      const firstAttemptAccuracy = computeFirstAttemptAccuracy(allSubmittedKeys.size, firstAttemptAcceptedCount);

      const totalSubs = uSubs.length;
      const acceptedSubs = uSubs.filter((s) => s.status === "ACCEPTED").length;
      const failedSubs = uSubs.filter(
        (s) => s.status !== "ACCEPTED" && s.status !== "QUEUED" && s.status !== "PROCESSING"
      ).length;

      const avgEfficiency =
        effScoresAll.length >= policy.minSolvedForSpeedRank
          ? round2(effScoresAll.reduce((a, b) => a + b, 0) / effScoresAll.length)
          : effScoresAll.length > 0
          ? round2(effScoresAll.reduce((a, b) => a + b, 0) / effScoresAll.length)
          : null;
      const avgActiveSolvingMinutes =
        activeMinAll.length > 0
          ? round2(activeMinAll.reduce((a, b) => a + b, 0) / activeMinAll.length)
          : null;

      const freqScore = round2(clamp100((activeDaysMonth.size / Math.max(1, policy.monthlyActiveDayTarget)) * 100));

      // Compute subject-specific metrics (independent ML / CNS / future labs!)
      const subjectsObj: Record<string, SubjectMetricRow> = {};
      for (const alloc of stuAllocs) {
        const code = alloc.subjectCode.toUpperCase();
        const subjExps = labExperimentsBySubj.get(code) || [];
        const assignedCount = subjExps.length;
        let acceptedCount = 0;
        let approvedCount = 0;
        let pendingCount = 0;
        let rejectedCount = 0;
        let reviewedMarksSum = 0;
        let maxEvaluatedSum = 0;
        let evaluatedCount = 0;
        const subjEffs: number[] = [];

        for (const exp of subjExps) {
          const expMax = Number(exp.maxMarks || exp.marks || 10);
          const expSubs = uSubs.filter((s) => s.questionId === exp.id);
          const acc = expSubs.filter((s) => s.status === "ACCEPTED");
          if (acc.length > 0) {
            acceptedCount += 1;
            const approved = acc.find((s) => s.facultyReviewStatus === "APPROVED");
            const rejected = acc.find((s) => s.facultyReviewStatus === "REJECTED");
            if (approved) {
              approvedCount += 1;
              const awarded =
                approved.facultyAwardedMarks !== null && approved.facultyAwardedMarks !== undefined
                  ? Number(approved.facultyAwardedMarks)
                  : Number(approved.obtainedMarks ?? approved.score ?? 0);
              reviewedMarksSum += awarded;
              maxEvaluatedSum += expMax;
              evaluatedCount += 1;
            } else if (rejected) {
              rejectedCount += 1;
            } else {
              pendingCount += 1;
            }

            const sess = sessionByEntity.get(`QUESTION:${exp.id}`);
            if (sess && sess.activeSeconds > 0 && sess.isValid) {
              const eff = computeSolvingEfficiency(
                getBenchmarkMin("QUESTION", exp.id, exp.difficulty),
                sess.activeSeconds / 60
              );
              if (eff !== null) subjEffs.push(eff);
            }
          }
        }

        // Weekly consistency per subject
        const schedWeeks = weekKeysBySubj.get(code) || new Map();
        const accByWk = weeklyAcceptedBySubj.get(code) || new Map<string, Set<string>>();
        const heatmap: WeeklyStatusEntry[] = recentWeekKeys.map((wk) => {
          const completed = accByWk.get(wk)?.size || 0;
          const schedStatus = schedWeeks.get(wk);
          if (schedStatus === "HOLIDAY") return { weekKey: wk, status: "HOLIDAY" };
          if (schedStatus === "CANCELLED") return { weekKey: wk, status: "CANCELLED" };
          if (assignedCount === 0) return { weekKey: wk, status: "NO_EXPERIMENTS" };
          if (wk > currentWeekKey) return { weekKey: wk, status: "UPCOMING" };
          if (wk === currentWeekKey) {
            return { weekKey: wk, status: "ONGOING", completedCount: completed, targetCount: policy.weeklyTarget };
          }
          if (completed >= policy.weeklyTarget) return { weekKey: wk, status: "COMPLETED", completedCount: completed, targetCount: policy.weeklyTarget };
          if (completed > 0) return { weekKey: wk, status: "PARTIAL", completedCount: completed, targetCount: policy.weeklyTarget };
          return { weekKey: wk, status: schedStatus === "ASSIGNED" ? "MISSED" : "NO_EXPERIMENTS", completedCount: 0, targetCount: policy.weeklyTarget };
        });

        const ws = computeWeeklyStreaks(heatmap);
        const subjEff = subjEffs.length > 0 ? round2(subjEffs.reduce((a, b) => a + b, 0) / subjEffs.length) : null;

        const rel = computeRelativeScore(
          {
            uniqueAcceptedExperiments: acceptedCount,
            eligibleAssignedExperiments: assignedCount,
            reviewedMarksObtained: evaluatedCount > 0 ? reviewedMarksSum : null,
            maxEvaluatedMarks: evaluatedCount > 0 ? maxEvaluatedSum : null,
            evaluatedExperimentsCount: evaluatedCount,
            efficiencyScore: subjEff,
            consistencyScore: ws.consistencyScore,
            activeCodingDays: activeDaysMonth.size,
            targetCodingDays: policy.monthlyActiveDayTarget,
            minEvaluationCoveragePct: policy.minEvaluationCoveragePct,
          },
          policy.relativeWeights
        );

        subjectsObj[code] = {
          subjectCode: code,
          subjectName: alloc.subjectName || subjectNameByCode.get(code) || code,
          section: (alloc.section || "UNVERIFIED").toUpperCase(),
          group: alloc.group || stu.group || "-",
          facultyId: alloc.facultyId,
          facultyName: alloc.faculty ? formatFacultyName(alloc.faculty.title, alloc.faculty.fullName) : "Unassigned",
          relativeRank: null,
          cohortSize: 0,
          rankedCohortSize: 0,
          relativeScore: rel.score,
          relativePercentile: null,
          completionScore: rel.completionScore,
          marksScore: rel.marksScore,
          efficiencyScore: rel.efficiencyScore,
          consistencyScore: rel.consistencyScore,
          frequencyScore: rel.frequencyScore,
          evaluationCoveragePct: rel.evaluationCoveragePct,
          isProvisional: rel.isProvisional,
          assignedExperiments: assignedCount,
          acceptedExperiments: acceptedCount,
          approvedExperiments: approvedCount,
          pendingReviews: pendingCount,
          rejectedExperiments: rejectedCount,
          reviewedMarksObtained: evaluatedCount > 0 ? round2(reviewedMarksSum) : null,
          maxEvaluatedMarks: evaluatedCount > 0 ? round2(maxEvaluatedSum) : null,
          weeklyStreaks: { ...ws, heatmap },
        };
      }

      const subjectList = Object.values(subjectsObj);
      const validConsistency = subjectList
        .map((s) => s.consistencyScore)
        .filter((x): x is number => x !== null);
      const avgConsistency =
        validConsistency.length > 0
          ? round2(validConsistency.reduce((a, b) => a + b, 0) / validConsistency.length)
          : null;
      const consCurrentStreak = subjectList.reduce((m, s) => Math.max(m, s.weeklyStreaks.currentStreak), 0);
      const consLongestStreak = subjectList.reduce((m, s) => Math.max(m, s.weeklyStreaks.longestStreak), 0);

      // Absolute score inputs (consolidated labs + independent practice + timed assessments + competitive)
      const practiceScore = cohortHas.practice
        ? round2(clamp100((practiceWeighted / Math.max(1, policy.practiceWeightedTarget)) * 100))
        : null;
      const assess = assessmentsByReg.get(reg);
      const assessmentScore =
        assess && assess.max > 0 ? round2(clamp100((assess.obtained / assess.max) * 100)) : null;

      const cStat = contestByReg.get(reg);
      const bStat = user ? battlesByUser.get(user.id) : undefined;
      let competitiveScore: number | null = null;
      if (cStat && cStat.maxPossible > 0) {
        competitiveScore = round2(clamp100((cStat.score / cStat.maxPossible) * 100));
      } else if (bStat && bStat.played > 0) {
        competitiveScore = round2(clamp100((bStat.wins / bStat.played) * 100));
      }

      const abs = computeAbsoluteScore(
        {
          laboratoryScores: subjectList.map((s) => s.relativeScore),
          practiceScore,
          assessmentScore,
          competitiveScore,
          cohortAvailable: cohortHas,
        },
        policy.absoluteWeights
      );

      // Growth vs previous snapshot
      const prevSnap = prevSnapshotByReg.get(reg);
      const previousAbsoluteScore = prevSnap?.absoluteScore ?? null;
      const previousAbsoluteRank = prevSnap?.absoluteRank ?? null;
      const growthDelta =
        abs.score !== null && previousAbsoluteScore !== null
          ? round2(abs.score - previousAbsoluteScore)
          : null;
      const normalizedGrowthForReadiness = growthDelta !== null ? clamp100(50 + growthDelta) : null;

      // Versatility & DSA mastery for Placement Readiness
      const languagesArray = Array.from(langStats.entries()).map(([language, st]) => {
        const eff = st.effCount > 0 ? round2(st.effSum / st.effCount) : null;
        const accRate = st.subs > 0 ? round2((st.accepted / st.subs) * 100) : null;
        const faAcc = computeFirstAttemptAccuracy(st.submittedKeys.size, st.firstAcceptKeys.size);
        const solvedBonus = clamp100(st.solvedKeys.size * 15);
        const skillScore =
          st.subs > 0
            ? round2(clamp100((accRate ?? 0) * 0.4 + (faAcc ?? 0) * 0.25 + solvedBonus * 0.35))
            : null;
        // Global language aggregate
        const agg = langAggMap.get(language) || {
          students: new Set(),
          uniqueSolved: 0,
          submissions: 0,
          accepted: 0,
          effSum: 0,
          effCount: 0,
        };
        agg.students.add(reg);
        agg.uniqueSolved += st.solvedKeys.size;
        agg.submissions += st.subs;
        agg.accepted += st.accepted;
        if (eff !== null) {
          agg.effSum += eff;
          agg.effCount += 1;
        }
        langAggMap.set(language, agg);

        return {
          language,
          uniqueSolved: st.solvedKeys.size,
          submissions: st.subs,
          acceptedSubmissions: st.accepted,
          acceptanceRate: accRate,
          firstAttemptAccuracy: faAcc,
          difficulty: st.diff,
          efficiencyScore: eff,
          recentActiveAt: st.lastAt ? new Date(st.lastAt).toISOString() : null,
          skillScore,
        };
      });

      const topicsArray = Array.from(topicStats.entries()).map(([topic, ts]) => {
        const acc = ts.attemptedKeys.size > 0 ? round2((ts.solvedKeys.size / ts.attemptedKeys.size) * 100) : null;
        const tAgg = topicAggMap.get(topic) || { students: new Set(), uniqueSolved: 0, attempted: 0, acceptedFirst: 0 };
        tAgg.students.add(reg);
        tAgg.uniqueSolved += ts.solvedKeys.size;
        tAgg.attempted += ts.attemptedKeys.size;
        tAgg.acceptedFirst += ts.firstAcceptKeys.size;
        topicAggMap.set(topic, tAgg);
        return {
          topic,
          uniqueSolved: ts.solvedKeys.size,
          attempted: ts.attemptedKeys.size,
          accuracy: acc,
        };
      });

      const dsaMastery =
        topicsArray.length > 0
          ? round2(
              topicsArray.reduce((a, t) => a + (t.accuracy ?? 0), 0) / topicsArray.length
            )
          : practiceScore;
      const distinctActiveLangs = languagesArray.filter((l) => l.uniqueSolved > 0).length;
      const versatilityScore =
        distinctActiveLangs > 0 ? round2(clamp100((distinctActiveLangs / 3) * 100)) : null;

      const readiness = computePlacementReadiness(
        {
          absoluteScore: abs.score,
          dsaMasteryScore: dsaMastery,
          independentScore: assessmentScore,
          versatilityScore,
          growthScore: normalizedGrowthForReadiness,
          uniqueSolvedCount: allAcceptedKeys.size,
          evaluationCoveragePct:
            subjectList.length > 0
              ? round2(subjectList.reduce((a, s) => a + s.evaluationCoveragePct, 0) / subjectList.length) ?? 0
              : 0,
          minSolvedForReadiness: 3,
          minEvaluationCoveragePct: policy.minEvaluationCoveragePct,
        },
        policy.readinessWeights,
        policy.readinessThresholds
      );

      const weakTopics = topicsArray
        .filter((t) => (t.accuracy ?? 100) < 50 && t.attempted > 0)
        .map((t) => t.topic);

      const validLabCompletions = subjectList
        .map((s) => s.completionScore)
        .filter((x): x is number => x !== null);
      const avgLabCompletion =
        validLabCompletions.length > 0
          ? round2(validLabCompletions.reduce((a, b) => a + b, 0) / validLabCompletions.length)
          : null;
      const validRelScores = subjectList
        .map((s) => s.relativeScore)
        .filter((x): x is number => x !== null);
      const relScoreAvg =
        validRelScores.length > 0
          ? round2(validRelScores.reduce((a, b) => a + b, 0) / validRelScores.length)
          : null;

      const avgCoverage =
        subjectList.length > 0
          ? round2(subjectList.reduce((a, s) => a + s.evaluationCoveragePct, 0) / subjectList.length) ?? 0
          : 0;

      const recommendations = generateTrainingRecommendations({
        languagesUsed: languagesArray,
        firstAttemptAccuracy,
        efficiencyScore: avgEfficiency,
        labCompletionPct: avgLabCompletion,
        practiceSolved: practiceAcceptedKeys.size,
        mediumHardSolved: diffCounts.medium + diffCounts.hard,
        consistencyScore: avgConsistency,
        weakTopics,
        growthDelta,
      });

      const heatmap = heatmapDates.map((date) => {
        const count = activeDayCounts.get(date) || 0;
        const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;
        return { date, count, level };
      });

      const cp = user?.studentProfile?.codingProfile;
      const candidateEmail = stu.email || user?.email || null;
      const realEmail = !isPlaceholderEmail(candidateEmail, reg) ? candidateEmail : null;

      const calcTs = new Date().toISOString();
      const absComponentDefs = [
        { key: "laboratory", label: "Consolidated Labs (L)", value: abs.labScore, configuredWeight: policy.absoluteWeights.laboratory },
        { key: "practice", label: "Independent Practice (P)", value: abs.practiceScore, configuredWeight: policy.absoluteWeights.practice },
        { key: "assessment", label: "Timed Assessments (E)", value: abs.assessmentScore, configuredWeight: policy.absoluteWeights.assessment },
        { key: "competitive", label: "Competitive Coding (K)", value: abs.competitiveScore, configuredWeight: policy.absoluteWeights.competitive },
      ].map((c) => {
        const ew = abs.effectiveWeights[c.key] ?? null;
        return {
          ...c,
          effectiveWeight: ew,
          contribution: c.value !== null && ew !== null ? round2(c.value * (ew / 100)) : null,
        };
      });

      const missingMetrics = [
        ...(subjectList.every((s) => s.marksScore === null) ? ["Faculty-Reviewed Marks"] : []),
        ...(avgEfficiency === null ? ["Active Solving Time"] : []),
        ...(avgConsistency === null ? ["Weekly Consistency"] : []),
        ...(assessmentScore === null ? ["Published Timed Assessments"] : []),
        ...(competitiveScore === null ? ["Contests / Battles"] : []),
        ...(growthDelta === null ? ["Historical Weekly Snapshot"] : []),
      ];

      computedRows.push({
        studentMasterId: stu.id,
        userId: user?.id ?? null,
        registrationNumber: reg,
        fullName: stu.fullName,
        department: stu.department || "CSE",
        academicYear: stu.academicYear || "2026-2027",
        year: stu.year,
        semester: stu.semester,
        globalSection: stu.section || "-",
        group: stu.group || "-",
        email: realEmail,
        mobileNumber: stu.mobileNumber || null,
        ml: subjectsObj["ML"] || null,
        cns: subjectsObj["CNS"] || null,
        subjects: subjectsObj,
        uniqueProblemsSolved: allAcceptedKeys.size,
        labExperimentsSolved: labAcceptedKeys.size,
        practiceProblemsSolved: practiceAcceptedKeys.size,
        totalSubmissions: totalSubs,
        acceptedSubmissions: acceptedSubs,
        failedSubmissions: failedSubs,
        acceptanceRate: totalSubs > 0 ? round2((acceptedSubs / totalSubs) * 100) : null,
        firstAttemptAccuracy,
        errorRecoveryCount: failedBeforeAcceptKeys.size,
        difficultyCounts: diffCounts,
        avgActiveSolvingMinutes,
        efficiencyScore: avgEfficiency,
        efficiencyRank: null,
        activeCodingDays: allActiveDates.length,
        weeklyActiveDays: activeDaysWeek.size,
        monthlyActiveDays: activeDaysMonth.size,
        meaningfulSessions,
        dailyStreakCurrent: dailyStreaks.currentStreak,
        dailyStreakLongest: dailyStreaks.longestStreak,
        frequencyScore: freqScore,
        frequencyRank: null,
        consistencyScore: avgConsistency,
        consistencyRank: null,
        consistencyCurrentStreak: consCurrentStreak,
        consistencyLongestStreak: consLongestStreak,
        absoluteScore: abs.score,
        absoluteRank: null,
        absolutePercentile: null,
        relativeScoreAvg: relScoreAvg,
        relativeRankOverall: null,
        labScore: abs.labScore,
        practiceScore: abs.practiceScore,
        assessmentScore: abs.assessmentScore,
        competitiveScore: abs.competitiveScore,
        effectiveWeights: abs.effectiveWeights,
        unavailableComponents: abs.unavailableComponents,
        evaluationCoveragePct: avgCoverage,
        isProvisional: abs.isProvisional,
        readinessScore: readiness.score,
        readinessCategory: readiness.category,
        readinessInsufficientReason: readiness.insufficientReason,
        readinessContributions: readiness.contributions,
        absoluteRankedPopulation: 0,
        scoreCalculation: {
          formula: "A = 0.60·L + 0.20·P + 0.15·E + 0.05·K (redistributed only over available evidence)",
          absoluteComponents: absComponentDefs,
          missingMetrics,
          policyVersion: policy.version,
          dataSource: "PostgreSQL (live authoritative records)",
          lastCalculatedAt: calcTs,
        },
        previousAbsoluteScore,
        previousAbsoluteRank,
        growthDelta,
        rankMovement: null,
        languages: languagesArray.sort((a, b) => b.uniqueSolved - a.uniqueSolved || b.submissions - a.submissions),
        topics: topicsArray.sort((a, b) => b.uniqueSolved - a.uniqueSolved),
        leetcode: {
          linked: Boolean(cp?.leetcodeUsername),
          username: cp?.leetcodeUsername || null,
          totalSolved: cp?.totalSolved ?? 0,
          easySolved: cp?.easySolved ?? 0,
          mediumSolved: cp?.mediumSolved ?? 0,
          hardSolved: cp?.hardSolved ?? 0,
          verified: Boolean(cp?.verified),
          lastSyncStatus: cp?.leetcodeUsername ? cp.lastSyncStatus || "NEVER" : "UNLINKED",
          lastSyncedAt: cp?.lastSyncedAt ? new Date(cp.lastSyncedAt).toISOString() : null,
        },
        recommendations,
        activityHeatmap: heatmap,
        problemSpeedEntries,
      });
    }

    // -----------------------------------------------------------------------
    // Rank Assignment (GLOBAL before any search/pagination!)
    // -----------------------------------------------------------------------

    // 1. Absolute Rank across unique students in cohort
    const absRanks = assignCompetitionRanks(computedRows, (r) => r.absoluteScore, (r) => r.registrationNumber);
    const absCohortSize = computedRows.filter((r) => r.absoluteScore !== null).length;
    for (const r of computedRows) {
      r.absoluteRank = absRanks.get(r) ?? null;
      r.absoluteRankedPopulation = absCohortSize;
      r.absolutePercentile = computePercentile(r.absoluteRank, absCohortSize);
      if (r.absoluteRank !== null && r.previousAbsoluteRank !== null) {
        r.rankMovement = r.previousAbsoluteRank - r.absoluteRank;
      }
    }

    // 2. Overall Relative Rank, Consistency Rank, Efficiency Rank, Frequency Rank
    const relRanks = assignCompetitionRanks(computedRows, (r) => r.relativeScoreAvg, (r) => r.registrationNumber);
    const consRanks = assignCompetitionRanks(computedRows, (r) => r.consistencyScore, (r) => r.registrationNumber);
    const effRanks = assignCompetitionRanks(
      computedRows,
      (r) => (r.problemSpeedEntries.length >= policy.minSolvedForSpeedRank ? r.efficiencyScore : null),
      (r) => r.registrationNumber
    );
    const freqRanks = assignCompetitionRanks(computedRows, (r) => r.frequencyScore, (r) => r.registrationNumber);
    for (const r of computedRows) {
      r.relativeRankOverall = relRanks.get(r) ?? null;
      r.consistencyRank = consRanks.get(r) ?? null;
      r.efficiencyRank = effRanks.get(r) ?? null;
      r.frequencyRank = freqRanks.get(r) ?? null;
    }

    // 3. Subject-Specific Relative Ranks per (subjectCode, laboratorySection) cohort!
    const cohortBuckets = new Map<string, SubjectMetricRow[]>();
    for (const r of computedRows) {
      for (const sm of Object.values(r.subjects)) {
        const key = `${sm.subjectCode}::${sm.section}`;
        const list = cohortBuckets.get(key) || [];
        list.push(sm);
        cohortBuckets.set(key, list);
      }
    }
    for (const bucket of cohortBuckets.values()) {
      const rankMap = assignCompetitionRanks(bucket, (s) => s.relativeScore);
      const rankedCount = bucket.filter((s) => s.relativeScore !== null).length;
      for (const sm of bucket) {
        sm.cohortSize = bucket.length;
        sm.rankedCohortSize = rankedCount;
        sm.relativeRank = rankMap.get(sm) ?? null;
        sm.relativePercentile = computePercentile(sm.relativeRank, rankedCount);
      }
    }

    // Rank problem-wise fastest correct solutions
    fastestSolutions.sort((a, b) => a.activeMinutes - b.activeMinutes || b.efficiency - a.efficiency);
    fastestSolutions.forEach((f, idx) => {
      f.rank = idx + 1;
    });

    // Cohort summary cards (calculated dynamically — never hardcoded!)
    const activeCodingStudents = computedRows.filter((r) => r.activeCodingDays > 0 || r.totalSubmissions > 0).length;
    const totalUniqueProblemsSolved = computedRows.reduce((s, r) => s + r.uniqueProblemsSolved, 0);
    const labComps = computedRows
      .flatMap((r) => Object.values(r.subjects).map((s) => s.completionScore))
      .filter((x): x is number => x !== null);
    const effVals = computedRows.map((r) => r.efficiencyScore).filter((x): x is number => x !== null);
    const consVals = computedRows.map((r) => r.consistencyScore).filter((x): x is number => x !== null);

    const summary = {
      totalEligibleStudents: computedRows.length,
      activeCodingStudents,
      totalUniqueProblemsSolved,
      avgLabCompletion: labComps.length > 0 ? round2(labComps.reduce((a, b) => a + b, 0) / labComps.length) : null,
      avgSolvingEfficiency: effVals.length > 0 ? round2(effVals.reduce((a, b) => a + b, 0) / effVals.length) : null,
      avgConsistency: consVals.length > 0 ? round2(consVals.reduce((a, b) => a + b, 0) / consVals.length) : null,
      studentsRequiringTraining: computedRows.filter((r) => r.readinessCategory === "Additional Training Recommended").length,
      insufficientDataStudents: computedRows.filter(
        (r) =>
          r.readinessCategory === "Insufficient Data — Placement Readiness Not Assessed" ||
          r.isProvisional
      ).length,
      rankedAbsoluteStudents: absCohortSize,
    };

    const subjectsCatalog = Array.from(subjectSet.entries()).map(([code, name]) => ({ code, name })).sort((a, b) => a.code.localeCompare(b.code));
    const filterOptions = {
      academicYears: Array.from(new Set(students.map((s) => s.academicYear).filter(Boolean))).sort(),
      departments: Array.from(new Set(students.map((s) => s.department || "CSE").filter(Boolean))).sort(),
      yearSemesters: Array.from(new Set(students.map((s) => `${s.year}-${s.semester}`))).sort(),
      subjects: subjectsCatalog,
      faculties: Array.from(facultyMap.entries()).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
      sections: Array.from(sectionSet).sort(),
      groups: ["A", "B"],
    };

    const languageAggregate = Array.from(langAggMap.entries())
      .map(([language, a]) => ({
        language,
        activeStudents: a.students.size,
        uniqueSolved: a.uniqueSolved,
        submissions: a.submissions,
        acceptanceRate: a.submissions > 0 ? round2((a.accepted / a.submissions) * 100) : null,
        avgEfficiency: a.effCount > 0 ? round2(a.effSum / a.effCount) : null,
      }))
      .sort((a, b) => b.uniqueSolved - a.uniqueSolved || b.submissions - a.submissions);

    const topicAggregate = Array.from(topicAggMap.entries())
      .map(([topic, t]) => ({
        topic,
        activeStudents: t.students.size,
        uniqueSolved: t.uniqueSolved,
        attempted: t.attempted,
        accuracy: t.attempted > 0 ? round2((t.uniqueSolved / t.attempted) * 100) : null,
      }))
      .sort((a, b) => b.uniqueSolved - a.uniqueSolved);

    return {
      policy,
      rows: computedRows,
      subjectsCatalog,
      filterOptions,
      cohortHas,
      summary,
      fastestSolutions: fastestSolutions.slice(0, 100),
      languageAggregate,
      topicAggregate,
    };
  });
}

// ---------------------------------------------------------------------------
// Scoping & Filtering (Global ranks NEVER change when searching!)
// ---------------------------------------------------------------------------

async function applyViewerScopeAndFilters(
  bundle: CohortBundle,
  filters: PlacementFilters,
  viewer: PlacementViewer
): Promise<ComputedStudentRow[]> {
  let rows = bundle.rows;
  const role = viewer.role.toUpperCase();

  if (role === "FACULTY") {
    const fids = await resolveFacultyMasterIds(viewer.userId);
    if (fids.length === 0) return [];
    const fidSet = new Set(fids);
    rows = rows.filter((r) => Object.values(r.subjects).some((s) => fidSet.has(s.facultyId)));
  }

  if (filters.subjectCode && filters.subjectCode !== "ALL") {
    const sc = filters.subjectCode.toUpperCase();
    rows = rows.filter((r) => Boolean(r.subjects[sc]));
  }
  if (filters.facultyId && filters.facultyId !== "ALL") {
    rows = rows.filter((r) => Object.values(r.subjects).some((s) => s.facultyId === filters.facultyId));
  }
  if (filters.section && filters.section !== "ALL") {
    const sec = filters.section.toUpperCase();
    if (filters.subjectCode && filters.subjectCode !== "ALL") {
      const sc = filters.subjectCode.toUpperCase();
      rows = rows.filter((r) => r.subjects[sc]?.section === sec);
    } else {
      rows = rows.filter((r) =>
        Object.values(r.subjects).some((s) => s.section === sec)
      );
    }
  }
  if (filters.group && filters.group !== "ALL") {
    const grp = filters.group.toUpperCase();
    rows = rows.filter((r) => r.group.toUpperCase() === grp);
  }
  if (filters.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    rows = rows.filter(
      (r) =>
        r.registrationNumber.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q) ||
        (r.leetcode.username || "").toLowerCase().includes(q)
    );
  }

  return rows;
}

function sanitizeRowForStudent(r: ComputedStudentRow, isSelf: boolean) {
  if (isSelf) return r;
  return {
    registrationNumber: r.registrationNumber,
    fullName: r.fullName,
    department: r.department,
    year: r.year,
    semester: r.semester,
    mlSection: r.ml?.section || null,
    mlRelativeRank: r.ml?.relativeRank ?? null,
    mlCohortSize: r.ml?.cohortSize ?? 0,
    cnsSection: r.cns?.section || null,
    cnsRelativeRank: r.cns?.relativeRank ?? null,
    cnsCohortSize: r.cns?.cohortSize ?? 0,
    uniqueProblemsSolved: r.uniqueProblemsSolved,
    relativeScoreAvg: r.relativeScoreAvg,
    absoluteScore: r.absoluteScore,
    absoluteRank: r.absoluteRank,
    absolutePercentile: r.absolutePercentile,
    rankMovement: r.rankMovement,
    consistencyRank: r.consistencyRank,
    efficiencyRank: r.efficiencyRank,
    frequencyRank: r.frequencyRank,
    isProvisional: r.isProvisional,
  };
}

function sortRows(rows: ComputedStudentRow[], sortBy?: string, sortDir?: "asc" | "desc") {
  return [...rows].sort((a, b) => {
    const val = (r: ComputedStudentRow, field: string): number => {
      switch (field) {
        case "absoluteRank":
          return r.absoluteRank ?? 999999;
        case "relativeRank":
          return r.relativeRankOverall ?? 999999;
        case "problemsSolved":
          return r.uniqueProblemsSolved;
        case "absoluteScore":
          return r.absoluteScore ?? -1;
        case "relativeScore":
          return r.relativeScoreAvg ?? -1;
        case "rankMovement":
          return r.rankMovement ?? -999999;
        case "consistency":
          return r.consistencyScore ?? -1;
        case "efficiency":
          return r.efficiencyScore ?? -1;
        case "frequency":
          return r.frequencyScore ?? -1;
        case "growth":
          return r.growthDelta ?? -999999;
        case "readiness":
          return r.readinessScore ?? -1;
        default:
          return r.absoluteRank ?? 999999;
      }
    };
    const key = sortBy || "absoluteRank";
    const diff = val(a, key) - val(b, key);
    if (diff !== 0) {
      if (key === "absoluteRank" || key === "relativeRank") {
        return sortDir === "desc" ? -diff : diff;
      }
      return diff * (sortDir === "asc" ? 1 : -1);
    }
    return a.registrationNumber.localeCompare(b.registrationNumber);
  });
}

function paginate<T>(items: T[], page?: number, limit?: number) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 25));
  const start = (safePage - 1) * safeLimit;
  return {
    rows: items.slice(start, start + safeLimit),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: items.length,
      totalPages: Math.max(1, Math.ceil(items.length / safeLimit)),
    },
  };
}

// ---------------------------------------------------------------------------
// Public API Methods
// ---------------------------------------------------------------------------

export async function getPlacementLeaderboard(
  tab: "combined" | "lab" | "consistency" | "solving-time" | "frequency" | "skills" | "growth",
  filters: PlacementFilters,
  viewer: PlacementViewer
) {
  const bundle = await computeCohortBundle(filters);
  const role = viewer.role.toUpperCase();
  const isStudent = role === "STUDENT";
  const selfReg = viewer.registrationNumber?.toUpperCase() || null;

  let filtered = await applyViewerScopeAndFilters(bundle, filters, viewer);

  const defaultSort =
    tab === "consistency"
      ? "consistency"
      : tab === "solving-time"
      ? "efficiency"
      : tab === "frequency"
      ? "frequency"
      : tab === "growth"
      ? "growth"
      : "absoluteRank";

  filtered = sortRows(filtered, filters.sortBy || defaultSort, filters.sortDir);

  const baseMeta = {
    policy: {
      version: bundle.policy.version,
      label: bundle.policy.label,
      relativeWeights: bundle.policy.relativeWeights,
      absoluteWeights: bundle.policy.absoluteWeights,
      readinessWeights: bundle.policy.readinessWeights,
      readinessThresholds: bundle.policy.readinessThresholds,
      weeklyTarget: bundle.policy.weeklyTarget,
      monthlyActiveDayTarget: bundle.policy.monthlyActiveDayTarget,
      minEvaluationCoveragePct: bundle.policy.minEvaluationCoveragePct,
      minSolvedForSpeedRank: bundle.policy.minSolvedForSpeedRank,
    },
    cohortHas: bundle.cohortHas,
    summary: bundle.summary,
    filterOptions: bundle.filterOptions,
    subjectsCatalog: bundle.subjectsCatalog,
  };

  if (isStudent) {
    const topFive = sortRows(bundle.rows, "absoluteRank", "asc")
      .slice(0, 5)
      .map((r) => sanitizeRowForStudent(r, r.registrationNumber === selfReg));
    const selfRow = selfReg ? bundle.rows.find((r) => r.registrationNumber === selfReg) || null : null;
    return {
      ...baseMeta,
      viewerRole: "STUDENT",
      topFive,
      currentStudent: selfRow,
      rows: topFive,
      pagination: { page: 1, limit: 5, total: topFive.length, totalPages: 1 },
    };
  }

  if (tab === "skills") {
    const difficultySummary = filtered.reduce(
      (acc, r) => ({
        easy: acc.easy + r.difficultyCounts.easy,
        medium: acc.medium + r.difficultyCounts.medium,
        hard: acc.hard + r.difficultyCounts.hard,
      }),
      { easy: 0, medium: 0, hard: 0 }
    );
    const trainingQueue = filtered
      .filter((r) => r.recommendations.length > 0)
      .slice(0, 25)
      .map((r) => ({
        registrationNumber: r.registrationNumber,
        fullName: r.fullName,
        section: r.globalSection,
        readinessScore: r.readinessScore,
        readinessCategory: r.readinessCategory,
        recommendations: r.recommendations,
      }));
    return {
      ...baseMeta,
      languageAggregate: bundle.languageAggregate,
      topicAggregate: bundle.topicAggregate,
      difficultySummary,
      trainingQueue,
      rows: paginate(filtered, filters.page, filters.limit).rows,
      pagination: paginate(filtered, filters.page, filters.limit).pagination,
    };
  }

  if (tab === "solving-time") {
    const allowedRegs = new Set(filtered.map((r) => r.registrationNumber));
    const fastest = bundle.fastestSolutions.filter((f) => allowedRegs.has(f.registrationNumber));
    const paged = paginate(filtered, filters.page, filters.limit);
    return {
      ...baseMeta,
      fastestSolutions: fastest.slice(0, 50),
      rows: paged.rows,
      pagination: paged.pagination,
    };
  }

  if (tab === "lab") {
    const sc = (filters.subjectCode || "ML").toUpperCase();
    const labRows = filtered
      .filter((r) => Boolean(r.subjects[sc]))
      .sort((a, b) => {
        const ra = a.subjects[sc]?.relativeRank ?? 999999;
        const rb = b.subjects[sc]?.relativeRank ?? 999999;
        return ra - rb || a.registrationNumber.localeCompare(b.registrationNumber);
      });
    const paged = paginate(labRows, filters.page, filters.limit);
    return {
      ...baseMeta,
      subjectCode: sc,
      rows: paged.rows.map((r) => ({
        registrationNumber: r.registrationNumber,
        fullName: r.fullName,
        globalSection: r.globalSection,
        group: r.group,
        lab: r.subjects[sc],
        absoluteRank: r.absoluteRank,
        absoluteScore: r.absoluteScore,
      })),
      pagination: paged.pagination,
    };
  }

  const paged = paginate(filtered, filters.page, filters.limit);
  return {
    ...baseMeta,
    rows: paged.rows,
    pagination: paged.pagination,
  };
}

export async function getStudentPlacementIntelligence(regNoRaw: string, viewer: PlacementViewer) {
  const regNo = decodeURIComponent(regNoRaw || "").trim().toUpperCase();
  const role = viewer.role.toUpperCase();
  if (role === "STUDENT" && viewer.registrationNumber?.toUpperCase() !== regNo) {
    throw new ApiError("Unauthorized to view another student's placement intelligence", 403);
  }

  const bundle = await computeCohortBundle({});
  const row = bundle.rows.find((r) => r.registrationNumber === regNo);
  if (!row) throw new ApiError("Student not found in placement cohort", 404);

  if (role === "FACULTY") {
    const fids = await resolveFacultyMasterIds(viewer.userId);
    const owns = Object.values(row.subjects).some((s) => fids.includes(s.facultyId));
    if (!owns) {
      throw new ApiError("Student is not assigned to your laboratory allocations", 403);
    }
  }

  const [snapshots, trainingPlans] = await Promise.all([
    prisma.placementRankingSnapshot
      .findMany({
        where: { registrationNumber: regNo },
        orderBy: { snapshotDate: "asc" },
        take: 30,
      })
      .catch(() => []),
    prisma.placementTrainingPlan
      .findMany({
        where: { registrationNumber: regNo },
        orderBy: { updatedAt: "desc" },
        take: 10,
      })
      .catch(() => []),
  ]);

  return {
    policy: {
      version: bundle.policy.version,
      label: bundle.policy.label,
      relativeWeights: bundle.policy.relativeWeights,
      absoluteWeights: bundle.policy.absoluteWeights,
      readinessWeights: bundle.policy.readinessWeights,
      readinessThresholds: bundle.policy.readinessThresholds,
    },
    student: {
      ...row,
      email: isStaffRole(role) || role === "STUDENT" ? row.email : null,
      mobileNumber: isStaffRole(role) ? row.mobileNumber : null,
    },
    history: snapshots.map((s) => ({
      date: s.snapshotDate,
      periodType: s.periodType,
      policyVersion: s.policyVersion,
      absoluteScore: s.absoluteScore,
      absoluteRank: s.absoluteRank,
      mlRelativeScore: s.mlRelativeScore,
      cnsRelativeScore: s.cnsRelativeScore,
      consistencyScore: s.consistencyScore,
      efficiencyScore: s.efficiencyScore,
      frequencyScore: s.frequencyScore,
      readinessScore: s.readinessScore,
    })),
    trainingPlans,
  };
}

export async function previewPlacementPolicyChanges(draft: Partial<PlacementPolicyConfig>) {
  const current = await getActivePlacementPolicy();
  const next: PlacementPolicyConfig & { id: string; createdAt: string; reason: string | null } = {
    ...current,
    ...draft,
    version: current.version + 1,
  };
  const validation = validatePolicyWeights(next);
  if (!validation.valid) {
    throw new ApiError(validation.errors.join("; "), 400);
  }
  const [before, after] = await Promise.all([
    computeCohortBundle({}, current),
    computeCohortBundle({}, next),
  ]);
  const beforeMap = new Map(before.rows.map((r) => [r.registrationNumber, r]));
  const changes = after.rows
    .map((r) => {
      const b = beforeMap.get(r.registrationNumber);
      return {
        registrationNumber: r.registrationNumber,
        fullName: r.fullName,
        beforeScore: b?.absoluteScore ?? null,
        afterScore: r.absoluteScore,
        scoreDelta:
          r.absoluteScore !== null && b?.absoluteScore !== null && b?.absoluteScore !== undefined
            ? round2(r.absoluteScore - b.absoluteScore)
            : null,
        beforeRank: b?.absoluteRank ?? null,
        afterRank: r.absoluteRank,
        rankDelta:
          r.absoluteRank !== null && b?.absoluteRank !== null && b?.absoluteRank !== undefined
            ? b.absoluteRank - r.absoluteRank
            : null,
      };
    })
    .filter((x) => (x.scoreDelta ?? 0) !== 0 || (x.rankDelta ?? 0) !== 0)
    .slice(0, 50);
  return { changes, totalAffected: changes.length };
}

export async function capturePlacementSnapshot(
  periodType: "DAILY" | "WEEKLY" | "MONTHLY" | "SEMESTER",
  actorId?: string
) {
  const bundle = await computeCohortBundle({});
  const snapshotDate = toIstDateStr(new Date());
  const policyId = bundle.policy.id;
  if (!policyId || policyId === "default-in-memory") {
    throw new ApiError("Policy record not initialized yet", 500);
  }

  let saved = 0;
  for (const r of bundle.rows) {
    await prisma.placementRankingSnapshot.upsert({
      where: {
        policyVersion_periodType_snapshotDate_scopeKey_registrationNumber: {
          policyVersion: bundle.policy.version,
          periodType,
          snapshotDate,
          scopeKey: "ALL",
          registrationNumber: r.registrationNumber,
        },
      },
      create: {
        policyId,
        policyVersion: bundle.policy.version,
        snapshotDate,
        periodType,
        scopeKey: "ALL",
        cohortSize: bundle.rows.length,
        studentMasterId: r.studentMasterId,
        registrationNumber: r.registrationNumber,
        subjectScores: r.subjects as any,
        mlRelativeRank: r.ml?.relativeRank ?? null,
        mlRelativeScore: r.ml?.relativeScore ?? null,
        cnsRelativeRank: r.cns?.relativeRank ?? null,
        cnsRelativeScore: r.cns?.relativeScore ?? null,
        absoluteRank: r.absoluteRank,
        absoluteScore: r.absoluteScore,
        absolutePercentile: r.absolutePercentile,
        consistencyScore: r.consistencyScore,
        consistencyRank: r.consistencyRank,
        efficiencyScore: r.efficiencyScore,
        efficiencyRank: r.efficiencyRank,
        frequencyScore: r.frequencyScore,
        frequencyRank: r.frequencyRank,
        readinessScore: r.readinessScore,
        readinessCategory: r.readinessCategory,
        evaluationCoveragePct: r.evaluationCoveragePct,
        isProvisional: r.isProvisional,
        uniqueProblemsSolved: r.uniqueProblemsSolved,
        firstAttemptAccuracy: r.firstAttemptAccuracy,
      },
      update: {
        cohortSize: bundle.rows.length,
        subjectScores: r.subjects as any,
        mlRelativeRank: r.ml?.relativeRank ?? null,
        mlRelativeScore: r.ml?.relativeScore ?? null,
        cnsRelativeRank: r.cns?.relativeRank ?? null,
        cnsRelativeScore: r.cns?.relativeScore ?? null,
        absoluteRank: r.absoluteRank,
        absoluteScore: r.absoluteScore,
        absolutePercentile: r.absolutePercentile,
        consistencyScore: r.consistencyScore,
        consistencyRank: r.consistencyRank,
        efficiencyScore: r.efficiencyScore,
        efficiencyRank: r.efficiencyRank,
        frequencyScore: r.frequencyScore,
        frequencyRank: r.frequencyRank,
        readinessScore: r.readinessScore,
        readinessCategory: r.readinessCategory,
        evaluationCoveragePct: r.evaluationCoveragePct,
        isProvisional: r.isProvisional,
        uniqueProblemsSolved: r.uniqueProblemsSolved,
        firstAttemptAccuracy: r.firstAttemptAccuracy,
      },
    });
    saved += 1;
  }

  if (actorId) {
    await prisma.placementRankingAudit.create({
      data: {
        policyId,
        action: "SNAPSHOT_CAPTURED",
        actorId,
        reason: `Captured ${periodType} snapshot (${saved} students) on ${snapshotDate}`,
      },
    });
  }

  await invalidateCachePrefix("placement:");
  return { snapshotDate, periodType, policyVersion: bundle.policy.version, saved };
}

export async function createOrUpdateTrainingPlan(
  payload: {
    registrationNumber: string;
    facultyMentorId?: string | null;
    trainingGroup?: string | null;
    recommendedProblems?: string[];
    weeklyTarget?: number;
    notes?: string;
    status?: string;
  },
  actor: { userId: string; role: string }
) {
  const regNo = payload.registrationNumber.trim().toUpperCase();
  const stu = await prisma.studentMaster.findUnique({ where: { registrationNumber: regNo }, select: { id: true } });
  const plan = await prisma.placementTrainingPlan.create({
    data: {
      studentMasterId: stu?.id || null,
      registrationNumber: regNo,
      facultyMentorId: payload.facultyMentorId || null,
      trainingGroup: payload.trainingGroup || null,
      recommendedProblems: payload.recommendedProblems || [],
      weeklyTarget: Math.max(1, Number(payload.weeklyTarget) || 3),
      notes: payload.notes || null,
      status: payload.status || "ACTIVE",
      createdBy: actor.userId,
    },
  });
  await prisma.placementRankingAudit.create({
    data: {
      action: "TRAINING_PLAN_UPDATED",
      actorId: actor.userId,
      actorRole: actor.role,
      reason: `Training plan created for ${regNo}`,
      newConfig: plan as any,
    },
  });
  return plan;
}

// ---------------------------------------------------------------------------
// Exports (CSV, ExcelJS, PDFKit with exact RGMCET Institutional Header)
// ---------------------------------------------------------------------------

function writeInstitutionalPdfHeader(doc: any, reportTitle: string) {
  doc.fillColor("#2D493B").font("Helvetica-Bold").fontSize(13).text(INSTITUTION_HEADER.college, { align: "center" });
  doc.fillColor("#4B5563").font("Helvetica").fontSize(9).text(INSTITUTION_HEADER.subtitle, { align: "center" });
  doc.fillColor("#2D493B").font("Helvetica-Bold").fontSize(10).text(INSTITUTION_HEADER.department, { align: "center" });
  doc.fillColor("#6B7280").font("Helvetica").fontSize(8.5).text(INSTITUTION_HEADER.platform, { align: "center" });
  doc.moveDown(0.5);
  doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).strokeColor("#2D493B").lineWidth(1).stroke();
  doc.moveDown(0.6);
  doc.fillColor("#2D493B").font("Helvetica-Bold").fontSize(12).text(reportTitle, { align: "center" });
  doc.fillColor("#6B7280").font("Helvetica").fontSize(8).text(`Generated: ${new Date().toLocaleString("en-IN", { timeZone: IST_TZ })} IST`, { align: "center" });
  doc.moveDown(0.8);
}

export async function exportPlacementReport(
  reportType: string,
  format: "csv" | "xlsx" | "pdf",
  filters: PlacementFilters,
  viewer: PlacementViewer
): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
  if (!isStaffRole(viewer.role)) {
    throw new ApiError("Unauthorized to export placement reports", 403);
  }
  const bundle = await computeCohortBundle(filters);
  let rows = await applyViewerScopeAndFilters(bundle, filters, viewer);
  rows = sortRows(rows, filters.sortBy || "absoluteRank", filters.sortDir);

  if (reportType === "training") {
    rows = rows.filter((r) => r.readinessCategory === "Additional Training Recommended" || r.recommendations.length > 0);
  }

  const columns = [
    { header: "Abs Rank", key: "absRank", width: 9 },
    { header: "Reg Number", key: "reg", width: 15 },
    { header: "Student Name", key: "name", width: 26 },
    { header: "ML Sec", key: "mlSec", width: 8 },
    { header: "ML Rank", key: "mlRank", width: 11 },
    { header: "CNS Sec", key: "cnsSec", width: 8 },
    { header: "CNS Rank", key: "cnsRank", width: 11 },
    { header: "Problems Solved", key: "solved", width: 14 },
    { header: "Rel Score", key: "relScore", width: 11 },
    { header: "Abs Score", key: "absScore", width: 11 },
    { header: "Consistency", key: "cons", width: 12 },
    { header: "Efficiency", key: "eff", width: 11 },
    { header: "Readiness", key: "readiness", width: 24 },
  ];

  const mapped = rows.map((r) => ({
    absRank: r.absoluteRank ?? "—",
    reg: r.registrationNumber,
    name: r.fullName,
    mlSec: r.ml?.section || "—",
    mlRank: r.ml?.relativeRank ? `${r.ml.relativeRank}/${r.ml.cohortSize}` : "—",
    cnsSec: r.cns?.section || "—",
    cnsRank: r.cns?.relativeRank ? `${r.cns.relativeRank}/${r.cns.cohortSize}` : "—",
    solved: r.uniqueProblemsSolved,
    relScore: r.relativeScoreAvg ?? "N/A",
    absScore: r.absoluteScore ?? "N/A",
    cons: r.consistencyScore !== null ? `${r.consistencyScore}%` : "N/A",
    eff: r.efficiencyScore !== null ? `${r.efficiencyScore}%` : "N/A",
    readiness: `${r.readinessCategory}${r.readinessScore !== null ? ` (${r.readinessScore})` : ""}`,
  }));

  const safeType = reportType.replace(/[^a-z0-9_-]/gi, "") || "combined";
  const filenameBase = `RGMCSE_Placement_${safeType}_${toIstDateStr(new Date())}`;

  if (format === "csv") {
    const esc = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      columns.map((c) => esc(c.header)).join(","),
      ...mapped.map((m) => columns.map((c) => esc((m as any)[c.key])).join(",")),
    ];
    return {
      buffer: Buffer.from(lines.join("\r\n"), "utf8"),
      contentType: "text/csv; charset=utf-8",
      filename: `${filenameBase}.csv`,
    };
  }

  if (format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Placement Leaderboard");
    ws.addRow([INSTITUTION_HEADER.college]);
    ws.addRow([INSTITUTION_HEADER.subtitle]);
    ws.addRow([INSTITUTION_HEADER.department]);
    ws.addRow([`${INSTITUTION_HEADER.platform} — ${safeType.toUpperCase()} REPORT (Policy v${bundle.policy.version})`]);
    ws.addRow([]);
    ws.addRow(columns.map((c) => c.header));
    for (const m of mapped) {
      ws.addRow(columns.map((c) => (m as any)[c.key]));
    }
    columns.forEach((c, idx) => {
      ws.getColumn(idx + 1).width = c.width;
    });
    const out = await wb.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(out),
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      filename: `${filenameBase}.xlsx`,
    };
  }

  // PDF (landscape A4)
  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    writeInstitutionalPdfHeader(doc, `Placement Leaderboard Report — ${safeType.toUpperCase()} (Policy v${bundle.policy.version})`);

    const startX = doc.page.margins.left;
    const widths = [42, 78, 145, 42, 54, 42, 54, 52, 52, 52, 54, 52, 120];
    let y = doc.y;
    const drawRow = (vals: any[], isHeader = false) => {
      if (y > doc.page.height - 45) {
        doc.addPage();
        y = doc.page.margins.top;
      }
      if (isHeader) {
        doc.rect(startX, y, widths.reduce((a, b) => a + b, 0), 18).fill("#2D493B");
        doc.fillColor("#F3EADB").font("Helvetica-Bold").fontSize(7.5);
      } else {
        doc.fillColor("#1F2937").font("Helvetica").fontSize(7);
      }
      let x = startX;
      vals.forEach((v, idx) => {
        doc.text(String(v ?? "—"), x + 3, y + 4, { width: widths[idx] - 6, ellipsis: true, lineBreak: false });
        x += widths[idx];
      });
      y += isHeader ? 18 : 15;
    };

    drawRow(columns.map((c) => c.header), true);
    for (const m of mapped.slice(0, 500)) {
      drawRow(columns.map((c) => (m as any)[c.key]));
    }
    doc.end();
  });

  return {
    buffer,
    contentType: "application/pdf",
    filename: `${filenameBase}.pdf`,
  };
}

export async function buildStudentPlacementPdf(regNo: string, viewer: PlacementViewer): Promise<{ buffer: Buffer; filename: string }> {
  const intel = await getStudentPlacementIntelligence(regNo, viewer);
  const s = intel.student;

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    writeInstitutionalPdfHeader(doc, "Individual Student Placement Performance Report");

    const line = (label: string, value: string) => {
      doc.fillColor("#4B5563").font("Helvetica-Bold").fontSize(9.5).text(`${label}: `, { continued: true });
      doc.fillColor("#111827").font("Helvetica").fontSize(9.5).text(value);
    };

    doc.fillColor("#2D493B").font("Helvetica-Bold").fontSize(11).text("1. Student Profile");
    doc.moveDown(0.3);
    line("Name", s.fullName);
    line("Registration Number", s.registrationNumber);
    line("Department / Cohort", `${s.department} • Year ${s.year} Sem ${s.semester} • AY ${s.academicYear}`);
    line("ML Laboratory", s.ml ? `Sec ${s.ml.section} (Grp ${s.ml.group}) — ${s.ml.facultyName}` : "Not Assigned");
    line("CNS Laboratory", s.cns ? `Sec ${s.cns.section} (Grp ${s.cns.group}) — ${s.cns.facultyName}` : "Not Assigned");
    doc.moveDown(0.8);

    doc.fillColor("#2D493B").font("Helvetica-Bold").fontSize(11).text("2. Ranking & Readiness Summary");
    doc.moveDown(0.3);
    line("Absolute Rank / Score", `${s.absoluteRank ? `#${s.absoluteRank}` : "Unranked"} • ${s.absoluteScore ?? "N/A"} (Percentile: ${s.absolutePercentile ?? "N/A"}%)`);
    line("ML Relative Rank / Score", s.ml ? `${s.ml.relativeRank ? `${s.ml.relativeRank}/${s.ml.cohortSize}` : "Unranked"} • ${s.ml.relativeScore ?? "N/A"}` : "Not Assigned");
    line("CNS Relative Rank / Score", s.cns ? `${s.cns.relativeRank ? `${s.cns.relativeRank}/${s.cns.cohortSize}` : "Unranked"} • ${s.cns.relativeScore ?? "N/A"}` : "Not Assigned");
    line("Placement Readiness", `${s.readinessCategory} (${s.readinessScore ?? "Evaluation Required"})`);
    line("Policy Version", `v${intel.policy.version} — ${intel.policy.label}`);
    doc.moveDown(0.8);

    doc.fillColor("#2D493B").font("Helvetica-Bold").fontSize(11).text("3. Coding & Efficiency Metrics");
    doc.moveDown(0.3);
    line("Unique Problems Solved", `${s.uniqueProblemsSolved} (Lab: ${s.labExperimentsSolved}, Practice: ${s.practiceProblemsSolved})`);
    line("Difficulty Breakdown", `Easy: ${s.difficultyCounts.easy} | Medium: ${s.difficultyCounts.medium} | Hard: ${s.difficultyCounts.hard}`);
    line("First Attempt Accuracy", s.firstAttemptAccuracy !== null ? `${s.firstAttemptAccuracy}%` : "N/A");
    line("Avg Active Solving Time", s.avgActiveSolvingMinutes !== null ? `${s.avgActiveSolvingMinutes} min` : "Not Available");
    line("Active Coding Days / Streaks", `${s.activeCodingDays} days • Current: ${s.dailyStreakCurrent}d • Longest: ${s.dailyStreakLongest}d`);
    line("External LeetCode (Display Only)", s.leetcode.linked ? `@${s.leetcode.username} — ${s.leetcode.totalSolved} solved (${s.leetcode.lastSyncStatus})` : "Not Linked");
    doc.moveDown(0.8);

    doc.fillColor("#2D493B").font("Helvetica-Bold").fontSize(11).text("4. Score Calculation & Transparency");
    doc.moveDown(0.3);
    line("Formula", s.scoreCalculation.formula);
    line("Policy Version / Source", `v${s.scoreCalculation.policyVersion} • ${s.scoreCalculation.dataSource}`);
    line("Last Calculated", s.scoreCalculation.lastCalculatedAt);
    line("Evaluation Coverage", `${s.evaluationCoveragePct}%`);
    line("Ranked Population (Absolute)", `${s.absoluteRankedPopulation} eligible ranked students`);
    if (s.readinessInsufficientReason) {
      line("Readiness Note", s.readinessInsufficientReason);
    }
    for (const c of s.scoreCalculation.absoluteComponents) {
      line(
        `  ${c.label}`,
        `value=${c.value ?? "N/A"}, cfgW=${c.configuredWeight}%, effW=${c.effectiveWeight ?? "—"}%, contrib=${c.contribution ?? "N/A"}`
      );
    }
    if (s.scoreCalculation.missingMetrics.length > 0) {
      line("Missing Metrics", s.scoreCalculation.missingMetrics.join(", "));
    }
    doc.moveDown(0.8);

    doc.fillColor("#2D493B").font("Helvetica-Bold").fontSize(11).text("5. Explainable Training Recommendations");
    doc.moveDown(0.3);
    if (s.recommendations.length === 0) {
      doc.fillColor("#374151").font("Helvetica").fontSize(9).text("No immediate skill gaps flagged from available evaluation data.");
    } else {
      for (const rec of s.recommendations) {
        doc.fillColor("#374151").font("Helvetica").fontSize(9).text(`• ${rec}`);
      }
    }

    doc.end();
  });

  return {
    buffer,
    filename: `RGMCSE_Placement_${s.registrationNumber}.pdf`,
  };
}

export async function isHodPolicyAllowed(role: string) {
  return isHodRole(role);
}
