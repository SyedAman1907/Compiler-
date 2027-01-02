import { Prisma, SubmissionStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { cacheAside, invalidateCachePrefix } from "../lib/cache";
import { ApiError } from "../middleware/error";

// =============================================================================
// TIMEZONE & CALENDAR CONSTANTS (Asia/Kolkata = UTC+05:30, no DST)
// =============================================================================
export const IST_OFFSET_MS = 330 * 60 * 1000;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const IST_TIMEZONE = "Asia/Kolkata";

export type ActivityView = "month" | "quarter" | "year";
export type ActivityScope = "ALL" | "LAB" | "PRACTICE" | "BATTLE" | "CONTEST";
export type ActivityCellStatus = "SOLVED" | "ATTEMPTED" | "NONE" | "FUTURE";

export interface ActivityHeatmapQuery {
  year?: number;
  month?: number; // 1..12
  view?: ActivityView;
  scope?: ActivityScope;
  subjectCode?: string;
  academicYear?: string;
}

export interface ActivityHeatmapDayEntry {
  date: string; // YYYY-MM-DD in Asia/Kolkata
  status: ActivityCellStatus;
  count: number; // genuine attempts (excludes QUEUED/PROCESSING/SYSTEM_ERROR)
  accepted: number;
  failed: number;
  uniqueSolved: number;
  points: number;
  languages: string[];
  contributions: number;
  contestsParticipated: number;
  contestsWon: number;
}

export interface ActivityMonthlySummary {
  month: number; // 1..12
  problemsSolved: number; // unique accepted problems/questions
  totalSubmissions: number; // all genuine submissions
  contributions: number; // unique approved questions contributed
  contestsParticipated: number; // unique non-cancelled contests attended/submitted
  contestsWon: number; // finalized 1st place contests
  activeDays: number; // unique IST dates with qualifying recorded activity
}

export interface ActivityHeatmapResult {
  year: number;
  month: number;
  view: ActivityView;
  scope: ActivityScope;
  subjectCode: string | null;
  timezone: "Asia/Kolkata";
  today: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  isLeapYear: boolean;
  // Summary metrics
  uniqueProblemsSolved: number;
  totalAvailableProblems: number;
  pointsEarned: number;
  currentStreak: number;
  longestStreak: number;
  activeDays: number; // days with >= 1 qualifying ACCEPTED submission
  attemptedDays: number; // days with >= 1 genuine submission (accepted or attempted)
  totalSubmissions: number;
  totalAccepted: number;
  totalFailed: number;
  acceptanceRate: number;
  maxDailyCount: number;
  availableYears: number[];
  availableSubjects: Array<{
    subjectCode: string;
    subjectName: string;
    section: string | null;
    group: string;
  }>;
  monthlySummaries: ActivityMonthlySummary[];
  days: ActivityHeatmapDayEntry[];
}

export interface ActivityDaySubmissionItem {
  submissionId: string;
  problemKey: string | null;
  title: string;
  language: string;
  status: string;
  points: number;
  passedTestCases: number;
  totalTestCases: number;
  submittedAt: string;
  submittedAtIst: string;
  scope: Exclude<ActivityScope, "ALL">;
  sourceLabel: string;
}

export interface ActivityDayDetailsResult {
  date: string;
  isFuture: boolean;
  status: ActivityCellStatus;
  scope: ActivityScope;
  subjectCode: string | null;
  timezone: "Asia/Kolkata";
  problemsAttempted: number;
  problemsSolved: number;
  acceptedCount: number;
  failedCount: number;
  pointsEarned: number;
  languages: string[];
  items: ActivityDaySubmissionItem[];
  problemSummary: Array<{
    problemKey: string;
    title: string;
    scope: Exclude<ActivityScope, "ALL">;
    sourceLabel: string;
    solved: boolean;
    attempts: number;
    bestPoints: number;
    languages: string[];
    latestSubmissionId: string;
    latestAtIst: string;
  }>;
}

const EXCLUDED_INFRA_STATUSES: SubmissionStatus[] = [
  SubmissionStatus.QUEUED,
  SubmissionStatus.PROCESSING,
  SubmissionStatus.SYSTEM_ERROR,
];

const EXCLUDED_INFRA_SET = new Set<string>(EXCLUDED_INFRA_STATUSES);

// =============================================================================
// PURE CALENDAR & STREAK HELPERS (exported for unit tests)
// =============================================================================

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month1Based: number): number {
  if (month1Based === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month1Based)) return 30;
  return 31;
}

