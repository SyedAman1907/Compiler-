import crypto from "crypto";
import { Queue, Worker } from "bullmq";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { logger } from "../lib/logger";
import { createQueue, getRedisUrl } from "../queues/connection";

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

export function parseLeetCodeUsername(input: string): { username: string; profileUrl: string } {
  const raw = (input || "").trim();
  if (!raw) throw new ApiError("LeetCode username or profile URL is required", 400);

  let username = raw;
  if (/^https?:\/\//i.test(raw) || raw.includes("leetcode.com")) {
    let urlStr = raw;
    if (!/^https?:\/\//i.test(urlStr)) urlStr = `https://${urlStr}`;
    let parsed: URL;
    try {
      parsed = new URL(urlStr);
    } catch {
      throw new ApiError("Invalid LeetCode profile URL", 400);
    }
    if (!/^(www\.)?leetcode\.com$/i.test(parsed.hostname)) {
      throw new ApiError("URL must be a valid leetcode.com profile URL", 400);
    }
    const parts = parsed.pathname.split("/").filter(Boolean);
    username = parts[0] === "u" ? parts[1] || "" : parts[0] || "";
  }

  username = username.replace(/^@/, "").trim();
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(username)) {
    throw new ApiError("Invalid LeetCode username format (2-40 alphanumeric, _ or -)", 400);
  }
  return {
    username,
    profileUrl: `https://leetcode.com/u/${username}/`,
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

export async function getStudentCodingProfile(userId: string) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId },
    include: {
      codingProfile: {
        include: {
          syncHistory: { orderBy: { syncedAt: "desc" }, take: 5 },
        },
      },
    },
  });
  if (!student) throw new ApiError("Student profile not found", 404);
  return student.codingProfile;
}

export async function linkStudentLeetCodeProfile(userId: string, usernameOrUrl: string) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!student) throw new ApiError("Student profile not found", 404);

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

  const probe = await fetchPublicLeetCodeStats(username);
  if (!probe.exists) {
    throw new ApiError(probe.error || "LeetCode profile does not exist", 404);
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
    },
    update: {
      leetcodeUsername: username,
      leetcodeProfileUrl: profileUrl,
      verificationCode,
      verificationStatus: "PENDING",
      verified: false,
    },
  });

  // Immediately attempt sync (if rate-limited/blocked, preserves profile link & records status)
  return syncSingleCodingProfile(profile.id);
}

export async function unlinkStudentLeetCodeProfile(userId: string) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!student) throw new ApiError("Student profile not found", 404);

  await prisma.codingProfile.deleteMany({ where: { studentId: student.id } });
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

