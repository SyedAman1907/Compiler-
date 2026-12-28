import crypto from "crypto";
import { Queue, Worker } from "bullmq";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { logger } from "../lib/logger";
import { createQueue, getRedisUrl } from "../queues/connection";
import { cacheAside, invalidateCachePrefix } from "../lib/cache";

export interface LeetCodeScoringConfig {
  easy: number;
  medium: number;
  hard: number;
}

const DEFAULT_SCORING: LeetCodeScoringConfig = { easy: 1, medium: 3, hard: 5 };
const LEETCODE_SYNC_QUEUE = "leetcode-profile-sync";
const inFlightSyncs = new Map<string, Promise<any>>();

let syncQueue: Queue | null = null;
let syncWorker: Worker | null = null;

const BLOCKED_LEETCODE_PATHS = new Set([
  "problems",
  "problemset",
  "contest",
  "contests",
  "explore",
  "discuss",
  "studyplan",
  "tag",
  "submissions",
  "settings",
  "profile",
  "company",
  "interview",
  "assessment",
  "accounts",
  "login",
  "signup",
  "subscribe",
  "store",
  "graphql",
  "api",
]);

export function parseLeetCodeUsername(input: string): { username: string; profileUrl: string } {
  const raw = (input || "").trim();
  if (!raw) throw new ApiError("LeetCode username or profile URL is required", 400);

  // Reject dangerous schemes or unrelated domains immediately
  if (/^(javascript|data|vbscript|file):/i.test(raw)) {
    throw new ApiError("Invalid URL scheme. Enter a valid LeetCode profile URL.", 400);
  }
  if (/linkedin\.com|github\.com|codeforces\.com|codechef\.com|hackerrank\.com/i.test(raw)) {
    throw new ApiError("Please provide a LeetCode profile URL (e.g. https://leetcode.com/u/username/), not another platform.", 400);
  }

  let username = raw;
  const looksLikeUrl =
    /^https?:\/\//i.test(raw) || raw.includes("leetcode.com") || raw.includes("://") || raw.includes("/");

  if (looksLikeUrl) {
    let urlStr = raw;
    if (!/^https?:\/\//i.test(urlStr)) urlStr = `https://${urlStr}`;
    let parsed: URL;
    try {
      parsed = new URL(urlStr);
    } catch {
      throw new ApiError("Invalid LeetCode profile URL format.", 400);
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new ApiError("Only HTTP/HTTPS LeetCode profile URLs are allowed.", 400);
    }
    if (!/^(www\.)?leetcode\.com$/i.test(parsed.hostname)) {
      throw new ApiError("URL must be a valid leetcode.com profile URL (e.g. https://leetcode.com/u/username/).", 400);
    }
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length === 0) {
      throw new ApiError("LeetCode URL must include a username (e.g. https://leetcode.com/u/username/).", 400);
    }
    const first = parts[0].toLowerCase();
    if (BLOCKED_LEETCODE_PATHS.has(first)) {
      throw new ApiError(
        `Please enter your LeetCode user profile URL (https://leetcode.com/u/username/), not a /${first}/ link.`,
        400
      );
    }
    if (first === "u") {
      if (!parts[1] || parts.length > 2) {
        throw new ApiError("Invalid LeetCode profile URL format. Expected https://leetcode.com/u/username/.", 400);
      }
      username = parts[1];
    } else if (parts.length === 1) {
      username = parts[0];
    } else {
      throw new ApiError("Invalid LeetCode profile URL format. Expected https://leetcode.com/u/username/.", 400);
    }
  }

  username = username.replace(/^@/, "").trim();
  if (BLOCKED_LEETCODE_PATHS.has(username.toLowerCase())) {
    throw new ApiError("Invalid LeetCode username.", 400);
  }
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(username)) {
    throw new ApiError("Invalid LeetCode username format (2-40 letters, numbers, _ or -).", 400);
  }
  return {
    username,
    profileUrl: `https://leetcode.com/u/${username}/`,
  };
}

export async function validateAndFetchPublicLeetCodeProfile(
  usernameOrUrl: string,
  excludeUserId?: string
): Promise<{
  username: string;
  profileUrl: string;
  exists: boolean;
  easySolved: number;
  mediumSolved: number;
  hardSolved: number;
  totalSolved: number;
  contestRating: number | null;
  contestsAttended: number;
  globalRanking: number | null;
  syncedAt: string;
}> {
  const { username, profileUrl } = parseLeetCodeUsername(usernameOrUrl);

  // Check uniqueness against other students before hitting external API
  let excludeStudentProfileId: string | undefined;
  if (excludeUserId) {
    const sp = await prisma.studentProfile.findUnique({
      where: { userId: excludeUserId },
      select: { id: true },
    });
    excludeStudentProfileId = sp?.id;
  }
  const existingOwner = await prisma.codingProfile.findFirst({
    where: {
      leetcodeUsername: { equals: username, mode: "insensitive" },
      ...(excludeStudentProfileId ? { studentId: { not: excludeStudentProfileId } } : {}),
    },
    select: { id: true },
  });
  if (existingOwner) {
    throw new ApiError("This LeetCode profile is already claimed by another student account.", 409);
  }

  // Strictly call trusted leetcode.com GraphQL endpoint (SSRF-safe)
  const stats = await fetchPublicLeetCodeStats(username);
  if (stats.rateLimited || stats.blocked || stats.error) {
    if (!stats.exists) {
      throw new ApiError(`LeetCode profile '${username}' does not exist. Please check your username.`, 404);
    }
    throw new ApiError(
      stats.rateLimited
        ? "LeetCode is temporarily rate limited. Please wait a moment and retry."
        : "LeetCode verification service is temporarily unavailable. Please retry in a moment.",
      503
    );
  }

  return {
    username,
    profileUrl,
    exists: true,
    easySolved: stats.easySolved ?? 0,
    mediumSolved: stats.mediumSolved ?? 0,
    hardSolved: stats.hardSolved ?? 0,
    totalSolved: stats.totalSolved ?? 0,
    contestRating: stats.contestRating ?? null,
    contestsAttended: stats.contestsAttended ?? 0,
    globalRanking: stats.globalRanking ?? null,
    syncedAt: new Date().toISOString(),
  };
}

export async function getLeetCodeScoringConfig(): Promise<LeetCodeScoringConfig> {
  const row = await prisma.platformSettings.findUnique({ where: { key: "leetcode_scoring" } });
  const val = (row?.value as any) || {};
  return {
    easy: Number(val.easy) > 0 ? Number(val.easy) : DEFAULT_SCORING.easy,
    medium: Number(val.medium) > 0 ? Number(val.medium) : DEFAULT_SCORING.medium,
    hard: Number(val.hard) > 0 ? Number(val.hard) : DEFAULT_SCORING.hard,
  };
}