/** YYYY-MM-DD of an instant (epoch ms) observed in Asia/Kolkata. */
export function istDayKey(tsMs: number): string {
  const d = new Date(tsMs + IST_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** UTC-midnight epoch ms representing the calendar date YYYY-MM-DD. */
export function dayKeyToUtcMs(dayKey: string): number {
  const [y, m, d] = dayKey.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Start (00:00:00.000 IST) and end (23:59:59.999 IST) as UTC Date objects. */
export function istDayBoundsUtc(dayKey: string): { start: Date; end: Date } {
  const utcMid = dayKeyToUtcMs(dayKey);
  return {
    start: new Date(utcMid - IST_OFFSET_MS),
    end: new Date(utcMid + MS_PER_DAY - IST_OFFSET_MS - 1),
  };
}

export function isValidDayKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (m < 1 || m > 12) return false;
  if (d < 1 || d > daysInMonth(y, m)) return false;
  return true;
}

export function computeCalendarRange(opts: {
  view: ActivityView;
  year: number;
  month: number;
}): { startKey: string; endKey: string; startMs: number; endMs: number } {
  const year = Math.max(2020, Math.min(2100, Math.trunc(opts.year)));
  const month = Math.max(1, Math.min(12, Math.trunc(opts.month)));

  let startKey: string;
  let endKey: string;

  if (opts.view === "month") {
    const mm = String(month).padStart(2, "0");
    startKey = `${year}-${mm}-01`;
    endKey = `${year}-${mm}-${String(daysInMonth(year, month)).padStart(2, "0")}`;
  } else if (opts.view === "quarter") {
    const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
    const qEndMonth = qStartMonth + 2;
    startKey = `${year}-${String(qStartMonth).padStart(2, "0")}-01`;
    endKey = `${year}-${String(qEndMonth).padStart(2, "0")}-${String(daysInMonth(year, qEndMonth)).padStart(2, "0")}`;
  } else {
    startKey = `${year}-01-01`;
    endKey = `${year}-12-31`;
  }

  return {
    startKey,
    endKey,
    startMs: dayKeyToUtcMs(startKey),
    endMs: dayKeyToUtcMs(endKey),
  };
}

/**
 * Computes current & longest streaks strictly from qualifying ACCEPTED day keys.
 * - Multiple accepted submissions on one day count as 1 qualifying day.
 * - Current streak survives if today has no accepted submission yet, as long as yesterday does.
 * - 1 qualifying day inside range yields longestStreak >= 1.
 */
export function computeStreaks(
  qualifyingDates: Iterable<string>,
  todayKey: string,
  rangeStartKey?: string,
  rangeEndKey?: string
): { currentStreak: number; longestStreak: number } {
  const dateSet = new Set<string>();
  for (const d of qualifyingDates) {
    if (d <= todayKey) dateSet.add(d);
  }

  const todayMs = dayKeyToUtcMs(todayKey);
  let currentStreak = 0;
  let cursor = dateSet.has(todayKey) ? todayMs : todayMs - MS_PER_DAY;
  while (dateSet.has(istDayKey(cursor))) {
    currentStreak += 1;
    cursor -= MS_PER_DAY;
  }

  // Longest streak inside the requested range (or across all provided dates).
  const sorted = Array.from(dateSet)
    .filter((d) => (!rangeStartKey || d >= rangeStartKey) && (!rangeEndKey || d <= rangeEndKey))
    .sort();

  let longestStreak = 0;
  let run = 0;
  let prevMs: number | null = null;
  for (const d of sorted) {
    const ms = dayKeyToUtcMs(d);
    if (prevMs !== null && ms - prevMs === MS_PER_DAY) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prevMs = ms;
  }

  return { currentStreak, longestStreak };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveLabAllocationFilterIds(subjectCode?: string | null): Promise<{
  ids: string[] | null;
  meta: Map<string, { subjectCode: string; subjectName: string }>;
}> {
  const cleanSub = subjectCode ? subjectCode.trim().toUpperCase() : "";
  if (!cleanSub) {
    return { ids: null, meta: new Map() };
  }
  const rows = await prisma.labAllocation.findMany({
    where: { subjectCode: { equals: cleanSub, mode: "insensitive" } },
    select: { id: true, subjectCode: true, subjectName: true },
  });
  const meta = new Map<string, { subjectCode: string; subjectName: string }>();
  const ids: string[] = [];
  for (const r of rows) {
    const idStr = String(r.id);
    meta.set(idStr, { subjectCode: r.subjectCode, subjectName: r.subjectName });
    // Guard against legacy non-UUID text IDs since Submission.labAllocationId is uuid
    if (UUID_REGEX.test(idStr)) ids.push(idStr);
  }
  return { ids, meta };
}

function buildScopeWhere(
  scope: ActivityScope,
  subjectCode?: string | null,
  matchingLabAllocationIds?: string[] | null
): Prisma.SubmissionWhereInput {
  const cleanSub = subjectCode ? subjectCode.trim().toUpperCase() : "";
  if (scope === "LAB") {
    if (cleanSub) {
      if (!matchingLabAllocationIds || matchingLabAllocationIds.length === 0) {
        return { id: "00000000-0000-0000-0000-000000000000" }; // guaranteed empty set
      }
      return {
        labAllocationId: { in: matchingLabAllocationIds },
      };
    }
    return { labAllocationId: { not: null } };
  }
  if (scope === "BATTLE") {
    return { battles: { some: {} } };
  }
  if (scope === "CONTEST") {
    return {
      contestId: { not: null },
      battles: { none: {} },
    };
  }
  if (scope === "PRACTICE") {
    return {
      labAllocationId: null,
      contestId: null,
      battles: { none: {} },
    };
  }
  // ALL (still respects optional subject filter if supplied)
  if (cleanSub) {
    if (!matchingLabAllocationIds || matchingLabAllocationIds.length === 0) {
      return { id: "00000000-0000-0000-0000-000000000000" };
    }
    return {
      labAllocationId: { in: matchingLabAllocationIds },
    };
  }
  return {};
}

function canonicalItemKey(sub: { problemId: string | null; questionId: string | null }): string | null {
  if (sub.problemId) return `p:${sub.problemId}`;
  if (sub.questionId) return `q:${sub.questionId}`;
  return null;
}

function submissionNumericPoints(sub: { obtainedMarks: Prisma.Decimal | number | null; score: number }): number {
  const marks = sub.obtainedMarks !== null && sub.obtainedMarks !== undefined ? Number(sub.obtainedMarks) : 0;
  if (Number.isFinite(marks) && marks > 0) return Math.round(marks * 100) / 100;
  if (Number.isFinite(sub.score) && sub.score > 0) return Math.round(sub.score);
  return 0;
}

function formatIstTimestamp(date: Date): string {
  return (
    date.toLocaleString("en-IN", {
      timeZone: IST_TIMEZONE,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }) + " IST"
  );
}

export async function invalidateStudentActivityCache(userId: string): Promise<void> {
  await invalidateCachePrefix(`student:${userId}:heatmap:`).catch(() => {});
}

// =============================================================================
// AUTHORIZATION HELPER FOR STUDENT / FACULTY / HOD ACCESS
// =============================================================================

async function resolveViewerFacultyIds(viewerUserId: string): Promise<string[]> {
  const actor = await prisma.user.findUnique({
    where: { id: viewerUserId },
    select: {
      email: true,
      registrationNumber: true,
      facultyProfile: { select: { employeeId: true } },
    },
  });
  if (!actor) return [];
  const or: Prisma.FacultyMasterWhereInput[] = [];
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

export async function resolveAuthorizedActivityUserId(
  identifier: string,
  viewerUserId: string,
  viewerRole: string
): Promise<string> {
  const clean = decodeURIComponent(identifier || "").trim();
  const role = String(viewerRole || "STUDENT").toUpperCase();

  if (!clean || clean.toLowerCase() === "me") {
    return viewerUserId;
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);
  const targetUser = await prisma.user.findFirst({
    where: isUuid
      ? { id: clean }
      : { registrationNumber: { equals: clean.toUpperCase(), mode: "insensitive" } },
    select: { id: true, registrationNumber: true, role: true },
  });

  if (!targetUser) {
    throw new ApiError("Student account not found", 404);
  }

  if (targetUser.id === viewerUserId) {
    return targetUser.id;
  }

  if (role === "STUDENT") {
    throw new ApiError("You are not authorized to view another student's activity calendar", 403);
  }

  if (role === "ADMIN" || role === "SUPER_ADMIN") {
    return targetUser.id;
  }

  if (role === "FACULTY") {
    if (!targetUser.registrationNumber) {
      throw new ApiError("You are not authorized to view this student's activity calendar", 403);
    }
    const facultyIds = await resolveViewerFacultyIds(viewerUserId);
    if (facultyIds.length === 0) {
      throw new ApiError("Faculty profile not linked to any active allocations", 403);
    }
    const master = await prisma.studentMaster.findUnique({
      where: { registrationNumber: targetUser.registrationNumber },
      select: { id: true },
    });
    if (!master) {
      throw new ApiError("Student allocation record not found", 404);
    }
    const assigned = await prisma.labAllocation.findFirst({
      where: {
        studentId: master.id,
        facultyId: { in: facultyIds },
        isActive: true,
      },
      select: { id: true },
    });
    if (!assigned) {
      throw new ApiError("You can only view coding activity for students allocated to you", 403);
    }
    return targetUser.id;
  }

  throw new ApiError("Forbidden", 403);
}

// =============================================================================
// AVAILABLE PROBLEMS COUNTER (never hardcoded; scoped accurately)
// =============================================================================

async function countAvailableProblemsForScope(
  userId: string,
  scope: ActivityScope,
  subjectCode: string | null,
  allocatedSubjects: Array<{ subjectCode: string }>
): Promise<number> {
  const allocatedCodes = Array.from(
    new Set(allocatedSubjects.map((s) => s.subjectCode.toUpperCase()).filter(Boolean))
  );
  const filteredCodes = subjectCode
    ? allocatedCodes.filter((c) => c === subjectCode.toUpperCase())
    : allocatedCodes;

  const countPractice = () =>
    prisma.problem.count({
      where: { isPublished: true, deletedAt: null },
    });

  const countLab = async () => {
    if (filteredCodes.length === 0) return 0;
    const rows = await prisma.labQuestion.findMany({
      where: {
        labSchedule: {
          subject: { code: { in: filteredCodes, mode: "insensitive" } },
        },
        question: { isPublished: true },
      },
      select: { questionId: true },
      distinct: ["questionId"],
    });
    return rows.length;
  };

  const countBattle = async () => {
    const rows = await prisma.battleQuestion.findMany({
      where: {
        battle: { participants: { some: { userId } } },
      },
      select: { questionId: true },
      distinct: ["questionId"],
    });
    return rows.length;
  };

  const countContest = async () => {
    const [cp, cq] = await Promise.all([
      prisma.contestProblem.findMany({
        where: { contest: { registrations: { some: { userId } } } },
        select: { problemId: true },
        distinct: ["problemId"],
      }),
      prisma.contestQuestion.findMany({
        where: { contest: { registrations: { some: { userId } } } },
        select: { questionId: true },
        distinct: ["questionId"],
      }),
    ]);
    return cp.length + cq.length;
  };

  try {
    if (scope === "PRACTICE") return await countPractice();
    if (scope === "LAB") return await countLab();
    if (scope === "BATTLE") return await countBattle();
    if (scope === "CONTEST") return await countContest();
    const [p, l] = await Promise.all([countPractice(), countLab()]);
    return p + l;
  } catch {
    return 0;
  }
}

// =============================================================================
// MAIN CALENDAR ACTIVITY HEATMAP SERVICE
// =============================================================================

export async function getActivityHeatmap(
  userId: string,
  rawQuery: ActivityHeatmapQuery = {}
): Promise<ActivityHeatmapResult> {
  const todayKey = istDayKey(Date.now());
  const currentYear = Number(todayKey.slice(0, 4));
  const currentMonth = Number(todayKey.slice(5, 7));

  const view: ActivityView =
    rawQuery.view === "month" || rawQuery.view === "quarter" || rawQuery.view === "year"
      ? rawQuery.view
      : "year";

  const year =
    rawQuery.year && Number.isFinite(rawQuery.year)
      ? Math.max(2020, Math.min(2100, Math.trunc(rawQuery.year)))
      : currentYear;

  const month =
    rawQuery.month && Number.isFinite(rawQuery.month)
      ? Math.max(1, Math.min(12, Math.trunc(rawQuery.month)))
      : currentMonth;

  const rawScope = String(rawQuery.scope || "ALL").toUpperCase();
  const scope: ActivityScope =
    rawScope === "LAB" ||
    rawScope === "PRACTICE" ||
    rawScope === "BATTLE" ||
    rawScope === "CONTEST"
      ? rawScope
      : "ALL";

  const subjectCode = rawQuery.subjectCode
    ? rawQuery.subjectCode.trim().toUpperCase() || null
    : null;

  const cacheKey = `student:${userId}:heatmap:${view}:${year}:${month}:${scope}:${subjectCode || "ALL"}`;
  return cacheAside(cacheKey, 30, () =>
    computeActivityHeatmap(userId, { view, year, month, scope, subjectCode, todayKey, currentYear })
  );
}

async function computeActivityHeatmap(
  userId: string,
  params: {
    view: ActivityView;
    year: number;
    month: number;
    scope: ActivityScope;
    subjectCode: string | null;
    todayKey: string;
    currentYear: number;
  }
): Promise<ActivityHeatmapResult> {
  const { view, year, month, scope, subjectCode, todayKey, currentYear } = params;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, registrationNumber: true },
  });
  if (!user) throw new ApiError("User not found", 404);

  // Student's active lab allocations for dynamic subject filters
  let availableSubjects: ActivityHeatmapResult["availableSubjects"] = [];
  if (user.registrationNumber) {
    const master = await prisma.studentMaster.findUnique({
      where: { registrationNumber: user.registrationNumber },
      select: {
        allocations: {
          where: { isActive: true },
          select: {
            subjectCode: true,
            subjectName: true,
            section: true,
            group: true,
          },
          orderBy: { subjectCode: "asc" },
        },
      },
    });
    availableSubjects = (master?.allocations || []).map((a) => ({
      subjectCode: a.subjectCode,
      subjectName: a.subjectName,
      section: a.section,
      group: String(a.group),
    }));
  }

  const { startKey, endKey, startMs, endMs } = computeCalendarRange({ view, year, month });
  const rangeStartUtc = istDayBoundsUtc(startKey).start;
  const rangeEndUtc = istDayBoundsUtc(endKey).end;
  const { ids: matchingLabIds } = await resolveLabAllocationFilterIds(subjectCode);
  const scopeWhere = buildScopeWhere(scope, subjectCode, matchingLabIds);

  const [
    submissions,
    acceptedHistoryRows,
    firstSubmission,
    totalAvailableProblems,
    approvedQuestions,
    contestRegs,
    leaderboardEntries,
  ] = await Promise.all([
    prisma.submission.findMany({
      where: {
        userId,
        submittedAt: { gte: rangeStartUtc, lte: rangeEndUtc },
        status: { notIn: EXCLUDED_INFRA_STATUSES },
        ...scopeWhere,
      },
      select: {
        submittedAt: true,
        status: true,
        problemId: true,
        questionId: true,
        language: true,
        obtainedMarks: true,
        score: true,
      },
      orderBy: { submittedAt: "asc" },
    }),
    // Lightweight fetch of ACCEPTED timestamps for accurate cross-year currentStreak
    prisma.submission.findMany({
      where: {
        userId,
        status: SubmissionStatus.ACCEPTED,
        submittedAt: { lte: istDayBoundsUtc(todayKey).end },
        ...scopeWhere,
      },
      select: { submittedAt: true },
    }),
    // Earliest genuine submission year to build accurate year selector
    prisma.submission.findFirst({
      where: { userId, status: { notIn: EXCLUDED_INFRA_STATUSES } },
      select: { submittedAt: true },
      orderBy: { submittedAt: "asc" },
    }),
    countAvailableProblemsForScope(userId, scope, subjectCode, availableSubjects),
    // Approved student contributions in this range (single indexed query)
    prisma.question
      .findMany({
        where: {
          createdBy: userId,
          isApproved: true,
          updatedAt: { gte: rangeStartUtc, lte: rangeEndUtc },
        },
        select: { id: true, createdAt: true, updatedAt: true },
      })
      .catch(() => [] as Array<{ id: string; createdAt: Date; updatedAt: Date }>),
    // Real contest participation (exclude CANCELLED contests)
    prisma.contestRegistration
      .findMany({
        where: {
          userId,
          contest: {
            status: { not: "CANCELLED" },
            deletedAt: null,
          },
        },
        select: {
          contestId: true,
          isAttended: true,
          problemsSolved: true,
          score: true,
          rank: true,
          registeredAt: true,
          contest: {
            select: {
              status: true,
              contestStartAt: true,
              contestEndAt: true,
            },
          },
        },
      })
      .catch(() => [] as Array<any>),
    // Finalized leaderboard ranks for accurate 1st-place contest wins
    prisma.leaderboardEntry
      .findMany({
        where: {
          userId,
          contest: {
            status: { in: ["COMPLETED", "RESULTS_PUBLISHED"] },
            deletedAt: null,
          },
        },
        select: {
          contestId: true,
          rank: true,
          submissionCount: true,
          calculatedAt: true,
          contest: { select: { contestStartAt: true, contestEndAt: true } },
        },
      })
      .catch(() => [] as Array<any>),
  ]);

  const earliestYear = firstSubmission
    ? Math.min(currentYear, Number(istDayKey(firstSubmission.submittedAt.getTime()).slice(0, 4)))
    : currentYear;
  const availableYears: number[] = [];
  for (let y = Math.min(earliestYear, currentYear - 1); y <= currentYear; y++) {
    availableYears.push(y);
  }

  // Per-day aggregation and deduplicated problem/points tracking
  type DayBucket = {
    count: number;
    accepted: number;
    failed: number;
    solvedKeys: Set<string>;
    languages: Set<string>;
    points: number;
  };
  const perDay = new Map<string, DayBucket>();
  const globalSolvedKeys = new Set<string>();
  const bestPointsByItem = new Map<string, number>();
  const firstSolvedDayByItem = new Map<string, string>();
  let totalAccepted = 0;
  let totalFailed = 0;

  for (const sub of submissions) {
    if (EXCLUDED_INFRA_SET.has(String(sub.status))) continue;
    const key = istDayKey(sub.submittedAt.getTime());
    if (key > todayKey) continue; // safety guard against future clock skew

    let bucket = perDay.get(key);
    if (!bucket) {
      bucket = {
        count: 0,
        accepted: 0,
        failed: 0,
        solvedKeys: new Set<string>(),
        languages: new Set<string>(),
        points: 0,
      };
      perDay.set(key, bucket);
    }

    bucket.count += 1;
    bucket.languages.add(String(sub.language));

    if (sub.status === SubmissionStatus.ACCEPTED) {
      bucket.accepted += 1;
      totalAccepted += 1;
      const itemKey = canonicalItemKey(sub);
      if (itemKey) {
        bucket.solvedKeys.add(itemKey);
        globalSolvedKeys.add(itemKey);
        const pts = submissionNumericPoints(sub);
        const prevBest = bestPointsByItem.get(itemKey) ?? 0;
        if (!firstSolvedDayByItem.has(itemKey)) {
          firstSolvedDayByItem.set(itemKey, key);
        }
        if (pts > prevBest) {
          // Attribute incremental points to the day the student first solved it
          const awardDay = firstSolvedDayByItem.get(itemKey)!;
          const targetBucket = perDay.get(awardDay);
          if (targetBucket) {
            targetBucket.points = Math.round((targetBucket.points + (pts - prevBest)) * 100) / 100;
          }
          bestPointsByItem.set(itemKey, pts);
        }
      }
    } else {
      bucket.failed += 1;
      totalFailed += 1;
    }
  }

  let pointsEarned = 0;
  bestPointsByItem.forEach((v) => {
    pointsEarned += v;
  });
  pointsEarned = Math.round(pointsEarned * 100) / 100;

  // Bucket approved contributions & contest participation/wins by IST day & month
  const contribPerDay = new Map<string, Set<string>>();
  const contribPerMonth = new Map<number, Set<string>>();
  for (const q of approvedQuestions) {
    const dt = q.updatedAt || q.createdAt;
    const key = istDayKey(dt.getTime());
    if (key < startKey || key > endKey || key > todayKey) continue;
    const m = Number(key.slice(5, 7));
    if (!contribPerDay.has(key)) contribPerDay.set(key, new Set());
    contribPerDay.get(key)!.add(q.id);
    if (!contribPerMonth.has(m)) contribPerMonth.set(m, new Set());
    contribPerMonth.get(m)!.add(q.id);
  }

  const lbByContest = new Map<string, any>();
  for (const lb of leaderboardEntries) lbByContest.set(lb.contestId, lb);

  const contestsPartPerDay = new Map<string, Set<string>>();
  const contestsPartPerMonth = new Map<number, Set<string>>();
  const contestsWonPerDay = new Map<string, Set<string>>();
  const contestsWonPerMonth = new Map<number, Set<string>>();

  const markContestEvent = (
    contestId: string,
    eventDate: Date | null | undefined,
    isWin: boolean
  ) => {
    if (!eventDate) return;
    const key = istDayKey(eventDate.getTime());
    if (key < startKey || key > endKey || key > todayKey) return;
    const m = Number(key.slice(5, 7));
    if (!contestsPartPerDay.has(key)) contestsPartPerDay.set(key, new Set());
    contestsPartPerDay.get(key)!.add(contestId);
    if (!contestsPartPerMonth.has(m)) contestsPartPerMonth.set(m, new Set());
    contestsPartPerMonth.get(m)!.add(contestId);
    if (isWin) {
      if (!contestsWonPerDay.has(key)) contestsWonPerDay.set(key, new Set());
      contestsWonPerDay.get(key)!.add(contestId);
      if (!contestsWonPerMonth.has(m)) contestsWonPerMonth.set(m, new Set());
      contestsWonPerMonth.get(m)!.add(contestId);
    }
  };

  for (const reg of contestRegs) {
    const lb = lbByContest.get(reg.contestId);
    const participated =
      Boolean(reg.isAttended) ||
      Number(reg.problemsSolved || 0) > 0 ||
      Number(reg.score || 0) > 0 ||
      Number(lb?.submissionCount || 0) > 0;
    if (!participated) continue;
    const isFinalized =
      reg.contest?.status === "COMPLETED" || reg.contest?.status === "RESULTS_PUBLISHED";
    const finalizedRank = lb?.rank ?? (isFinalized ? reg.rank : null);
    const isWin = isFinalized && finalizedRank === 1;
    const eventDate = reg.contest?.contestStartAt || reg.contest?.contestEndAt || reg.registeredAt;
    markContestEvent(reg.contestId, eventDate, isWin);
  }

  // Track unique solved problems & active days per calendar month
  const monthlySolvedSets = new Map<number, Set<string>>();
  const monthlySubs = new Map<number, number>();
  const monthlyActiveDays = new Map<number, Set<string>>();
  for (let m = 1; m <= 12; m++) {
    monthlySolvedSets.set(m, new Set());
    monthlySubs.set(m, 0);
    monthlyActiveDays.set(m, new Set());
  }
  for (const sub of submissions) {
    if (EXCLUDED_INFRA_SET.has(String(sub.status))) continue;
    const key = istDayKey(sub.submittedAt.getTime());
    if (key > todayKey) continue;
    const m = Number(key.slice(5, 7));
    monthlySubs.set(m, (monthlySubs.get(m) || 0) + 1);
    monthlyActiveDays.get(m)!.add(key);
    if (sub.status === SubmissionStatus.ACCEPTED) {
      const ik = canonicalItemKey(sub);
      if (ik) monthlySolvedSets.get(m)!.add(ik);
    }
  }

  // Build dense calendar day array
  const days: ActivityHeatmapDayEntry[] = [];
  const acceptedDatesInRange: string[] = [];
  let attemptedDays = 0;
  let maxDailyCount = 0;

  for (let ms = startMs; ms <= endMs; ms += MS_PER_DAY) {
    const date = istDayKey(ms);
    if (date > todayKey) {
      days.push({
        date,
        status: "FUTURE",
        count: 0,
        accepted: 0,
        failed: 0,
        uniqueSolved: 0,
        points: 0,
        languages: [],
        contributions: 0,
        contestsParticipated: 0,
        contestsWon: 0,
      });
      continue;
    }

    const bucket = perDay.get(date);
    const count = bucket?.count ?? 0;
    const accepted = bucket?.accepted ?? 0;
    const failed = bucket?.failed ?? 0;
    const contributions = contribPerDay.get(date)?.size ?? 0;
    const contestsParticipated = contestsPartPerDay.get(date)?.size ?? 0;
    const contestsWon = contestsWonPerDay.get(date)?.size ?? 0;
    const m = Number(date.slice(5, 7));
    if (count > 0 || contributions > 0 || contestsParticipated > 0) {
      monthlyActiveDays.get(m)!.add(date);
    }
    const status: ActivityCellStatus =
      accepted > 0 ? "SOLVED" : count > 0 ? "ATTEMPTED" : "NONE";

    if (accepted > 0) acceptedDatesInRange.push(date);
    if (count > 0) attemptedDays += 1;
    if (count > maxDailyCount) maxDailyCount = count;

    days.push({
      date,
      status,
      count,
      accepted,
      failed,
      uniqueSolved: bucket?.solvedKeys.size ?? 0,
      points: bucket?.points ?? 0,
      languages: bucket ? Array.from(bucket.languages).sort() : [],
      contributions,
      contestsParticipated,
      contestsWon,
    });
  }

  const monthlySummaries: ActivityMonthlySummary[] = [];
  for (let m = 1; m <= 12; m++) {
    monthlySummaries.push({
      month: m,
      problemsSolved: monthlySolvedSets.get(m)?.size ?? 0,
      totalSubmissions: monthlySubs.get(m) ?? 0,
      contributions: contribPerMonth.get(m)?.size ?? 0,
      contestsParticipated: contestsPartPerMonth.get(m)?.size ?? 0,
      contestsWon: contestsWonPerMonth.get(m)?.size ?? 0,
      activeDays: monthlyActiveDays.get(m)?.size ?? 0,
    });
  }

  // Qualifying accepted days across full student history for cross-year currentStreak
  const allAcceptedDayKeys = new Set<string>();
  for (const row of acceptedHistoryRows) {
    allAcceptedDayKeys.add(istDayKey(row.submittedAt.getTime()));
  }

  const { currentStreak } = computeStreaks(allAcceptedDayKeys, todayKey);
  const { longestStreak } = computeStreaks(acceptedDatesInRange, todayKey, startKey, endKey);

  const totalSubmissions = totalAccepted + totalFailed;
  const acceptanceRate =
    totalSubmissions > 0 ? Math.round((totalAccepted / totalSubmissions) * 1000) / 10 : 0;

  return {
    year,
    month,
    view,
    scope,
    subjectCode,
    timezone: IST_TIMEZONE,
    today: todayKey,
    startDate: startKey,
    endDate: endKey,
    totalDays: days.length,
    isLeapYear: isLeapYear(year),
    uniqueProblemsSolved: globalSolvedKeys.size,
    totalAvailableProblems,
    pointsEarned,
    currentStreak,
    longestStreak,
    activeDays: acceptedDatesInRange.length,
    attemptedDays,
    totalSubmissions,
    totalAccepted,
    totalFailed,
    acceptanceRate,
    maxDailyCount,
    availableYears,
    availableSubjects,
    monthlySummaries,
    days,
  };
}

// =============================================================================
// DATE-WISE DRILL-DOWN DETAILS (NO hidden test cases or reference solutions)
// =============================================================================

export async function getActivityDayDetails(
  userId: string,
  dateStr: string,
  rawQuery: { scope?: ActivityScope; subjectCode?: string } = {}
): Promise<ActivityDayDetailsResult> {
  const cleanDate = String(dateStr || "").trim();
  if (!isValidDayKey(cleanDate)) {
    throw new ApiError("Invalid date format. Expected YYYY-MM-DD", 400);
  }

  const rawScope = String(rawQuery.scope || "ALL").toUpperCase();
  const scope: ActivityScope =
    rawScope === "LAB" ||
    rawScope === "PRACTICE" ||
    rawScope === "BATTLE" ||
    rawScope === "CONTEST"
      ? rawScope
      : "ALL";
  const subjectCode = rawQuery.subjectCode
    ? rawQuery.subjectCode.trim().toUpperCase() || null
    : null;

  const todayKey = istDayKey(Date.now());
  if (cleanDate > todayKey) {
    return {
      date: cleanDate,
      isFuture: true,
      status: "FUTURE",
      scope,
      subjectCode,
      timezone: IST_TIMEZONE,
      problemsAttempted: 0,
      problemsSolved: 0,
      acceptedCount: 0,
      failedCount: 0,
      pointsEarned: 0,
      languages: [],
      items: [],
      problemSummary: [],
    };
  }

  const { start, end } = istDayBoundsUtc(cleanDate);
  const { ids: matchingLabIds } = await resolveLabAllocationFilterIds(subjectCode);
  const scopeWhere = buildScopeWhere(scope, subjectCode, matchingLabIds);

  const submissions = await prisma.submission.findMany({
    where: {
      userId,
      submittedAt: { gte: start, lte: end },
      status: { notIn: EXCLUDED_INFRA_STATUSES },
      ...scopeWhere,
    },
    select: {
      id: true,
      problemId: true,
      questionId: true,
      contestId: true,
      labAllocationId: true,
      language: true,
      status: true,
      score: true,
      obtainedMarks: true,
      passedTestCases: true,
      totalTestCases: true,
      submittedAt: true,
      problem: { select: { title: true } },
      question: { select: { title: true } },
      contest: { select: { title: true } },
      battles: { select: { id: true, type: true }, take: 1 },
    },
    orderBy: { submittedAt: "desc" },
    take: 200,
  });

  // Resolve LabAllocation metadata separately (avoids live text = uuid join mismatch)
  const labAllocIds = Array.from(
    new Set(submissions.map((s) => s.labAllocationId).filter((v): v is string => Boolean(v)))
  );
  const labAllocMeta = new Map<string, { subjectCode: string; subjectName: string }>();
  if (labAllocIds.length > 0) {
    const allocRows = await prisma.labAllocation.findMany({
      where: { id: { in: labAllocIds } },
      select: { id: true, subjectCode: true, subjectName: true },
    });
    for (const row of allocRows) {
      labAllocMeta.set(String(row.id), {
        subjectCode: row.subjectCode,
        subjectName: row.subjectName,
      });
    }
  }

  const items: ActivityDaySubmissionItem[] = [];
  const langs = new Set<string>();
  const attemptedKeys = new Set<string>();
  const solvedKeys = new Set<string>();
  const bestPointsMap = new Map<string, number>();
  let acceptedCount = 0;
  let failedCount = 0;

  type ProbAgg = {
    problemKey: string;
    title: string;
    scope: Exclude<ActivityScope, "ALL">;
    sourceLabel: string;
    solved: boolean;
    attempts: number;
    bestPoints: number;
    languages: Set<string>;
    latestSubmissionId: string;
    latestAtIst: string;
  };
  const probMap = new Map<string, ProbAgg>();

  for (const sub of submissions) {
    const isBattle = sub.battles.length > 0;
    const itemScope: Exclude<ActivityScope, "ALL"> = isBattle
      ? "BATTLE"
      : sub.contestId
      ? "CONTEST"
      : sub.labAllocationId
      ? "LAB"
      : "PRACTICE";

    const sourceLabel =
      itemScope === "BATTLE"
        ? `Coding Battle (${String(sub.battles[0]?.type || "VS").replace("DUEL_", "").replace("TEAM_", "")})`
        : itemScope === "CONTEST"
        ? sub.contest?.title || "Coding Contest"
        : itemScope === "LAB"
        ? `${(sub.labAllocationId && labAllocMeta.get(sub.labAllocationId)?.subjectCode) || "LAB"} Lab`
        : "Practice Problem";

    const title = sub.problem?.title || sub.question?.title || "Coding Problem";
    const key = canonicalItemKey(sub) || `sub:${sub.id}`;
    const lang = String(sub.language);
    const pts = sub.status === SubmissionStatus.ACCEPTED ? submissionNumericPoints(sub) : 0;
    const atIst = formatIstTimestamp(sub.submittedAt);

    langs.add(lang);
    attemptedKeys.add(key);

    if (sub.status === SubmissionStatus.ACCEPTED) {
      acceptedCount += 1;
      solvedKeys.add(key);
      if (pts > (bestPointsMap.get(key) ?? 0)) {
        bestPointsMap.set(key, pts);
      }
    } else {
      failedCount += 1;
    }

    items.push({
      submissionId: sub.id,
      problemKey: canonicalItemKey(sub),
      title,
      language: lang,
      status: String(sub.status),
      points: pts,
      passedTestCases: sub.passedTestCases,
      totalTestCases: sub.totalTestCases,
      submittedAt: sub.submittedAt.toISOString(),
      submittedAtIst: atIst,
      scope: itemScope,
      sourceLabel,
    });

    let agg = probMap.get(key);
    if (!agg) {
      agg = {
        problemKey: key,
        title,
        scope: itemScope,
        sourceLabel,
        solved: false,
        attempts: 0,
        bestPoints: 0,
        languages: new Set<string>(),
        latestSubmissionId: sub.id,
        latestAtIst: atIst,
      };
      probMap.set(key, agg);
    }
    agg.attempts += 1;
    agg.languages.add(lang);
    if (sub.status === SubmissionStatus.ACCEPTED) {
      agg.solved = true;
      if (pts > agg.bestPoints) agg.bestPoints = pts;
    }
  }

  let pointsEarned = 0;
  bestPointsMap.forEach((p) => {
    pointsEarned += p;
  });
  pointsEarned = Math.round(pointsEarned * 100) / 100;

  const status: ActivityCellStatus =
    acceptedCount > 0 ? "SOLVED" : items.length > 0 ? "ATTEMPTED" : "NONE";

  return {
    date: cleanDate,
    isFuture: false,
    status,
    scope,
    subjectCode,
    timezone: IST_TIMEZONE,
    problemsAttempted: attemptedKeys.size,
    problemsSolved: solvedKeys.size,
    acceptedCount,
    failedCount,
    pointsEarned,
    languages: Array.from(langs).sort(),
    items,
    problemSummary: Array.from(probMap.values()).map((p) => ({
      ...p,
      languages: Array.from(p.languages).sort(),
    })),
  };
}