export async function getLeetCodeLeaderboard(page = 1, limit = 25, viewerStudentId?: string) {
  const safeLimit = Math.max(1, Math.min(100, limit));
  const safePage = Math.max(1, page);
  const skip = (safePage - 1) * safeLimit;

  // Use StudentMaster as the authoritative official student roster
  // This ensures all eligible official students appear (even if never logged in)
  // and test/demo accounts not in StudentMaster are excluded
  const [totalStudents, studentMasters] = await Promise.all([
    prisma.studentMaster.count({ where: { isActive: true } }),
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
    getLeetCodeScoringConfig(),
  ]);

  const scoring = await getLeetCodeScoringConfig();

  function normalizeRegNo(regNo: string | null | undefined): string {
    return (regNo || "").trim().toUpperCase();
  }

  // Build a map of normalized registrationNumber -> student data for quick lookup.
  // Normalized (trimmed + uppercased) so case/whitespace differences between
  // StudentProfile and StudentMaster do not break the link.
  const studentMap = new Map<string, {
    studentMasterId: string;
    registrationNumber: string;
    fullName: string;
    section: string | null;
    group: string;
  }>();
  for (const sm of studentMasters) {
    const key = normalizeRegNo(sm.registrationNumber);
    if (!studentMap.has(key)) {
      studentMap.set(key, {
        studentMasterId: sm.id,
        registrationNumber: sm.registrationNumber,
        fullName: sm.fullName,
        section: sm.section,
        group: sm.group,
      });
    }
  }

  // Fetch all CodingProfiles (linked LeetCode accounts)
  const codingProfiles = await prisma.codingProfile.findMany({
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
      isStale: true,
      verificationStatus: true,
    },
  });

  // Fetch StudentProfiles to link CodingProfiles to registration numbers
  const profileIds = codingProfiles.map((cp) => cp.studentId);
  const studentProfiles = profileIds.length > 0
    ? await prisma.studentProfile.findMany({
        where: { id: { in: profileIds } },
        select: { id: true, registrationNumber: true, user: { select: { fullName: true } } },
      })
    : [];

  // Build a map of studentProfileId -> normalized registrationNumber
  const profileToRegNo = new Map<string, string>();
  for (const sp of studentProfiles) {
    profileToRegNo.set(sp.id, normalizeRegNo(sp.registrationNumber));
  }

  // Split into linked (has leetcodeUsername) and unlinked
  // Only include students who are in the official StudentMaster roster
  const linked: Array<{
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
    isStale: boolean;
    verificationStatus: string;
    rank: number;
  }> = [];
  const unlinked: Array<{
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
    isStale: boolean;
    verificationStatus: string;
    rank: number | null;
  }> = [];

  // Process linked students (those with CodingProfile)
  for (const cp of codingProfiles) {
    const regNo = profileToRegNo.get(cp.studentId) || "";
    const master = studentMap.get(regNo);
    // Only include if in official StudentMaster roster
    if (!master) continue;

    const entry = {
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
      isStale: Boolean(cp.isStale),
      verificationStatus: cp.verificationStatus || "NEVER",
    };
    if (entry.linked) linked.push({ ...entry, rank: 0 });
    else unlinked.push({ ...entry, rank: null });
  }

  // Add unlinked students from StudentMaster who don't have a CodingProfile
  const linkedRegNos = new Set(linked.map((e) => e.registrationNumber));
  const unlinkedRegNos = new Set(unlinked.map((e) => e.registrationNumber));
  for (const sm of studentMasters) {
    if (!linkedRegNos.has(sm.registrationNumber) && !unlinkedRegNos.has(sm.registrationNumber)) {
      unlinked.push({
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
        isStale: false,
        verificationStatus: "NEVER",
        rank: null,
      });
    }
  }

  // Rank linked students:
  // 1. Total unique problems solved — desc
  // 2. Hard problems solved — desc
  // 3. Medium problems solved — desc
  // 4. Easy problems solved — desc
  // 5. Registration number — stable ordering (asc)
  linked.sort((a, b) => {
    if (b.totalSolved !== a.totalSolved) return b.totalSolved - a.totalSolved;
    if (b.hardSolved !== a.hardSolved) return b.hardSolved - a.hardSolved;
    if (b.mediumSolved !== a.mediumSolved) return b.mediumSolved - a.mediumSolved;
    if (b.easySolved !== a.easySolved) return b.easySolved - a.easySolved;
    return (a.registrationNumber || "").localeCompare(b.registrationNumber || "");
  });

  // Assign dense ranks (1-based) to linked students
  linked.forEach((e, idx) => {
    e.rank = idx + 1;
  });

  // Unlinked students appear in a separate unranked section, ordered by registration number
  unlinked.sort((a, b) => (a.registrationNumber || "").localeCompare(b.registrationNumber || ""));

  // Paginate the ranked linked list
  const linkedTotal = linked.length;
  const linkedTotalPages = Math.max(1, Math.ceil(linkedTotal / safeLimit));
  const pagedLinked = linked.slice(skip, skip + safeLimit).map((e, idx) => ({
    ...e,
    rank: skip + idx + 1,
  }));

  // Viewer's own position (even when outside the visible page)
  let viewerPosition: { rank: number | null; section: "linked" | "unlinked" | null } | null = null;
  if (viewerStudentId) {
    const normalizedViewer = normalizeRegNo(viewerStudentId);
    const linkedIdx = linked.findIndex((e) => normalizeRegNo(e.registrationNumber) === normalizedViewer);
    if (linkedIdx !== -1) {
      viewerPosition = { rank: linkedIdx + 1, section: "linked" };
    } else {
      const unlinkedIdx = unlinked.findIndex((e) => normalizeRegNo(e.registrationNumber) === normalizedViewer);
      if (unlinkedIdx !== -1) {
        viewerPosition = { rank: null, section: "unlinked" };
      }
    }
  }

  return {
    scoring,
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