export async function updateLeetCodeScoringConfig(
  actorUserId: string,
  config: Partial<LeetCodeScoringConfig>
): Promise<LeetCodeScoringConfig> {
  const next: LeetCodeScoringConfig = {
    easy: Math.max(1, Math.min(20, Math.round(Number(config.easy) || DEFAULT_SCORING.easy))),
    medium: Math.max(1, Math.min(20, Math.round(Number(config.medium) || DEFAULT_SCORING.medium))),
    hard: Math.max(1, Math.min(30, Math.round(Number(config.hard) || DEFAULT_SCORING.hard))),
  };

  await prisma.platformSettings.upsert({
    where: { key: "leetcode_scoring" },
    create: { key: "leetcode_scoring", value: next as any },
    update: { value: next as any },
  });

  // Recalculate existing codingPoints cleanly
  const profiles = await prisma.codingProfile.findMany({
    select: { id: true, easySolved: true, mediumSolved: true, hardSolved: true },
  });
  for (const p of profiles) {
    const pts = p.easySolved * next.easy + p.mediumSolved * next.medium + p.hardSolved * next.hard;
    await prisma.codingProfile.update({
      where: { id: p.id },
      data: { codingPoints: pts },
    });
  }

  await prisma.auditLog.create({
    data: {
      actorId: actorUserId,
      action: "LEETCODE_SCORING_UPDATED",
      resource: "PlatformSettings",
      resourceId: "leetcode_scoring",
      details: next as any,
    },
  });

  await invalidateCachePrefix("leaderboard:").catch(() => {});

  return next;
}

async function fetchPublicLeetCodeStats(username: string): Promise<{
  exists: boolean;
  blocked?: boolean;
  rateLimited?: boolean;
  error?: string;
  easySolved?: number;
  mediumSolved?: number;
  hardSolved?: number;
  totalSolved?: number;
  globalRanking?: number | null;
  aboutMe?: string;
  realName?: string;
  contestRating?: number | null;
  contestsAttended?: number;
}> {
  const query = `
    query getUserPublicProfile($username: String!) {
      matchedUser(username: $username) {
        username
        profile {
          ranking
          realName
          aboutMe
        }
        submitStatsGlobal {
          acSubmissionNum {
            difficulty
            count
          }
        }
      }
      userContestRanking(username: $username) {
        attendedContestsCount
        rating
      }
    }
  `;

  try {
    const resp = await fetch("https://leetcode.com/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Referer: "https://leetcode.com/",
        "User-Agent": "RGMCSE-Academic-Sync/1.0",
      },
      body: JSON.stringify({ query, variables: { username } }),
      signal: AbortSignal.timeout(10_000),
    });

    if (resp.status === 429) {
      return { exists: true, rateLimited: true, error: "LeetCode public API rate limit reached (HTTP 429)" };
    }
    if (resp.status === 403) {
      return { exists: true, blocked: true, error: "LeetCode public GraphQL blocked request (HTTP 403)" };
    }
    if (!resp.ok) {
      return { exists: true, error: `LeetCode returned HTTP ${resp.status}` };
    }

    const json = (await resp.json()) as any;
    const matched = json?.data?.matchedUser;
    if (!matched) {
      return { exists: false, error: `LeetCode user '${username}' not found` };
    }

    const acList: Array<{ difficulty: string; count: number }> =
      matched?.submitStatsGlobal?.acSubmissionNum || [];
    const getCount = (diff: string) =>
      Number(acList.find((x) => x.difficulty === diff)?.count || 0);

    const easySolved = getCount("Easy");
    const mediumSolved = getCount("Medium");
    const hardSolved = getCount("Hard");
    const totalSolved = getCount("All") || easySolved + mediumSolved + hardSolved;

    const contest = json?.data?.userContestRanking;
    return {
      exists: true,
      easySolved,
      mediumSolved,
      hardSolved,
      totalSolved,
      globalRanking: matched?.profile?.ranking ?? null,
      aboutMe: matched?.profile?.aboutMe || "",
      realName: matched?.profile?.realName || "",
      contestRating: typeof contest?.rating === "number" ? Math.round(contest.rating) : null,
      contestsAttended: Number(contest?.attendedContestsCount || 0),
    };
  } catch (err: any) {
    return {
      exists: true,
      error: err?.message || "Failed to reach LeetCode public API",
    };
  }
}

async function ensureStudentProfile(userId: string) {
  let student = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true, userId: true, registrationNumber: true },
  });
  if (student) return student;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, registrationNumber: true, department: true, deletedAt: true },
  });
  if (!user || user.deletedAt) {
    throw new ApiError("Student account configuration incomplete. Please sign in again or contact HOD.", 404);
  }

  const regNo = user.registrationNumber ? user.registrationNumber.trim().toUpperCase() : null;
  if (regNo) {
    const byReg = await prisma.studentProfile.findUnique({
      where: { registrationNumber: regNo },
      select: { id: true, userId: true, registrationNumber: true },
    });
    if (byReg) {
      if (byReg.userId === userId) return byReg;
      // Re-link orphaned profile if previous user was deleted/reimported
      const oldUser = await prisma.user.findUnique({
        where: { id: byReg.userId },
        select: { deletedAt: true },
      });
      if (!oldUser || oldUser.deletedAt) {
        return prisma.studentProfile.update({
          where: { id: byReg.id },
          data: { userId, isActive: true },
          select: { id: true, userId: true, registrationNumber: true },
        });
      }
      throw new ApiError("A student profile with this registration number is linked to another active account.", 409);
    }
  }

  const master = regNo
    ? await prisma.studentMaster.findUnique({
        where: { registrationNumber: regNo },
        select: { registrationNumber: true, batch: true, academicYear: true, isActive: true },
      })
    : null;

  return prisma.studentProfile.upsert({
    where: { userId },
    update: { isActive: true },
    create: {
      userId,
      registrationNumber: master?.registrationNumber || regNo,
      rollNumber: master?.registrationNumber || regNo,
      batch: master?.batch || master?.academicYear || "2026-2027",
      isActive: master?.isActive ?? true,
    },
    select: { id: true, userId: true, registrationNumber: true },
  });
}

export async function getStudentCodingProfile(userId: string) {
  const ensured = await ensureStudentProfile(userId);
  const student = await prisma.studentProfile.findUnique({
    where: { id: ensured.id },
    include: {
      codingProfile: {
        include: {
          syncHistory: { orderBy: { syncedAt: "desc" }, take: 5 },
        },
      },
    },
  });
  return student?.codingProfile ?? null;
}

export async function linkStudentLeetCodeProfile(userId: string, usernameOrUrl: string) {
  const student = await ensureStudentProfile(userId);

  const { username, profileUrl } = parseLeetCodeUsername(usernameOrUrl);

  const existingOwner = await prisma.codingProfile.findFirst({
    where: {
      leetcodeUsername: { equals: username, mode: "insensitive" },
      studentId: { not: student.id },
    },
    select: { id: true },
  });
  if (existingOwner) {
    throw new ApiError("This LeetCode profile is already linked to another student account", 409);
  }

  const verificationCode = `RGMCSE-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  const profile = await prisma.codingProfile.upsert({
    where: { studentId: student.id },
    create: {
      studentId: student.id,
      leetcodeUsername: username,
      leetcodeProfileUrl: profileUrl,
      verificationCode,
      verificationStatus: "PENDING",
      verified: false,
      lastSyncStatus: "SYNCING",
    },
    update: {
      leetcodeUsername: username,
      leetcodeProfileUrl: profileUrl,
      verificationCode,
      verificationStatus: "PENDING",
      verified: false,
      lastSyncStatus: "SYNCING",
    },
  });

  await Promise.all([
    invalidateCachePrefix("leaderboard:").catch(() => {}),
    invalidateCachePrefix("hod:").catch(() => {}),
    invalidateCachePrefix("faculty:").catch(() => {}),
    invalidateCachePrefix("student:").catch(() => {}),
  ]);

  // Trigger bounded background sync so the HTTP request never blocks or times out
  void syncSingleCodingProfile(profile.id).catch(() => {});
  return profile;
}

export async function unlinkStudentLeetCodeProfile(userId: string) {
  const student = await ensureStudentProfile(userId);

  await prisma.codingProfile.deleteMany({ where: { studentId: student.id } });
  await Promise.all([
    invalidateCachePrefix("leaderboard:").catch(() => {}),
    invalidateCachePrefix("hod:").catch(() => {}),
    invalidateCachePrefix("faculty:").catch(() => {}),
    invalidateCachePrefix("student:").catch(() => {}),
  ]);
  return { unlinked: true };
}

export async function syncSingleCodingProfile(codingProfileId: string) {
  if (inFlightSyncs.has(codingProfileId)) {
    return inFlightSyncs.get(codingProfileId)!;
  }

  const task = (async () => {
    const profile = await prisma.codingProfile.findUnique({
      where: { id: codingProfileId },
    });
    if (!profile || !profile.leetcodeUsername) {
      throw new ApiError("Coding profile not linked", 404);
    }

    const stats = await fetchPublicLeetCodeStats(profile.leetcodeUsername);
    const scoring = await getLeetCodeScoringConfig();

    if (stats.error || stats.rateLimited || stats.blocked) {
      const status = stats.rateLimited ? "RATE_LIMITED" : stats.blocked ? "BLOCKED" : "FAILED";
      // Preserve last successful statistics — NEVER overwrite with zero!
      const updated = await prisma.codingProfile.update({
        where: { id: profile.id },
        data: {
          lastSyncStatus: status,
          lastSyncError: stats.error || "Sync failed",
          isStale: true,
        },
      });
      await prisma.leetCodeSyncHistory.create({
        data: {
          codingProfileId: profile.id,
          status,
          totalSolved: profile.totalSolved,
          codingPoints: profile.codingPoints,
          errorMessage: stats.error || status,
        },
      });
      return updated;
    }

    const easy = stats.easySolved ?? profile.easySolved;
    const medium = stats.mediumSolved ?? profile.mediumSolved;
    const hard = stats.hardSolved ?? profile.hardSolved;
    const total = stats.totalSolved ?? easy + medium + hard;
    const codingPoints = easy * scoring.easy + medium * scoring.medium + hard * scoring.hard;

    const codeInBio =
      Boolean(profile.verificationCode) &&
      (`${stats.aboutMe || ""} ${stats.realName || ""}`).includes(profile.verificationCode!);

    const updated = await prisma.codingProfile.update({
      where: { id: profile.id },
      data: {
        easySolved: easy,
        mediumSolved: medium,
        hardSolved: hard,
        totalSolved: total,
        codingPoints,
        contestRating: stats.contestRating ?? profile.contestRating,
        contestsAttended: stats.contestsAttended ?? profile.contestsAttended,
        globalRanking: stats.globalRanking ?? profile.globalRanking,
        verified: profile.verified || codeInBio,
        verificationStatus: profile.verified || codeInBio ? "VERIFIED" : profile.verificationStatus,
        lastSyncedAt: new Date(),
        lastSyncStatus: "SUCCESS",
        lastSyncError: null,
        isStale: false,
      },
    });

    await prisma.leetCodeSyncHistory.create({
      data: {
        codingProfileId: profile.id,
        status: "SUCCESS",
        totalSolved: total,
        codingPoints,
      },
    });

    await invalidateCachePrefix("leaderboard:").catch(() => {});

    return updated;
  })().finally(() => {
    inFlightSyncs.delete(codingProfileId);
  });

  inFlightSyncs.set(codingProfileId, task);
  return task;
}

export async function syncAllLinkedProfilesBatch() {
  const profiles = await prisma.codingProfile.findMany({
    where: { leetcodeUsername: { not: null } },
    select: { id: true },
  });
  let synced = 0;
  let failed = 0;
  for (const p of profiles) {
    try {
      const res = await syncSingleCodingProfile(p.id);
      if (res.lastSyncStatus === "SUCCESS") synced += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
    // Gentle spacing to respect public endpoint rate limits
    await new Promise((r) => setTimeout(r, 300));
  }
  return { total: profiles.length, synced, failed };
}

export function startLeetCodeSyncScheduler() {
  void (async () => {
    try {
      const queue = await createQueue(LEETCODE_SYNC_QUEUE);
      if (!queue) return;
      syncQueue = queue;
      await syncQueue.add(
        "periodic-6h-sync",
        {},
        {
          repeat: { every: 6 * 60 * 60 * 1000 },
          jobId: "leetcode-6h-periodic",
          removeOnComplete: 5,
          removeOnFail: 10,
        }
      );

      syncWorker = new Worker(
        LEETCODE_SYNC_QUEUE,
        async () => syncAllLinkedProfilesBatch(),
        {
          connection: { url: getRedisUrl() },
          concurrency: 1,
          limiter: { max: 1, duration: 5000 },
        }
      );
      syncWorker.on("error", (err) => {
        logger.warn("[LeetCodeSync] Worker error", { error: err.message });
      });
    } catch (err) {
      logger.warn("[LeetCodeSync] BullMQ scheduler skipped", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
}

export async function stopLeetCodeSyncScheduler() {
  await syncWorker?.close().catch(() => undefined);
  await syncQueue?.close().catch(() => undefined);
}

// ---------------------------------------------------------------------------
// LeetCode leaderboard assembly
//
// AUTHORITATIVE DATA RELATIONSHIP (traced against the live database):
//   CodingProfile.studentId  -> StudentProfile.id      (one coding profile / student)
//   StudentProfile.userId    -> User.id                (login account, has role)
//   User.registrationNumber  -> StudentMaster.registrationNumber (official roster)
//
// StudentProfile.registrationNumber is NULL for every row in production: none of
// the registration/login/signup flows populate it (they only set { userId }), so
// joining CodingProfile -> StudentProfile.registrationNumber -> StudentMaster
// silently drops every linked account and the leaderboard renders "Not Linked"
// with zeros while the profile page (which reads CodingProfile directly by
// StudentProfile.userId) shows the real numbers. User.registrationNumber is
// copied from StudentMaster at account creation and is the value that actually
// links a coding profile to the official roster. StudentProfile.registrationNumber
// is kept as a fallback for rows created via academic.createStudent().
//
// Both the profile page (/portal/student/coding-profile) and this leaderboard
// resolve to the SAME CodingProfile row, so their numbers always agree.
// ---------------------------------------------------------------------------

export interface LeaderboardRosterStudent {
  id: string;
  registrationNumber: string;
  fullName: string;
  section: string | null;
  group: string;
}

export interface LeaderboardCodingProfileRow {
  studentId: string;
  leetcodeUsername: string | null;
  leetcodeProfileUrl: string | null;
  verified: boolean;
  easySolved: number;
  mediumSolved: number;
  hardSolved: number;
  totalSolved: number;
  codingPoints: number;
  contestRating: number | null;
  lastSyncedAt: Date | null;
  lastSyncStatus: string;
  lastSyncError: string | null;
  isStale: boolean;
  verificationStatus: string;
  student: {
    id: string;
    registrationNumber: string | null;
    user: {
      registrationNumber: string | null;
      role: string;
      email: string | null;
      isSuspended: boolean;
      deletedAt: Date | null;
    };
  };
}

export interface LeaderboardEntry {
  studentId: string;
  studentName: string;
  registrationNumber: string;
  section: string;
  group: string;
  linked: boolean;
  leetcodeUsername: string | null;
  leetcodeProfileUrl: string | null;
  verified: boolean;
  easySolved: number;
  mediumSolved: number;
  hardSolved: number;
  totalSolved: number;
  codingPoints: number;
  contestRating: number | null;
  lastSyncedAt: Date | null;
  lastSyncStatus: string;
  lastSyncError: string | null;
  isStale: boolean;
  verificationStatus: string;
  rank: number | null;
}

export function normalizeRegistrationNumber(regNo: string | null | undefined): string {
  return (regNo || "").trim().toUpperCase();
}

// Confirmed test/mock accounts (the e2e suite seeds e2e-test-*@cynex.org users)
// must never appear on the official leaderboard, even if their registration
// number happens to collide with an official StudentMaster row.
const TEST_ACCOUNT_EMAIL_RE = /^(e2e[-._]|test[-._]|mock[-._]|demo[-._])/;

/** Non-student roles, suspended/soft-deleted users and test/mock accounts are excluded. */
export function isExcludedLeaderboardAccount(user: {
  role: string;
  email: string | null;
  isSuspended: boolean;
  deletedAt: Date | null;
}): boolean {
  if (user.role !== "STUDENT") return true;
  if (user.isSuspended || user.deletedAt) return true;
  return TEST_ACCOUNT_EMAIL_RE.test((user.email || "").trim().toLowerCase());
}

/** Global ordering: total solved desc -> hard -> medium -> easy -> registration number. */
export function compareLinkedEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  if (b.totalSolved !== a.totalSolved) return b.totalSolved - a.totalSolved;
  if (b.hardSolved !== a.hardSolved) return b.hardSolved - a.hardSolved;
  if (b.mediumSolved !== a.mediumSolved) return b.mediumSolved - a.mediumSolved;
  if (b.easySolved !== a.easySolved) return b.easySolved - a.easySolved;
  return (a.registrationNumber || "").localeCompare(b.registrationNumber || "");
}

function buildUnlinkedRosterEntry(sm: LeaderboardRosterStudent): LeaderboardEntry {
  return {
    studentId: sm.id,
    studentName: sm.fullName,
    registrationNumber: sm.registrationNumber,
    section: sm.section || "—",
    group: sm.group,
    linked: false,
    leetcodeUsername: null,
    leetcodeProfileUrl: null,
    verified: false,
    easySolved: 0,
    mediumSolved: 0,
    hardSolved: 0,
    totalSolved: 0,
    codingPoints: 0,
    contestRating: null,
    lastSyncedAt: null,
    lastSyncStatus: "NEVER",
    lastSyncError: null,
    isStale: false,
    verificationStatus: "NEVER",
    rank: null,
  };
}

/**
 * Pure leaderboard assembly (no DB access — unit tested in tests/leetcodeLeaderboard.test.ts).
 *
 * - Linked accounts are globally sorted by total solved DESC **before** pagination,
 *   so every page is a window of the globally ordered list.
 * - Linked accounts are ranked first; every official student without a linked
 *   LeetCode account is appended afterwards (unlinked last).
 * - Verification is NEVER required to show a linked profile: unverified claims
 *   are displayed with their numbers and flagged via `verified: false`.
 * - Test/mock accounts, suspended/soft-deleted users and non-student roles are
 *   excluded; official StudentMaster rows are always preserved.
 */
export function buildLeetCodeLeaderboard(input: {
  studentMasters: LeaderboardRosterStudent[];
  codingProfiles: LeaderboardCodingProfileRow[];
  scoring: LeetCodeScoringConfig;
  page?: number;
  limit?: number;
  viewerRegistrationNumber?: string;
}) {
  const safeLimit = Math.max(1, Math.min(100, input.limit ?? 25));
  const safePage = Math.max(1, input.page ?? 1);
  const skip = (safePage - 1) * safeLimit;

  // Normalized (trimmed + uppercased) so case/whitespace differences between
  // User/StudentProfile and StudentMaster do not break the link.
  const studentMap = new Map<string, LeaderboardRosterStudent>();
  for (const sm of input.studentMasters) {
    const key = normalizeRegistrationNumber(sm.registrationNumber);
    if (key && !studentMap.has(key)) studentMap.set(key, sm);
  }

  const linked: LeaderboardEntry[] = [];
  const unlinked: LeaderboardEntry[] = [];
  const claimedRegNos = new Set<string>();

  for (const cp of input.codingProfiles) {
    // Owner must be a real, active, non-test student account...
    if (isExcludedLeaderboardAccount(cp.student.user)) continue;

    // ...and must belong to the official StudentMaster roster. The registration
    // number lives on User (authoritative); StudentProfile.registrationNumber is
    // only a fallback because production leaves it NULL.
    const regNo = normalizeRegistrationNumber(
      cp.student.user.registrationNumber || cp.student.registrationNumber
    );
    const master = regNo ? studentMap.get(regNo) : undefined;
    if (!master) continue;

    const entry: LeaderboardEntry = {
      studentId: cp.studentId,
      studentName: master.fullName,
      registrationNumber: master.registrationNumber,
      section: master.section || "—",
      group: master.group,
      linked: Boolean(cp.leetcodeUsername),
      leetcodeUsername: cp.leetcodeUsername || null,
      leetcodeProfileUrl: cp.leetcodeProfileUrl || null,
      verified: Boolean(cp.verified),
      easySolved: cp.easySolved ?? 0,
      mediumSolved: cp.mediumSolved ?? 0,
      hardSolved: cp.hardSolved ?? 0,
      totalSolved: cp.totalSolved ?? 0,
      codingPoints: cp.codingPoints ?? 0,
      contestRating: cp.contestRating ?? null,
      lastSyncedAt: cp.lastSyncedAt || null,
      lastSyncStatus: cp.lastSyncStatus || "NEVER",
      lastSyncError: cp.lastSyncError || null,
      isStale: Boolean(cp.isStale),
      verificationStatus: cp.verificationStatus || "NEVER",
      rank: null,
    };

    claimedRegNos.add(normalizeRegistrationNumber(master.registrationNumber));
    if (entry.linked) linked.push(entry);
    else unlinked.push(entry);
  }

  // Every official StudentMaster row is preserved: roster students without a
  // coding profile appear in the unlinked section (never deleted, never dropped).
  for (const sm of input.studentMasters) {
    const key = normalizeRegistrationNumber(sm.registrationNumber);
    if (!key || claimedRegNos.has(key)) continue;
    unlinked.push(buildUnlinkedRosterEntry(sm));
  }

  // GLOBAL sort by total solved desc — happens BEFORE slicing so pagination
  // windows the globally ordered list instead of re-sorting a page.
  linked.sort(compareLinkedEntries);
  linked.forEach((e, idx) => {
    e.rank = idx + 1;
  });

  // Unlinked official students are always listed after every linked account.
  unlinked.sort((a, b) =>
    (a.registrationNumber || "").localeCompare(b.registrationNumber || "")
  );

  const linkedTotal = linked.length;
  const linkedTotalPages = Math.max(1, Math.ceil(linkedTotal / safeLimit));
  const pagedLinked = linked.slice(skip, skip + safeLimit);

  // Viewer's own position (even when outside the visible page)
  let viewerPosition: { rank: number | null; section: "linked" | "unlinked" | null } | null = null;
  const normalizedViewer = normalizeRegistrationNumber(input.viewerRegistrationNumber);
  if (normalizedViewer) {
    const linkedIdx = linked.findIndex(
      (e) => normalizeRegistrationNumber(e.registrationNumber) === normalizedViewer
    );
    if (linkedIdx !== -1) {
      viewerPosition = { rank: linkedIdx + 1, section: "linked" };
    } else {
      const unlinkedIdx = unlinked.findIndex(
        (e) => normalizeRegistrationNumber(e.registrationNumber) === normalizedViewer
      );
      if (unlinkedIdx !== -1) {
        viewerPosition = { rank: null, section: "unlinked" };
      }
    }
  }

  return {
    scoring: input.scoring,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: linkedTotal,
      totalPages: linkedTotalPages,
      linkedCount: linkedTotal,
      unlinkedCount: unlinked.length,
    },
    viewerPosition,
    ranked: pagedLinked,
    unranked: unlinked,
  };
}

export async function getLeetCodeLeaderboard(page = 1, limit = 25, viewerStudentId?: string) {
  // StudentMaster is the authoritative official student roster: it guarantees all
  // eligible official students appear (even if never logged in) and keeps
  // test/demo accounts that are not in StudentMaster off the leaderboard.
  const [studentMasters, codingProfiles, scoring] = await Promise.all([
    prisma.studentMaster.findMany({
      where: { isActive: true },
      select: {
        id: true,
        registrationNumber: true,
        fullName: true,
        section: true,
        group: true,
      },
      orderBy: { registrationNumber: "asc" },
    }),
    // CodingProfile is the single source of truth for linked LeetCode stats;
    // the owner User is fetched so the roster link and role exclusions resolve
    // from the same row the profile page reads.
    prisma.codingProfile.findMany({
      select: {
        studentId: true,
        leetcodeUsername: true,
        leetcodeProfileUrl: true,
        verified: true,
        easySolved: true,
        mediumSolved: true,
        hardSolved: true,
        totalSolved: true,
        codingPoints: true,
        contestRating: true,
        lastSyncedAt: true,
        lastSyncStatus: true,
        lastSyncError: true,
        isStale: true,
        verificationStatus: true,
        student: {
          select: {
            id: true,
            registrationNumber: true,
            user: {
              select: {
                registrationNumber: true,
                role: true,
                email: true,
                isSuspended: true,
                deletedAt: true,
              },
            },
          },
        },
      },
    }),
    getLeetCodeScoringConfig(),
  ]);

  return buildLeetCodeLeaderboard({
    studentMasters,
    codingProfiles,
    scoring,
    page,
    limit,
    viewerRegistrationNumber: viewerStudentId,
  });
}

export async function getContestLeaderboardTab(page = 1, limit = 25) {
  const safeLimit = Math.max(1, Math.min(100, limit));
  const safePage = Math.max(1, page);
  const skip = (safePage - 1) * safeLimit;

  const [total, students] = await Promise.all([
    prisma.studentProfile.count({ where: { isActive: true } }),
    prisma.studentProfile.findMany({
      where: { isActive: true },
      include: {
        user: { select: { fullName: true } },
        section: { select: { name: true } },
        contestParticipants: {
          where: { contest: { status: { in: ["COMPLETED", "RESULTS_PUBLISHED"] } } },
          select: { score: true, rank: true, problemsSolved: true, contestId: true },
        },
      },
      skip,
      take: safeLimit,
      orderBy: { registrationNumber: "asc" },
    }),
  ]);

  const rows = students.map((s) => {
    const participated = s.contestParticipants.length;
    const totalPoints = s.contestParticipants.reduce((acc, c) => acc + (c.score || 0), 0);
    const totalProblemsSolved = s.contestParticipants.reduce((acc, c) => acc + (c.problemsSolved || 0), 0);
    const ranks = s.contestParticipants.map((c) => c.rank).filter((r): r is number => typeof r === "number" && r > 0);
    const bestRank = ranks.length > 0 ? Math.min(...ranks) : null;
    const avgPerformance = participated > 0 ? Math.round(totalPoints / participated) : 0;
    return {
      studentId: s.id,
      studentName: s.user.fullName,
      registrationNumber: s.registrationNumber,
      section: s.section?.name || "—",
      contestsParticipated: participated,
      problemsSolved: totalProblemsSolved,
      totalContestPoints: totalPoints,
      bestRank,
      avgPerformance,
    };
  });

  rows.sort((a, b) => b.totalContestPoints - a.totalContestPoints);

  return {
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
    entries: rows.map((r, i) => ({ rank: skip + i + 1, ...r })),
  };
}

export async function getCommunityContributionsTab(page = 1, limit = 25) {
  const safeLimit = Math.max(1, Math.min(100, limit));
  const safePage = Math.max(1, page);
  const skip = (safePage - 1) * safeLimit;

  const [total, students] = await Promise.all([
    prisma.studentProfile.count({ where: { isActive: true } }),
    prisma.studentProfile.findMany({
      where: { isActive: true },
      include: {
        user: { select: { fullName: true } },
        section: { select: { name: true } },
      },
      orderBy: [{ leadershipPoints: "desc" }, { registrationNumber: "asc" }],
      skip,
      take: safeLimit,
    }),
  ]);

  const userIds = students.map((s) => s.userId);
  const [topicCounts, answerCounts, acceptedCounts, ledgerSums] = await Promise.all([
    prisma.forumTopic.groupBy({
      by: ["authorId"],
      where: { authorId: { in: userIds } },
      _count: { _all: true },
    }),
    prisma.forumAnswer.groupBy({
      by: ["authorId"],
      where: { authorId: { in: userIds } },
      _count: { _all: true },
    }),
    prisma.forumAnswer.groupBy({
      by: ["authorId"],
      where: { authorId: { in: userIds }, isAccepted: true },
      _count: { _all: true },
    }),
    prisma.communityPointsLedger.groupBy({
      by: ["userId"],
      where: { userId: { in: userIds } },
      _sum: { points: true },
    }),
  ]);

  const topicMap = new Map(topicCounts.map((t) => [t.authorId, t._count._all]));
  const answerMap = new Map(answerCounts.map((a) => [a.authorId, a._count._all]));
  const acceptedMap = new Map(acceptedCounts.map((a) => [a.authorId, a._count._all]));
  const ledgerMap = new Map(ledgerSums.map((l) => [l.userId, l._sum.points || 0]));

  const entries = students
    .map((s) => ({
      studentId: s.id,
      studentName: s.user.fullName,
      registrationNumber: s.registrationNumber,
      section: s.section?.name || "—",
      topicsPosted: topicMap.get(s.userId) || 0,
      answersPosted: answerMap.get(s.userId) || 0,
      acceptedAnswers: acceptedMap.get(s.userId) || 0,
      contributionPoints: (ledgerMap.get(s.userId) || 0) + s.leadershipPoints,
    }))
    .sort((a, b) => b.contributionPoints - a.contributionPoints)
    .map((r, i) => ({ rank: skip + i + 1, ...r }));

  return {
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
    entries,
  };
}

export interface OverallWeightConfig {
  leetcodeWeight: number;
  contestWeight: number;
  communityWeight: number;
}

const DEFAULT_OVERALL_WEIGHTS: OverallWeightConfig = {
  leetcodeWeight: 40,
  contestWeight: 35,
  communityWeight: 25,
};

export async function getOverallWeightConfig(): Promise<OverallWeightConfig> {
  const row = await prisma.platformSettings
    .findUnique({ where: { key: "overall_leaderboard_weights" } })
    .catch(() => null);
  const val = (row?.value as Record<string, any> | null) || {};
  const lc = Number(val.leetcodeWeight ?? DEFAULT_OVERALL_WEIGHTS.leetcodeWeight);
  const co = Number(val.contestWeight ?? DEFAULT_OVERALL_WEIGHTS.contestWeight);
  const cm = Number(val.communityWeight ?? DEFAULT_OVERALL_WEIGHTS.communityWeight);
  if (Number.isFinite(lc) && Number.isFinite(co) && Number.isFinite(cm) && Math.round(lc + co + cm) === 100) {
    return { leetcodeWeight: lc, contestWeight: co, communityWeight: cm };
  }
  return DEFAULT_OVERALL_WEIGHTS;
}

export async function updateOverallWeightConfig(
  actorId: string,
  input: OverallWeightConfig
): Promise<OverallWeightConfig> {
  const lc = Number(input.leetcodeWeight);
  const co = Number(input.contestWeight);
  const cm = Number(input.communityWeight);
  if (!Number.isFinite(lc) || !Number.isFinite(co) || !Number.isFinite(cm) || lc < 0 || co < 0 || cm < 0) {
    throw new ApiError("Weights must be non-negative numbers", 400);
  }
  if (Math.round((lc + co + cm) * 100) / 100 !== 100) {
    throw new ApiError("Total weightage across LeetCode, Contest, and Community must equal 100%", 400);
  }
  const next = { leetcodeWeight: lc, contestWeight: co, communityWeight: cm };
  await prisma.$transaction([
    prisma.platformSettings.upsert({
      where: { key: "overall_leaderboard_weights" },
      create: { key: "overall_leaderboard_weights", value: next as any, updatedBy: actorId },
      update: { value: next as any, updatedBy: actorId },
    }),
    prisma.auditLog.create({
      data: {
        actorId,
        action: "OVERALL_LEADERBOARD_WEIGHTS_UPDATED",
        resource: "PlatformSettings",
        resourceId: "overall_leaderboard_weights",
        details: next as any,
      },
    }),
  ]);
  await invalidateCachePrefix("leaderboard:").catch(() => {});
  return next;
}

export interface UnifiedStudentRaw {
  registrationNumber: string;
  studentName: string;
  year: number;
  section: string;
  group: string;
  leetcodeUsername: string | null;
  leetcodeStatus: "LINKED" | "UNLINKED" | "FAILED";
  lastSyncedAt: string | null;
  leetcodeEasy: number;
  leetcodeMedium: number;
  leetcodeHard: number;
  leetcodeTotal: number;
  leetcodeWeightedRaw: number;
  contestPoints: number;
  contestsParticipated: number;
  battleWins: number;
  approvedContributions: number;
  communityPoints: number;
  academicSolved: number;
}

export function computeUnifiedLeaderboardRows(
  rawRows: UnifiedStudentRaw[],
  weights: OverallWeightConfig
) {
  const maxLc = rawRows.reduce((m, r) => Math.max(m, r.leetcodeWeightedRaw), 0);
  const maxContest = rawRows.reduce((m, r) => Math.max(m, r.contestPoints), 0);
  const maxComm = rawRows.reduce((m, r) => Math.max(m, r.communityPoints), 0);

  const scored = rawRows.map((r) => {
    const lcNorm = maxLc > 0 ? (r.leetcodeWeightedRaw / maxLc) * 100 : 0;
    const contestNorm = maxContest > 0 ? (r.contestPoints / maxContest) * 100 : 0;
    const communityNorm = maxComm > 0 ? (r.communityPoints / maxComm) * 100 : 0;
    const overallScore =
      Math.round(
        (lcNorm * (weights.leetcodeWeight / 100) +
          contestNorm * (weights.contestWeight / 100) +
          communityNorm * (weights.communityWeight / 100)) *
          100
      ) / 100;

    return {
      ...r,
      leetcodeNormalized: Math.round(lcNorm * 100) / 100,
      contestNormalized: Math.round(contestNorm * 100) / 100,
      communityNormalized: Math.round(communityNorm * 100) / 100,
      overallScore,
    };
  });

  scored.sort(
    (a, b) =>
      b.overallScore - a.overallScore ||
      b.leetcodeTotal - a.leetcodeTotal ||
      b.contestPoints - a.contestPoints ||
      b.communityPoints - a.communityPoints ||
      a.registrationNumber.localeCompare(b.registrationNumber)
  );

  let nextRank = 1;
  return scored.map((r) => {
    const hasActivity =
      r.overallScore > 0 ||
      r.leetcodeTotal > 0 ||
      r.contestPoints > 0 ||
      r.communityPoints > 0 ||
      r.approvedContributions > 0;
    return {
      rank: hasActivity ? nextRank++ : null,
      ...r,
    };
  });
}

export async function getUnifiedLeaderboard(params: {
  page?: number;
  limit?: number;
  search?: string;
  section?: string;
  group?: string;
  sortBy?: string;
  viewerRegistrationNumber?: string | null;
  viewerRole?: string | null;
}) {
  const safePage = Math.max(1, params.page || 1);
  const safeLimit = Math.max(1, Math.min(100, params.limit || 25));

  const snapshot = await cacheAside("leaderboard:unified:snapshot:v2", 60, async () => {
    const [weights, scoringCfg, masterStudents, users, profiles, contestParts, approvedQs, ledgerSums, battleWinsByUser, solvedByUser] =
      await Promise.all([
        getOverallWeightConfig(),
        getLeetCodeScoringConfig(),
        prisma.studentMaster.findMany({
          where: { isActive: true },
          select: { registrationNumber: true, fullName: true, year: true, section: true, group: true },
          orderBy: { registrationNumber: "asc" },
        }),
        prisma.user.findMany({
          where: { role: "STUDENT", registrationNumber: { not: null } },
          select: {
            id: true,
            registrationNumber: true,
            fullName: true,
            email: true,
            role: true,
            isSuspended: true,
            deletedAt: true,
          },
        }),
        prisma.codingProfile.findMany({
          include: {
            student: {
              select: {
                userId: true,
                registrationNumber: true,
                user: {
                  select: {
                    registrationNumber: true,
                    role: true,
                    email: true,
                    isSuspended: true,
                    deletedAt: true,
                  },
                },
              },
            },
          },
        }),
        prisma.contestParticipant.findMany({
          where: { contest: { status: { in: ["COMPLETED", "RESULTS_PUBLISHED"] } } },
          select: { studentId: true, score: true, student: { select: { registrationNumber: true } } },
        }),
        prisma.question.groupBy({
          by: ["createdBy"],
          where: { authorRole: "STUDENT", workflowStatus: "PUBLISHED", isPublished: true, createdBy: { not: null } },
          _count: { _all: true },
        }),
        prisma.communityPointsLedger.groupBy({
          by: ["userId"],
          _sum: { points: true },
        }),
        prisma.codingBattle.groupBy({
          by: ["winnerId"],
          where: { winnerId: { not: null }, status: "COMPLETED" },
          _count: { _all: true },
        }),
        prisma.solvedProblem.groupBy({
          by: ["studentId"],
          _count: { _all: true },
        }),
      ]);

    const userByReg = new Map<string, (typeof users)[0]>();
    for (const u of users) {
      if (isExcludedLeaderboardAccount(u)) continue;
      const norm = normalizeRegistrationNumber(u.registrationNumber);
      if (norm) userByReg.set(norm, u);
    }

    const profileByReg = new Map<string, (typeof profiles)[0]>();
    for (const p of profiles) {
      if (p.student?.user && isExcludedLeaderboardAccount(p.student.user)) continue;
      const rawReg = p.student?.user?.registrationNumber || p.student?.registrationNumber;
      const norm = normalizeRegistrationNumber(rawReg);
      if (norm) profileByReg.set(norm, p);
    }

    const contestByReg = new Map<string, { points: number; count: number }>();
    for (const cp of contestParts) {
      const norm = normalizeRegistrationNumber(cp.student?.registrationNumber);
      if (!norm) continue;
      const prev = contestByReg.get(norm) || { points: 0, count: 0 };
      prev.points += cp.score || 0;
      prev.count += 1;
      contestByReg.set(norm, prev);
    }

    const approvedByUser = new Map(approvedQs.map((q) => [q.createdBy!, q._count._all]));
    const ledgerByUser = new Map(ledgerSums.map((l) => [l.userId, l._sum.points || 0]));
    const battleWinsMap = new Map(battleWinsByUser.map((b) => [b.winnerId!, b._count._all]));
    const solvedMap = new Map(solvedByUser.map((s) => [s.studentId, s._count._all]));

    const rawRows: UnifiedStudentRaw[] = [];
    let lastSyncedAt: string | null = null;

    for (const ms of masterStudents) {
      const norm = normalizeRegistrationNumber(ms.registrationNumber);
      if (!norm) continue;
      const u = userByReg.get(norm);
      const prof = profileByReg.get(norm);
      const contest = contestByReg.get(norm) || { points: 0, count: 0 };
      const approvedCount = u ? approvedByUser.get(u.id) || 0 : 0;
      const commPts = u ? ledgerByUser.get(u.id) || 0 : 0;
      const battleWins = u ? battleWinsMap.get(u.id) || 0 : 0;
      const academicSolved = u ? solvedMap.get(u.id) || 0 : 0;

      const easy = prof?.easySolved || 0;
      const med = prof?.mediumSolved || 0;
      const hard = prof?.hardSolved || 0;
      const total = prof?.totalSolved || easy + med + hard;
      const lcRaw = easy * scoringCfg.easy + med * scoringCfg.medium + hard * scoringCfg.hard;

      const syncIso = prof?.lastSyncedAt ? new Date(prof.lastSyncedAt).toISOString() : null;
      if (syncIso && (!lastSyncedAt || syncIso > lastSyncedAt)) lastSyncedAt = syncIso;

      const leetcodeStatus: "LINKED" | "UNLINKED" | "FAILED" = !prof?.leetcodeUsername
        ? "UNLINKED"
        : prof.verificationStatus === "FAILED"
        ? "FAILED"
        : "LINKED";

      rawRows.push({
        registrationNumber: ms.registrationNumber,
        studentName: ms.fullName || u?.fullName || ms.registrationNumber,
        year: ms.year || 3,
        section: ms.section || "-",
        group: ms.group || "A",
        leetcodeUsername: prof?.leetcodeUsername || null,
        leetcodeStatus,
        lastSyncedAt: syncIso,
        leetcodeEasy: easy,
        leetcodeMedium: med,
        leetcodeHard: hard,
        leetcodeTotal: total,
        leetcodeWeightedRaw: lcRaw,
        contestPoints: contest.points,
        contestsParticipated: contest.count,
        battleWins,
        approvedContributions: approvedCount,
        communityPoints: commPts,
        academicSolved,
      });
    }

    const ranked = computeUnifiedLeaderboardRows(rawRows, weights);
    return { weights, lastSyncedAt, ranked };
  });

  const { weights, lastSyncedAt, ranked } = snapshot;
  const topFive = ranked.filter((r) => r.rank !== null).slice(0, 5);
  const podium = topFive.slice(0, 3);
  const viewerNorm = normalizeRegistrationNumber(params.viewerRegistrationNumber);
  const currentStudentRaw = viewerNorm
    ? ranked.find((r) => normalizeRegistrationNumber(r.registrationNumber) === viewerNorm) || null
    : null;

  const rankedCount = ranked.filter((r) => r.rank !== null).length;
  let currentStudent: any = currentStudentRaw;
  if (currentStudentRaw) {
    const percentile =
      currentStudentRaw.rank && ranked.length > 0
        ? Math.max(1, Math.round(((ranked.length - currentStudentRaw.rank + 1) / ranked.length) * 100))
        : null;
    const prevRankRow =
      currentStudentRaw.rank && currentStudentRaw.rank > 1
        ? ranked.find((r) => r.rank === currentStudentRaw.rank! - 1)
        : null;
    const pointsToNextRank = prevRankRow
      ? Number(Math.max(0, prevRankRow.overallScore - currentStudentRaw.overallScore).toFixed(2))
      : 0;
    currentStudent = { ...currentStudentRaw, percentile, pointsToNextRank };
  }

  const isStudentViewer = String(params.viewerRole || "").toUpperCase() === "STUDENT";
  const hasFilters =
    Boolean(params.search?.trim()) ||
    (Boolean(params.section) && params.section !== "ALL") ||
    (Boolean(params.group) && params.group !== "ALL");

  // Preserve student top-5 + own-rank policy when ranked activity exists and no browse filters are active;
  // when no students have activity yet (topFive.length === 0), show the official StudentMaster roster
  // rather than rendering an empty "0 students" table.
  let filtered =
    isStudentViewer && topFive.length > 0 && !hasFilters
      ? ranked.filter(
          (r) =>
            topFive.some((t) => t.registrationNumber === r.registrationNumber) ||
            (currentStudent && r.registrationNumber === currentStudent.registrationNumber)
        )
      : ranked;

  if (params.section && params.section !== "ALL") {
    filtered = filtered.filter((r) => r.section.toUpperCase() === params.section!.toUpperCase());
  }
  if (params.group && params.group !== "ALL") {
    filtered = filtered.filter((r) => r.group.toUpperCase() === params.group!.toUpperCase());
  }
  if (params.search?.trim()) {
    const q = params.search.trim().toLowerCase();
    filtered = filtered.filter(
      (r) =>
        r.registrationNumber.toLowerCase().includes(q) ||
        r.studentName.toLowerCase().includes(q) ||
        (r.leetcodeUsername || "").toLowerCase().includes(q)
    );
  }

  if (params.sortBy === "leetcode") {
    filtered = [...filtered].sort(
      (a, b) =>
        b.leetcodeTotal - a.leetcodeTotal ||
        b.leetcodeHard - a.leetcodeHard ||
        b.leetcodeMedium - a.leetcodeMedium ||
        a.registrationNumber.localeCompare(b.registrationNumber)
    );
  } else if (params.sortBy === "contest") {
    filtered = [...filtered].sort(
      (a, b) => b.contestPoints - a.contestPoints || (a.rank ?? 999999) - (b.rank ?? 999999)
    );
  } else if (params.sortBy === "community") {
    filtered = [...filtered].sort(
      (a, b) => b.communityPoints - a.communityPoints || (a.rank ?? 999999) - (b.rank ?? 999999)
    );
  } else if (params.sortBy === "battles") {
    filtered = [...filtered].sort(
      (a, b) => b.battleWins - a.battleWins || (a.rank ?? 999999) - (b.rank ?? 999999)
    );
  } else if (params.sortBy === "academic" && !isStudentViewer) {
    filtered = [...filtered].sort(
      (a, b) => b.academicSolved - a.academicSolved || (a.rank ?? 999999) - (b.rank ?? 999999)
    );
  }

  const total = filtered.length;
  const start = (safePage - 1) * safeLimit;
  const rows = filtered.slice(start, start + safeLimit).map((r) => {
    if (isStudentViewer) {
      const { academicSolved: _omit, ...publicRow } = r;
      return publicRow;
    }
    return r;
  });

  const summary = {
    totalEligibleStudents: ranked.length,
    rankedStudentsCount: rankedCount,
    linkedLeetCodeCount: ranked.filter((r) => r.leetcodeStatus === "LINKED").length,
    pendingSyncCount: ranked.filter((r) => r.leetcodeStatus === "LINKED" && !r.lastSyncedAt).length,
    failedSyncCount: ranked.filter((r) => r.leetcodeStatus === "FAILED").length,
    totalLeetCodeSolved: ranked.reduce((acc, r) => acc + r.leetcodeTotal, 0),
    totalContestPoints: ranked.reduce((acc, r) => acc + r.contestPoints, 0),
    totalBattleWins: ranked.reduce((acc, r) => acc + r.battleWins, 0),
    totalCommunityPoints: ranked.reduce((acc, r) => acc + r.communityPoints, 0),
  };

  return {
    weights,
    lastSyncedAt,
    podium,
    topFive,
    currentStudent,
    summary,
    rows,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

export async function getLeetCodeExternalEvents() {
  return cacheAside("leaderboard:leetcode-events", 900, async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch("https://leetcode.com/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          query: `{ upcomingContests { title titleSlug startTime duration } }`,
        }),
      });
      clearTimeout(timer);
      if (!resp.ok) {
        return { available: false, contests: [] as any[] };
      }
      const json: any = await resp.json();
      const raw: any[] = json?.data?.upcomingContests || [];
      const contests = raw.map((c) => {
        const startMs = Number(c.startTime) * 1000;
        const startDate = new Date(startMs);
        return {
          title: c.title,
          slug: c.titleSlug,
          type: /biweekly/i.test(c.title) ? "BIWEEKLY" : "WEEKLY",
          startTimeIso: startDate.toISOString(),
          startTimeIst:
            startDate.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST",
          durationMinutes: Math.round(Number(c.duration || 5400) / 60),
          registrationUrl: `https://leetcode.com/contest/${c.titleSlug}/`,
        };
      });
      return { available: true, contests };
    } catch {
      return { available: false, contests: [] as any[] };
    }
  });
}
