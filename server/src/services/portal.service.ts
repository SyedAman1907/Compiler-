import crypto from "crypto";
import argon2 from "argon2";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { revokeAllUserSessions } from "./auth.service";
import { getStreak } from "./streak.service";
import { formatFacultyName } from "../utils/formatters";
import { cacheAside, invalidateCachePrefix } from "../lib/cache";
import { getStudentStats, emptyStats } from "./studentStats.service";

function loadExcelJS(): any {
  return require("exceljs");
}

function loadPDFDocument(): any {
  return require("pdfkit");
}

// =============================================================================
// STUDENT PORTAL
// =============================================================================

export async function getStudentDashboard(userId: string) {
  return cacheAside(`student:dashboard:${userId}`, 20, () => _getStudentDashboard(userId));
}

export async function togglePracticeBookmark(userId: string, problemId: string) {
  const studentProfile = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!studentProfile) throw new ApiError("Student profile not found", 404);

  const existing = await prisma.practiceProgress.findUnique({
    where: {
      studentId_problemId: { studentId: studentProfile.id, problemId },
    },
  });

  if (existing) {
    // Toggle: if bookmarked, remove; otherwise bookmark
    if (existing.bookmarked) {
      const updated = await prisma.practiceProgress.update({
        where: { id: existing.id },
        data: { bookmarked: false },
      });
      return { bookmarked: false };
    }
    const updated = await prisma.practiceProgress.update({
      where: { id: existing.id },
      data: { bookmarked: true },
    });
    return { bookmarked: true };
  }

  // Create new bookmarked entry
  const problem = await prisma.question.findUnique({
    where: { id: problemId },
    select: { id: true, title: true, difficulty: true },
  });
  if (!problem) throw new ApiError("Question not found", 404);

  const created = await prisma.practiceProgress.create({
    data: {
      studentId: studentProfile.id,
      problemId,
      topic: problem.title || "Practice",
      difficulty: problem.difficulty || "MEDIUM",
      status: "NOT_STARTED",
      bookmarked: true,
    },
  });
  return { bookmarked: true };
}

// =============================================================================
// ACTIVITY HEATMAP (LeetCode-style contribution calendar)
// =============================================================================
// Asia/Kolkata is UTC+05:30 with no daylight saving, so day bucketing is done
// with a fixed offset — independent of the server's or client's local timezone.
const IST_OFFSET_MS = 330 * 60 * 1000;
const HEATMAP_WINDOW_DAYS = 370;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** YYYY-MM-DD of an instant as observed in Asia/Kolkata. */
function istDayKey(ts: number): string {
  const d = new Date(ts + IST_OFFSET_MS);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${d.getUTCFullYear()}-${mm}-${dd}`;
}

/** UTC-midnight timestamp (ms) of a YYYY-MM-DD calendar date. */
function dayKeyToUtcMs(dayKey: string): number {
  const [y, m, d] = dayKey.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Returns daily submission counts for the last 370 days (rolling window),
 * bucketed in Asia/Kolkata timezone, for the authenticated student only.
 *
 * Data comes exclusively from persisted `Submission` rows owned by `userId`
 * (the Run endpoint is a dry run and never persists a row).
 *
 * Payload: one entry per day `{ date, count, accepted, uniqueSolved }` plus
 * `activeDays`, `totalSubmissions`, `totalAccepted`, `currentStreak`,
 * `longestStreak`, `maxDailyCount` and the window boundaries.
 *
 * The `year` argument is kept for backward compatibility and intentionally
 * ignored — the heatmap is a rolling window, not a calendar year.
 */
export async function getStudentActivityHeatmap(userId: string, _year?: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!user) throw new ApiError("User not found", 404);

  // Rolling window: today (IST) plus the preceding 369 days.
  const todayKey = istDayKey(Date.now());
  const todayMs = dayKeyToUtcMs(todayKey);
  const startMs = todayMs - (HEATMAP_WINDOW_DAYS - 1) * MS_PER_DAY;

  // Query bounds as UTC instants of IST day boundaries (IST 00:00:00 → 23:59:59.999).
  const queryStart = new Date(startMs - IST_OFFSET_MS);
  const queryEnd = new Date(todayMs + MS_PER_DAY - IST_OFFSET_MS - 1);

  const submissions = await prisma.submission.findMany({
    where: {
      userId,
      submittedAt: { gte: queryStart, lte: queryEnd },
    },
    select: { submittedAt: true, status: true, problemId: true },
  });

  // Bucket by IST day.
  const perDay = new Map<string, { count: number; accepted: number; problems: Set<string> }>();
  let totalAccepted = 0;
  for (const sub of submissions) {
    const key = istDayKey(sub.submittedAt.getTime());
    let bucket = perDay.get(key);
    if (!bucket) {
      bucket = { count: 0, accepted: 0, problems: new Set<string>() };
      perDay.set(key, bucket);
    }
    bucket.count += 1;
    if (sub.status === "ACCEPTED") {
      bucket.accepted += 1;
      totalAccepted += 1;
      if (sub.problemId) bucket.problems.add(sub.problemId);
    }
  }

  // Dense day array covering the whole window (zero-filled where inactive).
  const days: Array<{ date: string; count: number; accepted: number; uniqueSolved: number }> = [];
  const activeDates = new Set<string>();
  for (let ms = startMs; ms <= todayMs; ms += MS_PER_DAY) {
    const date = istDayKey(ms);
    const bucket = perDay.get(date);
    if (bucket && bucket.count > 0) activeDates.add(date);
    days.push({
      date,
      count: bucket?.count ?? 0,
      accepted: bucket?.accepted ?? 0,
      uniqueSolved: bucket?.problems.size ?? 0,
    });
  }

  // Current streak: consecutive active days ending today (IST). If today is
  // still quiet, the streak survives through yesterday.
  let currentStreak = 0;
  let cursor = activeDates.has(todayKey) ? todayMs : todayMs - MS_PER_DAY;
  while (activeDates.has(istDayKey(cursor))) {
    currentStreak += 1;
    cursor -= MS_PER_DAY;
  }

  // Longest streak of consecutive active days inside the window.
  let longestStreak = 0;
  let run = 0;
  for (const day of days) {
    if (day.count > 0) {
      run += 1;
      if (run > longestStreak) longestStreak = run;
    } else {
      run = 0;
    }
  }

  return {
    year: Number(todayKey.slice(0, 4)), // kept for backward compatibility
    timezone: "Asia/Kolkata",
    startDate: days[0].date,
    endDate: days[days.length - 1].date,
    totalDays: days.length,
    totalSubmissions: submissions.length,
    totalAccepted,
    activeDays: activeDates.size,
    currentStreak,
    longestStreak,
    maxDailyCount: days.reduce((max, d) => Math.max(max, d.count), 0),
    days,
  };
}

async function _getStudentDashboard(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      fullName: true,
      email: true,
      registrationNumber: true,
      department: true,
      year: true,
      semester: true,
      section: true,
      studentProfile: { select: { id: true } },
    },
  });
  if (!user || !user.registrationNumber) {
    throw new ApiError("Student account not found", 404);
  }

  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber: user.registrationNumber },
    include: {
      allocations: {
        where: { isActive: true },
        include: {
          faculty: {
            select: { id: true, employeeId: true, fullName: true, email: true, title: true },
          },
        },
      },
    },
  });

  if (!studentMaster) {
    throw new ApiError("Official student record not found", 404);
  }

  const studentProfileId = user.studentProfile?.id;

  // Use centralized stats service for authoritative counting
  const stats = await getStudentStats(userId);

  const [
    notifications,
    attendanceRecords,
    labParticipants,
  ] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, title: true, content: true, type: true, isRead: true, createdAt: true },
    }),
    studentProfileId
      ? prisma.attendance.findMany({
          where: { studentId: studentProfileId },
          include: {
            labSchedule: {
              select: { id: true, title: true, scheduledStartAt: true, scheduledEndAt: true, status: true },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 20,
        })
      : Promise.resolve([]),
    studentProfileId
      ? prisma.labParticipant.findMany({
          where: { studentId: studentProfileId },
          include: {
            labSchedule: {
              select: {
                id: true,
                title: true,
                scheduledStartAt: true,
                scheduledEndAt: true,
                status: true,
                maxMarks: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 10,
        })
      : Promise.resolve([]),
  ]);

  const now = new Date();
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);

  // Fetch LabSchedules matching the student's subject-specific laboratory sections (never StudentMaster.section!)
  const allocPairs = studentMaster.allocations
    .filter((a) => Boolean(a.section))
    .map((a) => ({
      subject: { code: { equals: a.subjectCode, mode: "insensitive" as const } },
      section: { name: { equals: a.section!, mode: "insensitive" as const } },
    }));
  const schedules = allocPairs.length
    ? await prisma.labSchedule.findMany({
        where: { OR: allocPairs },
        include: {
          subject: { select: { name: true, code: true } },
          faculty: {
            select: { user: { select: { fullName: true } } },
          },
        },
        orderBy: { scheduledStartAt: "asc" },
        take: 20,
      })
    : [];

  const todaySessions = schedules.filter(
    (s) => s.scheduledStartAt >= startOfDay && s.scheduledStartAt <= endOfDay
  );
  const upcomingSessions = schedules.filter((s) => s.scheduledStartAt > endOfDay);
  const completedSessions = schedules.filter(
    (s) => s.status === "COMPLETED" || s.scheduledEndAt < now
  );

  const presentCount = attendanceRecords.filter((a) => a.status === "PRESENT" || a.status === "LATE").length;

  return {
    student: {
      id: studentMaster.id,
      registrationNumber: studentMaster.registrationNumber,
      fullName: studentMaster.fullName,
      email: studentMaster.email,
      mobileNumber: studentMaster.mobileNumber,
      department: studentMaster.department,
      academicYear: studentMaster.academicYear,
      batch: studentMaster.batch,
      year: studentMaster.year,
      semester: studentMaster.semester,
      section: studentMaster.section,
      group: studentMaster.group,
      profileCompleted: studentMaster.profileCompleted,
    },
    laboratories: studentMaster.allocations.map((a) => ({
      id: a.id,
      subjectCode: a.subjectCode,
      subjectName: a.subjectName,
      group: a.group,
      section: a.section,
      faculty: a.faculty
        ? {
            ...a.faculty,
            email: a.faculty.email?.toLowerCase().endsWith("@college.edu") ? null : a.faculty.email,
          }
        : null,
    })),
    stats: {
      // Use centralized stats - problemsSolved counts unique problems, not all submissions
      programsSolved: stats.problemsSolved,
      totalSubmissions: stats.totalSubmissions,
      practiceSolved: stats.practiceSolved,
      communityPoints: stats.communityPoints,
      attendancePercentage: stats.attendancePercentage,
      attendanceCount: stats.attendanceCount,
      totalSessionsAttended: stats.totalSessionsAttended,
      totalMarks: stats.totalMarks,
      maxMarks: stats.maxMarks,
    },
    todaySessions,
    upcomingSessions,
    completedSessions,
    recentParticipations: labParticipants,
    notifications,
  };
}

export async function getStudentAttendanceAndMarks(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, studentProfile: { select: { id: true } } },
  });
  const studentProfileId = user?.studentProfile?.id;
  if (!studentProfileId) {
    return { attendance: [], scores: [], submissions: [], heatmap: [], streak: { currentStreak: 0, longestStreak: 0 }, stats: emptyStats() };
  }

  const currentYear = new Date().getFullYear();
  const stats = await getStudentStats(userId);
  const [attendance, scores, submissions, heatmap, streak] = await Promise.all([
    prisma.attendance.findMany({
      where: { studentId: studentProfileId },
      include: {
        labSchedule: {
          select: {
            id: true,
            title: true,
            scheduledStartAt: true,
            scheduledEndAt: true,
            subject: { select: { name: true, code: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.labScore.findMany({
      where: { studentId: studentProfileId },
      include: {
        labSchedule: {
          select: {
            id: true,
            title: true,
            subject: { select: { name: true, code: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.submission.findMany({
      where: { userId },
      orderBy: { submittedAt: "desc" },
      take: 25,
      select: {
        id: true,
        language: true,
        status: true,
        score: true,
        executionTime: true,
        submittedAt: true,
        problem: { select: { id: true, title: true, difficulty: true } },
      },
    }),
    getStudentActivityHeatmap(userId, currentYear),
    getStreak(userId),
  ]);

  return { attendance, scores, submissions, heatmap, streak, stats };
}

// =============================================================================
// FACULTY PORTAL
// =============================================================================

async function resolveFacultyContext(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      facultyProfile: { select: { id: true, employeeId: true } },
    },
  });
  if (!user) throw new ApiError("User not found", 404);

  const facultyMaster = await prisma.facultyMaster.findFirst({
    where: {
      OR: [
        { email: { equals: user.email, mode: "insensitive" } },
        ...(user.facultyProfile?.employeeId
          ? [{ employeeId: user.facultyProfile.employeeId }]
          : []),
      ],
    },
  });

  return { user, facultyMaster };
}

export async function getFacultyDashboard(userId: string) {
  return cacheAside(`faculty:dashboard:${userId}`, 20, () => _getFacultyDashboard(userId));
}

async function _getFacultyDashboard(userId: string) {
  const { user, facultyMaster } = await resolveFacultyContext(userId);

  const allocations = facultyMaster
    ? await prisma.labAllocation.findMany({
        where: { facultyId: facultyMaster.id, isActive: true },
        select: {
          id: true,
          subjectCode: true,
          subjectName: true,
          group: true,
          section: true,
          studentId: true,
          student: { select: { registrationNumber: true } },
        },
      })
    : [];

  const facultyRegNos = Array.from(
    new Set(allocations.map((a) => a.student.registrationNumber).filter(Boolean))
  );

  const uniqueStudents = new Set(allocations.map((a) => a.studentId)).size;
  const labGroupsMap = new Map<string, { subjectCode: string; subjectName: string; group: string; section: string | null; count: number }>();
  for (const a of allocations) {
    const key = `${a.subjectCode}-${a.group}-${a.section || ""}`;
    const existing = labGroupsMap.get(key);
    if (existing) {
      existing.count++;
    } else {
      labGroupsMap.set(key, {
        subjectCode: a.subjectCode,
        subjectName: a.subjectName,
        group: a.group,
        section: a.section,
        count: 1,
      });
    }
  }

  const facultyProfileId = user.facultyProfile?.id;
  const [schedules, unansweredTopics, recentSubmissions] = await Promise.all([
    facultyProfileId
      ? prisma.labSchedule.findMany({
          where: { facultyId: facultyProfileId },
          include: {
            subject: { select: { name: true, code: true } },
            section: { select: { name: true } },
            _count: { select: { labParticipants: true, attendance: true, violations: true } },
          },
          orderBy: { scheduledStartAt: "desc" },
          take: 20,
        })
      : Promise.resolve([]),
    prisma.forumTopic.count({
      where: {
        isHidden: false,
        answers: { none: {} },
      },
    }),
    facultyMaster && facultyRegNos.length > 0
      ? prisma.submission.findMany({
          where: {
            user: { registrationNumber: { in: facultyRegNos } },
          },
          orderBy: { submittedAt: "desc" },
          take: 15,
          select: {
            id: true,
            language: true,
            status: true,
            score: true,
            submittedAt: true,
            user: { select: { fullName: true, registrationNumber: true } },
            problem: { select: { title: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  const activeSessions = schedules.filter((s) => s.status === "ACTIVE");

  return {
    faculty: {
      fullName: facultyMaster?.fullName || user.fullName,
      employeeId: facultyMaster?.employeeId || user.facultyProfile?.employeeId || "FACULTY",
      email: facultyMaster?.email || user.email,
      department: facultyMaster?.department || "CSE",
    },
    assignedLabs: Array.from(labGroupsMap.values()),
    stats: {
      totalAssignedStudents: uniqueStudents,
      totalAllocations: allocations.length,
      activeSessions: activeSessions.length,
      totalSessions: schedules.length,
      unansweredQuestions: unansweredTopics,
      recentSubmissionsCount: recentSubmissions.length,
    },
    schedules,
    recentSubmissions,
  };
}

export async function getFacultyStudents(
  userId: string,
  params: { page: number; limit: number; search?: string; subjectCode?: string; group?: string }
) {
  const { facultyMaster } = await resolveFacultyContext(userId);
  if (!facultyMaster) {
    return { students: [], total: 0, page: params.page, totalPages: 1 };
  }

  const where: any = {
    facultyId: facultyMaster.id,
    isActive: true,
    ...(params.subjectCode ? { subjectCode: params.subjectCode } : {}),
    ...(params.group ? { group: params.group } : {}),
    ...(params.search
      ? {
          student: {
            OR: [
              { registrationNumber: { contains: params.search, mode: "insensitive" } },
              { fullName: { contains: params.search, mode: "insensitive" } },
            ],
          },
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.labAllocation.count({ where }),
    prisma.labAllocation.findMany({
      where,
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      orderBy: { student: { registrationNumber: "asc" } },
      include: {
        student: {
          select: {
            id: true,
            registrationNumber: true,
            fullName: true,
            department: true,
            year: true,
            semester: true,
            section: true,
            group: true,
            profileCompleted: true,
            dobConfigured: true,
            isActive: true,
          },
        },
      },
    }),
  ]);

  return {
    students: rows,
    total,
    page: params.page,
    totalPages: Math.max(1, Math.ceil(total / params.limit)),
  };
}

// =============================================================================
// HOD / ADMIN PORTAL
// =============================================================================

export async function getHodDashboard(filters?: { year?: number; semester?: number; academicYear?: string }) {
  const y = filters?.year && Number.isFinite(filters.year) ? filters.year : undefined;
  const s = filters?.semester && Number.isFinite(filters.semester) ? filters.semester : undefined;
  const ay = filters?.academicYear?.trim() || undefined;
  const cacheKey = `hod:dashboard:${y || "all"}:${s || "all"}:${ay || "all"}`;
  return cacheAside(cacheKey, 30, () => _getHodDashboard({ year: y, semester: s, academicYear: ay }));
}

async function _getHodDashboard(filters?: { year?: number; semester?: number; academicYear?: string }) {
  const stuWhere: any = { isActive: true };
  const allocWhere: any = { isActive: true };
  if (filters?.year) {
    stuWhere.year = filters.year;
    allocWhere.year = filters.year;
  }
  if (filters?.semester) {
    stuWhere.semester = filters.semester;
    allocWhere.semester = filters.semester;
  }
  if (filters?.academicYear) {
    stuWhere.academicYear = filters.academicYear;
    allocWhere.academicYear = filters.academicYear;
  }
  const [
    totalStudents,
    dobConfigured,
    profileCompleted,
    leetcodeLinked,
    leetcodeOwnershipVerified,
    leetcodeSyncFailed,
    groupCounts,
    totalFaculty,
    totalAllocations,
    allocationsBySubject,
    totalLabSessions,
    activeLabSessions,
    scheduledLabSessions,
    completedLabSessions,
    totalTopics,
    reportedTopics,
    totalContests,
    recentAuditLogs,
  ] = await Promise.all([
    prisma.studentMaster.count({ where: stuWhere }),
    prisma.studentMaster.count({ where: { ...stuWhere, dobConfigured: true } }),
    prisma.studentMaster.count({ where: { ...stuWhere, profileCompleted: true } }),
    prisma.codingProfile.count({ where: { leetcodeUsername: { not: null } } }),
    prisma.codingProfile.count({ where: { verified: true } }),
    prisma.codingProfile.count({ where: { lastSyncStatus: { in: ["FAILED", "RATE_LIMITED", "BLOCKED"] } } }),
    prisma.studentMaster.groupBy({ by: ["group"], where: stuWhere, _count: true }),
    prisma.facultyMaster.count({ where: { isActive: true } }),
    prisma.labAllocation.count({ where: allocWhere }),
    prisma.labAllocation.groupBy({
      by: ["subjectCode", "subjectName"],
      where: allocWhere,
      _count: true,
    }),
    prisma.labSchedule.count(),
    prisma.labSchedule.count({ where: { status: "ACTIVE" } }),
    prisma.labSchedule.count({ where: { status: "SCHEDULED" } }),
    prisma.labSchedule.count({ where: { status: "COMPLETED" } }),
    prisma.forumTopic.count({ where: { isHidden: false } }),
    prisma.forumReport.count({ where: { status: "PENDING" } }),
    prisma.contest.count(),
    prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        action: true,
        resource: true,
        createdAt: true,
        actor: { select: { fullName: true, email: true, role: true } },
      },
    }),
  ]);

  return {
    counts: {
      totalStudents,
      dobConfigured,
      profileCompleted,
      profilePending: Math.max(0, totalStudents - profileCompleted),
      leetcodeLinked,
      leetcodeOwnershipVerified,
      leetcodeSyncFailed,
      totalFaculty,
      totalAllocations,
      totalLabSessions,
      activeLabSessions,
      scheduledLabSessions,
      completedLabSessions,
      totalTopics,
      reportedTopics,
      totalContests,
    },
    groups: groupCounts.map((g) => ({ group: g.group, count: g._count })),
    allocationsBySubject: allocationsBySubject.map((a) => ({
      subjectCode: a.subjectCode,
      subjectName: a.subjectName,
      count: a._count,
    })),
    recentAuditLogs,
  };
}

export async function getHodStudents(params: {
  page: number;
  limit: number;
  search?: string;
  group?: string;
  section?: string;
  subject?: string;
  faculty?: string;
  language?: string;
  dobConfigured?: string;
  profileCompleted?: string;
  isActive?: string;
}) {
  const where: any = {};
  const andClauses: any[] = [];
  const q = params.search?.trim();
  let exactRegUpper: string | null = null;
  if (q) {
    exactRegUpper = q.toUpperCase();
    const lcMatches = await prisma.codingProfile.findMany({
      where: { leetcodeUsername: { contains: q, mode: "insensitive" } },
      select: { student: { select: { registrationNumber: true, user: { select: { registrationNumber: true } } } } },
      take: 25,
    });
    const lcRegs = lcMatches
      .map((m) => m.student?.registrationNumber || m.student?.user?.registrationNumber)
      .filter((r): r is string => Boolean(r));
    const emailPrefix = q.toLowerCase().endsWith("@rgmcet.edu.in") ? q.split("@")[0].toUpperCase() : null;

    andClauses.push({
      OR: [
        { registrationNumber: { contains: q, mode: "insensitive" } },
        { fullName: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { section: { contains: q, mode: "insensitive" } },
        {
          allocations: {
            some: {
              isActive: true,
              OR: [
                { section: { contains: q, mode: "insensitive" } },
                { subjectCode: { contains: q, mode: "insensitive" } },
                { faculty: { fullName: { contains: q, mode: "insensitive" } } },
              ],
            },
          },
        },
        ...(emailPrefix ? [{ registrationNumber: { contains: emailPrefix, mode: "insensitive" } }] : []),
        ...(lcRegs.length > 0 ? [{ registrationNumber: { in: lcRegs } }] : []),
      ],
    });
  }
  if (params.group && (params.group === "A" || params.group === "B")) {
    where.group = params.group;
  }
  if (params.section && params.section !== "ALL") {
    andClauses.push({
      OR: [
        { section: { equals: params.section, mode: "insensitive" } },
        { allocations: { some: { isActive: true, section: { equals: params.section, mode: "insensitive" } } } },
      ],
    });
  }
  if (params.subject && params.subject !== "ALL") {
    andClauses.push({
      allocations: {
        some: { isActive: true, subjectCode: { equals: params.subject, mode: "insensitive" } },
      },
    });
  }
  if (params.faculty && params.faculty !== "ALL") {
    andClauses.push({
      allocations: {
        some: {
          isActive: true,
          OR: [
            { facultyId: params.faculty.length === 36 ? params.faculty : undefined },
            { faculty: { fullName: { contains: params.faculty, mode: "insensitive" } } },
          ].filter((cond) => Object.values(cond)[0] !== undefined),
        },
      },
    });
  }
  if (params.language && params.language !== "ALL") {
    const langUpper = params.language.toUpperCase();
    const mappedEnum = langUpper === "PYTHON_ML" ? "PYTHON" : langUpper;
    if (["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"].includes(mappedEnum)) {
      const subUsers = await prisma.submission.findMany({
        where: { language: mappedEnum as any },
        distinct: ["userId"],
        select: { user: { select: { registrationNumber: true } } },
        take: 1000,
      });
      const langRegs = subUsers
        .map((r) => r.user?.registrationNumber?.toUpperCase())
        .filter((r): r is string => Boolean(r));
      andClauses.push({ registrationNumber: { in: langRegs.length > 0 ? langRegs : ["__NONE__"] } });
    }
  }
  if (andClauses.length > 0) {
    where.AND = andClauses;
  }
  if (params.dobConfigured === "true" || params.dobConfigured === "false") {
    where.dobConfigured = params.dobConfigured === "true";
  }
  if (params.profileCompleted === "true" || params.profileCompleted === "false") {
    where.profileCompleted = params.profileCompleted === "true";
  }
  if (params.isActive === "true" || params.isActive === "false") {
    where.isActive = params.isActive === "true";
  }

  const [total, rawStudents] = await Promise.all([
    prisma.studentMaster.count({ where }),
    prisma.studentMaster.findMany({
      where,
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      orderBy: { registrationNumber: "asc" },
      // NEVER expose dobHash or plaintext DOB
      select: {
        id: true,
        registrationNumber: true,
        fullName: true,
        email: true,
        mobileNumber: true,
        department: true,
        academicYear: true,
        batch: true,
        year: true,
        semester: true,
        section: true,
        group: true,
        dobConfigured: true,
        profileCompleted: true,
        profileCompletedAt: true,
        isActive: true,
        createdAt: true,
      },
    }),
  ]);

  const students = rawStudents
    .map((s) => ({
      ...s,
      email:
        s.email && !s.email.toLowerCase().endsWith("@college.edu")
          ? s.email
          : `${s.registrationNumber.toLowerCase()}@rgmcet.edu.in`,
    }))
    .sort((a, b) => {
      if (exactRegUpper) {
        if (a.registrationNumber.toUpperCase() === exactRegUpper) return -1;
        if (b.registrationNumber.toUpperCase() === exactRegUpper) return 1;
      }
      return 0;
    });

  return {
    students,
    total,
    page: params.page,
    totalPages: Math.max(1, Math.ceil(total / params.limit)),
  };
}

export async function revokeStudentSessionsByRegNo(registrationNumber: string, actorId: string) {
  const user = await prisma.user.findUnique({
    where: { registrationNumber: registrationNumber.trim().toUpperCase() },
    select: { id: true, registrationNumber: true },
  });
  if (!user) {
    throw new ApiError("No active login session found for this student", 404);
  }
  await revokeAllUserSessions(user.id);
  await prisma.auditLog.create({
    data: {
      actorId,
      action: "REVOKE_SESSIONS",
      resource: "User",
      resourceId: user.id,
      details: { registrationNumber: user.registrationNumber },
    },
  });
  return { revoked: true, registrationNumber: user.registrationNumber };
}

export async function getHodAllocations(params: {
  page: number;
  limit: number;
  search?: string;
  subjectCode?: string;
  group?: string;
}) {
  const where: any = { isActive: true };
  if (params.subjectCode) where.subjectCode = params.subjectCode;
  if (params.group === "A" || params.group === "B") where.group = params.group;
  if (params.search) {
    where.OR = [
      { student: { registrationNumber: { contains: params.search, mode: "insensitive" } } },
      { student: { fullName: { contains: params.search, mode: "insensitive" } } },
      { faculty: { fullName: { contains: params.search, mode: "insensitive" } } },
    ];
  }

  const [total, allocations] = await Promise.all([
    prisma.labAllocation.count({ where }),
    prisma.labAllocation.findMany({
      where,
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      orderBy: [{ student: { registrationNumber: "asc" } }, { subjectCode: "asc" }],
      include: {
        student: {
          select: {
            registrationNumber: true,
            fullName: true,
            section: true,
            group: true,
            year: true,
            semester: true,
          },
        },
        faculty: {
          select: {
            employeeId: true,
            fullName: true,
            title: true,
            email: true,
          },
        },
      },
    }),
  ]);

  return {
    allocations: allocations.map((a) => ({
      ...a,
      faculty: a.faculty
        ? {
            ...a.faculty,
            displayName: formatFacultyName(a.faculty.title, a.faculty.fullName),
          }
        : null,
    })),
    total,
    page: params.page,
    totalPages: Math.max(1, Math.ceil(total / params.limit)),
  };
}

export async function getHodFacultyAllocationsSummary(params: {
  subjectCode?: string;
  group?: string;
  section?: string;
  search?: string;
}) {
  const cacheKey = `hod:faculty-summary:${params.subjectCode || ""}:${params.group || ""}:${params.section || ""}:${params.search || ""}`;
  return cacheAside(cacheKey, 30, () => _getHodFacultyAllocationsSummary(params));
}

async function _getHodFacultyAllocationsSummary(params: {
  subjectCode?: string;
  group?: string;
  section?: string;
  search?: string;
}) {
  const [totalUniqueStudents, totalFaculty, activeAllocs, allStudentsCount] = await Promise.all([
    prisma.studentMaster.count({ where: { isActive: true } }),
    prisma.facultyMaster.count({ where: { isActive: true } }),
    prisma.labAllocation.findMany({
      where: { isActive: true },
      select: {
        id: true,
        studentId: true,
        facultyId: true,
        subjectCode: true,
        subjectName: true,
        section: true,
        group: true,
        student: { select: { section: true, year: true, semester: true } },
        faculty: { select: { id: true, employeeId: true, title: true, fullName: true, email: true } },
      },
    }),
    prisma.studentMaster.findMany({
      where: { isActive: true },
      select: { id: true },
    }),
  ]);

  const mlCount = activeAllocs.filter((a) => a.subjectCode === "ML").length;
  const cnsCount = activeAllocs.filter((a) => a.subjectCode === "CNS").length;

  // Detect students with fewer than 2 active labs (unassigned) or >1 in same subject (conflicts)
  const mlStudents = new Set<string>();
  const cnsStudents = new Set<string>();
  const studentSubCount = new Map<string, number>();
  const studentSet = new Set<string>();
  let conflicts = 0;
  for (const a of activeAllocs) {
    studentSet.add(a.studentId);
    if (a.subjectCode === "ML") mlStudents.add(a.studentId);
    if (a.subjectCode === "CNS") cnsStudents.add(a.studentId);
    const k = `${a.studentId}:${a.subjectCode}`;
    const next = (studentSubCount.get(k) || 0) + 1;
    studentSubCount.set(k, next);
    if (next === 2) conflicts += 1;
  }
  const unassignedStudents = allStudentsCount.filter((s) => !studentSet.has(s.id)).length;
  const mlAllocatedStudents = allStudentsCount.filter((s) => mlStudents.has(s.id)).length;
  const cnsAllocatedStudents = allStudentsCount.filter((s) => cnsStudents.has(s.id)).length;
  const fullyAllocatedStudents = allStudentsCount.filter(
    (s) => mlStudents.has(s.id) && cnsStudents.has(s.id)
  ).length;
  const partiallyAllocatedStudents = allStudentsCount.filter(
    (s) => (mlStudents.has(s.id) ? 1 : 0) + (cnsStudents.has(s.id) ? 1 : 0) === 1
  ).length;

  // Completed program count per subject
  const completedBySubject = await prisma.submission.groupBy({
    by: ["problemId"],
    where: { status: "ACCEPTED" },
    _count: { id: true },
  });
  const totalCompletedPrograms = completedBySubject.length;

  // Aggregate Laboratory -> Group -> Faculty
  type FacBucket = {
    facultyId: string;
    employeeId: string;
    facultyName: string;
    email: string;
    subjectCode: string;
    subjectName: string;
    group: string;
    sections: Set<string>;
    studentIds: Set<string>;
    status: string;
  };
  const buckets = new Map<string, FacBucket>();
  const searchLower = (params.search || "").trim().toLowerCase();

  for (const a of activeAllocs) {
    if (params.subjectCode && a.subjectCode !== params.subjectCode) continue;
    if (params.group && (params.group === "A" || params.group === "B") && a.group !== params.group) continue;
    if (params.section && (a.section || "").toUpperCase() !== params.section.toUpperCase()) continue;

    const facName = formatFacultyName(a.faculty?.title, a.faculty?.fullName);
    if (
      searchLower &&
      !facName.toLowerCase().includes(searchLower) &&
      !(a.faculty?.employeeId || "").toLowerCase().includes(searchLower) &&
      !a.subjectName.toLowerCase().includes(searchLower)
    ) {
      continue;
    }

    const key = `${a.subjectCode}::${a.group}::${a.facultyId}`;
    let b = buckets.get(key);
    if (!b) {
      b = {
        facultyId: a.facultyId,
        employeeId: a.faculty?.employeeId || "-",
        facultyName: facName,
        email: a.faculty?.email || "",
        subjectCode: a.subjectCode,
        subjectName: a.subjectName,
        group: a.group,
        sections: new Set<string>(),
        studentIds: new Set<string>(),
        status: "ACTIVE",
      };
      buckets.set(key, b);
    }
    const allocSec = a.section;
    if (allocSec) b.sections.add(allocSec);
    b.studentIds.add(a.studentId);
  }

  const labsMap = new Map<
    string,
    {
      subjectCode: string;
      subjectName: string;
      groups: Record<
        string,
        Array<{
          facultyId: string;
          employeeId: string;
          facultyName: string;
          email: string;
          subjectCode: string;
          subjectName: string;
          group: string;
          assignedSections: string[];
          assignedStudentCount: number;
          completedProgramCount: number;
          status: string;
        }>
      >;
    }
  >();

  for (const b of buckets.values()) {
    if (!labsMap.has(b.subjectCode)) {
      labsMap.set(b.subjectCode, {
        subjectCode: b.subjectCode,
        subjectName: b.subjectName,
        groups: { A: [], B: [] },
      });
    }
    const lab = labsMap.get(b.subjectCode)!;
    if (!lab.groups[b.group]) lab.groups[b.group] = [];
    lab.groups[b.group].push({
      facultyId: b.facultyId,
      employeeId: b.employeeId,
      facultyName: b.facultyName,
      email: b.email,
      subjectCode: b.subjectCode,
      subjectName: b.subjectName,
      group: b.group,
      assignedSections: Array.from(b.sections).sort(),
      assignedStudentCount: b.studentIds.size,
      completedProgramCount: totalCompletedPrograms,
      status: b.status,
    });
  }

  const facultyList = await prisma.facultyMaster.findMany({
    where: { isActive: true },
    select: { id: true, employeeId: true, title: true, fullName: true, email: true },
    orderBy: { fullName: "asc" },
  });

  return {
    summary: {
      totalUniqueStudents,
      totalFaculty,
      totalLaboratories: labsMap.size || 2,
      totalAllocations: activeAllocs.length,
      mlAllocations: mlCount,
      cnsAllocations: cnsCount,
      mlAllocatedStudents,
      mlUnallocatedStudents: Math.max(0, totalUniqueStudents - mlAllocatedStudents),
      cnsAllocatedStudents,
      cnsUnallocatedStudents: Math.max(0, totalUniqueStudents - cnsAllocatedStudents),
      fullyAllocatedStudents,
      partiallyAllocatedStudents,
      unassignedStudents,
      allocationConflicts: conflicts,
    },
    laboratories: Array.from(labsMap.values()),
    facultyOptions: facultyList.map((f) => ({
      id: f.id,
      employeeId: f.employeeId,
      name: formatFacultyName(f.title, f.fullName),
      email: f.email,
    })),
  };
}

export async function getHodFacultyGroupStudents(params: {
  facultyId: string;
  subjectCode: string;
  group: string;
  section?: string;
  search?: string;
  page: number;
  limit: number;
}) {
  const where: any = {
    isActive: true,
    facultyId: params.facultyId,
    subjectCode: params.subjectCode,
    group: params.group,
  };
  if (params.section) {
    where.student = { section: params.section.toUpperCase() };
  }
  if (params.search) {
    where.OR = [
      { student: { registrationNumber: { contains: params.search, mode: "insensitive" } } },
      { student: { fullName: { contains: params.search, mode: "insensitive" } } },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.labAllocation.count({ where }),
    prisma.labAllocation.findMany({
      where,
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      orderBy: [{ student: { registrationNumber: "asc" } }],
      include: {
        student: {
          select: {
            id: true,
            registrationNumber: true,
            fullName: true,
            year: true,
            semester: true,
            section: true,
            group: true,
          },
        },
        faculty: { select: { id: true, employeeId: true, title: true, fullName: true } },
      },
    }),
  ]);

  return {
    students: rows.map((r, idx) => ({
      serialNo: (params.page - 1) * params.limit + idx + 1,
      allocationId: r.id,
      studentId: r.student.id,
      registrationNumber: r.student.registrationNumber,
      fullName: r.student.fullName,
      year: r.student.year,
      semester: r.student.semester,
      section: r.section || "Not Allocated",
      group: r.group,
      subjectCode: r.subjectCode,
      subjectName: r.subjectName,
      facultyName: formatFacultyName(r.faculty?.title, r.faculty?.fullName),
      status: r.isActive ? "ACTIVE" : "INACTIVE",
    })),
    total,
    page: params.page,
    totalPages: Math.max(1, Math.ceil(total / params.limit)),
  };
}

export async function getHodStudentWiseAllocations(params: {
  page: number;
  limit: number;
  search?: string;
  group?: string;
  section?: string;
}) {
  const where: any = { isActive: true };
  if (params.group === "A" || params.group === "B") where.group = params.group;
  if (params.section) where.section = params.section.toUpperCase();
  if (params.search) {
    where.OR = [
      { registrationNumber: { contains: params.search, mode: "insensitive" } },
      { fullName: { contains: params.search, mode: "insensitive" } },
    ];
  }

  const [total, students] = await Promise.all([
    prisma.studentMaster.count({ where }),
    prisma.studentMaster.findMany({
      where,
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      orderBy: { registrationNumber: "asc" },
      select: {
        id: true,
        registrationNumber: true,
        fullName: true,
        year: true,
        semester: true,
        section: true,
        group: true,
        allocations: {
          where: { isActive: true },
          include: {
            faculty: { select: { id: true, employeeId: true, title: true, fullName: true } },
          },
        },
      },
    }),
  ]);

  return {
    students: students.map((s) => {
      const ml = s.allocations.find((a) => a.subjectCode === "ML");
      const cns = s.allocations.find((a) => a.subjectCode === "CNS");
      return {
        id: s.id,
        registrationNumber: s.registrationNumber,
        fullName: s.fullName,
        year: s.year,
        semester: s.semester,
        section: s.section,
        academicSection: s.section,
        group: s.group,
        mlSection: ml?.section || null,
        mlGroup: ml?.group || null,
        mlFaculty: ml ? formatFacultyName(ml.faculty?.title, ml.faculty?.fullName) : "Unassigned",
        mlFacultyId: ml?.facultyId || null,
        cnsSection: cns?.section || null,
        cnsGroup: cns?.group || null,
        cnsFaculty: cns ? formatFacultyName(cns.faculty?.title, cns.faculty?.fullName) : "Unassigned",
        cnsFacultyId: cns?.facultyId || null,
      };
    }),
    total,
    page: params.page,
    totalPages: Math.max(1, Math.ceil(total / params.limit)),
  };
}

export async function manageHodAllocation(params: {
  registrationNumber: string;
  subjectCode: "ML" | "CNS";
  facultyId: string;
  section?: string;
  group?: "A" | "B";
  actorUserId: string;
  actorRole?: string;
}) {
  const regNo = params.registrationNumber.trim().toUpperCase();
  const student = await prisma.studentMaster.findUnique({
    where: { registrationNumber: regNo },
  });
  if (!student) throw new ApiError(`Student ${regNo} not found`, 404);

  const faculty = await prisma.facultyMaster.findUnique({
    where: { id: params.facultyId },
  });
  if (!faculty) throw new ApiError("Selected faculty not found", 404);

  const subjectName =
    params.subjectCode === "ML"
      ? "Machine Learning Lab"
      : "Cryptography and Network Security Lab";
  const reqSection = params.section ? params.section.trim().toUpperCase() : undefined;
  const targetGroup = params.group || (student.group as "A" | "B") || "A";

  const existing = await prisma.labAllocation.findUnique({
    where: {
      studentId_subjectCode: {
        studentId: student.id,
        subjectCode: params.subjectCode,
      },
    },
  });

  let allocationId = existing?.id || null;
  if (existing) {
    await prisma.labAllocation.update({
      where: { id: existing.id },
      data: {
        facultyId: faculty.id,
        group: targetGroup,
        ...(reqSection ? { section: reqSection, status: "ACTIVE" } : { status: existing.section ? "ACTIVE" : "NEEDS_VERIFICATION" }),
        subjectName,
        allocatedBy: params.actorUserId,
        isActive: true,
      },
    });
  } else {
    const created = await prisma.labAllocation.create({
      data: {
        studentId: student.id,
        facultyId: faculty.id,
        subjectCode: params.subjectCode,
        subjectName,
        section: reqSection || null,
        group: targetGroup,
        status: reqSection ? "ACTIVE" : "NEEDS_VERIFICATION",
        allocatedBy: params.actorUserId,
        academicYear: student.academicYear,
        batch: student.batch,
        year: student.year,
        semester: student.semester,
        isActive: true,
      },
    });
    allocationId = created.id;
  }

  await prisma.allocationAuditLog
    .create({
      data: {
        allocationId,
        studentMasterId: student.id,
        registrationNumber: regNo,
        subjectCode: params.subjectCode,
        action: existing ? "REASSIGNED" : "CREATED",
        previousSection: existing?.section || null,
        newSection: reqSection || existing?.section || null,
        previousGroup: existing?.group || null,
        newGroup: targetGroup,
        previousFacultyId: existing?.facultyId || null,
        newFacultyId: faculty.id,
        reason: "HOD manual subject-specific allocation update",
        actorId: params.actorUserId,
        actorRole: params.actorRole || "ADMIN",
      },
    })
    .catch(() => {});

  await prisma.auditLog.create({
    data: {
      actorId: params.actorUserId,
      action: existing ? "REASSIGN_LAB_ALLOCATION" : "ASSIGN_LAB_ALLOCATION",
      resource: "LabAllocation",
      resourceId: allocationId || student.id,
      details: {
        registrationNumber: regNo,
        subjectCode: params.subjectCode,
        previousSection: existing?.section || null,
        newSection: reqSection || existing?.section || null,
        previousFacultyId: existing?.facultyId || null,
        newFacultyId: faculty.id,
        facultyName: formatFacultyName(faculty.title, faculty.fullName),
        group: targetGroup,
      },
    },
  });

  await Promise.all([
    invalidateCachePrefix("hod:"),
    invalidateCachePrefix("faculty:"),
    invalidateCachePrefix("student:"),
    invalidateCachePrefix("leaderboard:"),
    invalidateCachePrefix("placement:"),
  ]);
  const { triggerPlacementRecalc } = require("./placementSync.service");
  triggerPlacementRecalc("allocation_changed", { registrationNumber: regNo, subjectCode: params.subjectCode });

  return {
    registrationNumber: regNo,
    subjectCode: params.subjectCode,
    section: reqSection || existing?.section || null,
    facultyName: formatFacultyName(faculty.title, faculty.fullName),
    group: targetGroup,
  };
}

// =============================================================================
// REAL REPORT EXPORTS (EXCEL & PDF)
// =============================================================================

export async function generateAcademicReportBuffer(params: {
  type: "students" | "allocations" | "community" | "marks" | "attendance" | "violations";
  format: "xlsx" | "pdf" | "csv";
  facultyUserId?: string;
}): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
  let title = "RGMCSE Compiler Academic Report";
  let headers: string[] = [];
  let rows: Array<Array<string | number>> = [];

  if (params.type === "students") {
    title = "Official Student Master & Credential Status Report";
    headers = ["S.No", "Reg No", "Full Name", "Dept", "Year/Sem", "Section", "Group", "Profile Done", "Status"];
    const students = await prisma.studentMaster.findMany({
      orderBy: { registrationNumber: "asc" },
      take: 1000,
      select: {
        registrationNumber: true,
        fullName: true,
        department: true,
        year: true,
        semester: true,
        section: true,
        group: true,
        profileCompleted: true,
        isActive: true,
      },
    });
    rows = students.map((s, idx) => [
      idx + 1,
      s.registrationNumber,
      s.fullName,
      s.department || "-",
      `${s.year}/${s.semester}`,
      s.section || "-",
      s.group,
      s.profileCompleted ? "Yes" : "No",
      s.isActive ? "Active" : "Suspended",
    ]);
  } else if (params.type === "allocations") {
    title = "Official Laboratory Allocations Report";
    headers = ["S.No", "Reg No", "Student Name", "Group", "Subject Code", "Subject Name", "Faculty"];
    let facultyFilter: string | undefined;
    if (params.facultyUserId) {
      const ctx = await resolveFacultyContext(params.facultyUserId);
      facultyFilter = ctx.facultyMaster?.id;
    }
    const allocs = await prisma.labAllocation.findMany({
      where: {
        isActive: true,
        ...(facultyFilter ? { facultyId: facultyFilter } : {}),
      },
      orderBy: [{ student: { registrationNumber: "asc" } }, { subjectCode: "asc" }],
      take: 2000,
      include: {
        student: { select: { registrationNumber: true, fullName: true, group: true } },
        faculty: { select: { fullName: true, employeeId: true } },
      },
    });
    rows = allocs.map((a, idx) => [
      idx + 1,
      a.student.registrationNumber,
      a.student.fullName,
      a.student.group,
      a.subjectCode,
      a.subjectName,
      a.faculty.fullName || a.faculty.employeeId,
    ]);
  } else if (params.type === "marks") {
    title = "Academic Laboratory Marks Report";
    headers = ["S.No", "Reg No", "Student Name", "Problem", "Language", "Status", "Score"];
    const subs = await prisma.submission.findMany({
      orderBy: { submittedAt: "desc" },
      take: 1000,
      include: {
        user: { select: { registrationNumber: true, fullName: true } },
        problem: { select: { title: true } },
      },
    });
    rows = subs.map((s, idx) => [
      idx + 1,
      s.user.registrationNumber || "-",
      s.user.fullName || "-",
      s.problem?.title || "-",
      s.language,
      s.status,
      s.score ?? 0,
    ]);
  } else if (params.type === "attendance") {
    title = "Laboratory Session Attendance Report";
    headers = ["S.No", "Reg No", "Schedule ID", "Status", "Marked At"];
    const att = await prisma.attendance.findMany({
      orderBy: { createdAt: "desc" },
      take: 1000,
      include: {
        student: { select: { registrationNumber: true } },
      },
    });
    rows = att.map((a, idx) => [
      idx + 1,
      a.student.registrationNumber || a.studentId,
      a.labScheduleId,
      a.status,
      (a.markedAt || a.createdAt).toISOString(),
    ]);
  } else if (params.type === "violations") {
    title = "Anti-Cheating Violation Report";
    headers = ["S.No", "Student Name", "Reg No", "Year", "Semester", "Section", "Group", "Subject", "Session Type", "Question", "Violation Type", "Severity", "Recorded At (IST)", "Review Status", "Reviewer", "Review Reason", "Suspension Expiry"];
    const violations = await prisma.violation.findMany({
      orderBy: { createdAt: "desc" },
      take: 2000,
      include: {
        student: {
          include: {
            user: { select: { fullName: true, registrationNumber: true, year: true, semester: true, section: true } },
          },
        },
        labSchedule: { select: { title: true, subject: { select: { name: true } } } },
      },
    });
    // Fetch reviewer names separately since reviewedBy is a userId string, not a relation
    const reviewerIds = Array.from(new Set(violations.map((v) => v.reviewedBy).filter((id): id is string => Boolean(id))));
    const reviewers = reviewerIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: reviewerIds } },
          select: { id: true, fullName: true },
        })
      : [];
    const reviewerMap = new Map(reviewers.map((r) => [r.id, r.fullName]));
    rows = violations.map((v, idx) => {
      const user = v.student?.user;
      const sessionType = v.labSchedule ? "LAB" : v.contestId ? "CONTEST" : "PRACTICE";
      const subject = v.labSchedule?.subject?.name || "-";
      const sessionTitle = v.labSchedule?.title || (v.contestId ? "Contest" : "-");
      const suspensionExpiry = v.reviewStatus === "CONFIRMED" ? "+24 hours from review" : "-";
      return [
        idx + 1,
        user?.fullName || "Student",
        user?.registrationNumber || "-",
        user?.year || "-",
        user?.semester || "-",
        user?.section || "-",
        "-",
        subject,
        sessionType,
        sessionTitle,
        v.type,
        v.severity,
        v.createdAt?.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) || "-",
        v.reviewStatus === "CONFIRMED" ? "APPROVED" : v.reviewStatus === "DISMISSED" ? "DENIED" : "PENDING",
        reviewerMap.get(v.reviewedBy || "") || "-",
        v.reviewNotes || "-",
        suspensionExpiry,
      ];
    });
  } else {
    title = "Community Contribution Leaderboard Report";
    headers = ["S.No", "Name", "Reg No", "Role", "Points"];
    const ledger = await prisma.communityPointsLedger.groupBy({
      by: ["userId"],
      _sum: { points: true },
      orderBy: { _sum: { points: "desc" } },
      take: 100,
    });
    const users = await prisma.user.findMany({
      where: { id: { in: ledger.map((l) => l.userId) } },
      select: { id: true, fullName: true, registrationNumber: true, role: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u]));
    rows = ledger.map((l, idx) => {
      const u = userMap.get(l.userId);
      return [
        idx + 1,
        u?.fullName || "User",
        u?.registrationNumber || "-",
        u?.role || "STUDENT",
        l._sum.points || 0,
      ];
    });
  }

  const escapeCsv = (v: string | number) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  if (params.format === "csv") {
    const csvLines = [
      headers.map(escapeCsv).join(","),
      ...rows.map((r) => r.map(escapeCsv).join(",")),
    ].join("\r\n");
    return {
      buffer: Buffer.from(csvLines, "utf8"),
      mimeType: "text/csv; charset=utf-8",
      filename: `rgmcse-${params.type}-report.csv`,
    };
  }

  if (params.format === "xlsx") {
    try {
      const ExcelJS = loadExcelJS();
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet("Report", {
        views: [{ state: "frozen", ySplit: 4 }],
      });
      sheet.addRow(["Rajeev Gandhi Memorial College of Engineering & Technology (RGMCET) — CSE"]);
      sheet.addRow([title]);
      sheet.addRow([`Generated: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST | Total Rows: ${rows.length}`]);
      sheet.addRow([]);
      const headerRow = sheet.addRow(headers);
      headerRow.font = { bold: true };
      headerRow.eachCell((cell: any) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
        cell.border = {
          top: { style: "thin" },
          left: { style: "thin" },
          bottom: { style: "thin" },
          right: { style: "thin" },
        };
      });
      for (const r of rows) {
        const added = sheet.addRow(r);
        added.eachCell((cell: any) => {
          cell.border = {
            top: { style: "thin" },
            left: { style: "thin" },
            bottom: { style: "thin" },
            right: { style: "thin" },
          };
        });
      }
      sheet.columns.forEach((col: any) => {
        col.width = 20;
      });
      const arrayBuffer = await workbook.xlsx.writeBuffer();
      return {
        buffer: Buffer.from(arrayBuffer),
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename: `rgmcse-${params.type}-report.xlsx`,
      };
    } catch {
      const csvLines = [
        headers.map(escapeCsv).join(","),
        ...rows.map((r) => r.map(escapeCsv).join(",")),
      ].join("\r\n");
      return {
        buffer: Buffer.from(csvLines, "utf8"),
        mimeType: "text/csv; charset=utf-8",
        filename: `rgmcse-${params.type}-report.csv`,
      };
    }
  }

  // Landscape bordered PDF generation via pdfkit
  const PDFDocument = loadPDFDocument();
  const doc = new PDFDocument({ margin: 36, size: "A4", layout: "landscape" });
  const chunks: Buffer[] = [];
  return new Promise((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => {
      resolve({
        buffer: Buffer.concat(chunks),
        mimeType: "application/pdf",
        filename: `rgmcse-${params.type}-report.pdf`,
      });
    });
    doc.on("error", reject);

    const drawHeader = () => {
      doc.font("Helvetica-Bold").fontSize(13).fillColor("#111827").text(
        "Rajeev Gandhi Memorial College of Engineering & Technology (RGMCET)",
        { align: "center" }
      );
      doc.font("Helvetica").fontSize(9.5).fillColor("#374151").text(
        "Department of Computer Science and Engineering — RGMCSE Compiler",
        { align: "center" }
      );
      doc.font("Helvetica-Bold").fontSize(11).fillColor("#111827").text(title, { align: "center" });
      doc.font("Helvetica").fontSize(8).fillColor("#6B7280").text(
        `Generated: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST | Total Records: ${rows.length}`,
        { align: "center" }
      );
      doc.moveDown(0.7);
    };

    const pageW = doc.page.width - 72;
    const colW = pageW / Math.max(1, headers.length);
    const drawTableRow = (vals: Array<string | number>, isHeader: boolean, y: number) => {
      const h = isHeader ? 20 : 18;
      if (isHeader) {
        doc.rect(36, y, pageW, h).fillAndStroke("#E5E7EB", "#9CA3AF");
        doc.font("Helvetica-Bold").fontSize(8).fillColor("#111827");
      } else {
        doc.rect(36, y, pageW, h).stroke("#D1D5DB");
        doc.font("Helvetica").fontSize(7.5).fillColor("#1F2937");
      }
      vals.forEach((v, idx) => {
        doc.text(String(v ?? "-"), 40 + idx * colW, y + 5, {
          width: colW - 8,
          height: h - 4,
          ellipsis: true,
        });
      });
      return y + h;
    };

    drawHeader();
    let y = doc.y;
    y = drawTableRow(headers, true, y);
    for (const r of rows.slice(0, 300)) {
      if (y > doc.page.height - 60) {
        doc.addPage();
        drawHeader();
        y = drawTableRow(headers, true, doc.y);
      }
      y = drawTableRow(r, false, y);
    }
    if (rows.length > 300) {
      doc.moveDown(0.6).fontSize(8).fillColor("#6B7280").text(
        `Showing first 300 of ${rows.length} rows. Use Excel export for full dataset.`
      );
    }
    doc.end();
  });
}

// =============================================================================
// HOD FACULTY CREDENTIALS MANAGEMENT
// =============================================================================

async function verifyAdminReauth(adminUserId: string, adminPassword: string) {
  if (!adminPassword) {
    throw new ApiError("Administrator password is required to authorize this action.", 400);
  }
  const admin = await prisma.user.findUnique({
    where: { id: adminUserId },
    select: { id: true, passwordHash: true, role: true },
  });
  if (!admin || !admin.passwordHash) {
    throw new ApiError("Administrator account not found", 404);
  }
  const ok = await argon2.verify(admin.passwordHash, adminPassword);
  if (!ok) {
    throw new ApiError("Administrator reauthentication failed. Invalid password.", 403);
  }
}

export async function listHodFacultyCredentials() {
  const [facultyList, allocations, users] = await Promise.all([
    prisma.facultyMaster.findMany({
      where: { isActive: true },
      orderBy: { employeeId: "asc" },
    }),
    prisma.labAllocation.findMany({
      where: { isActive: true },
      select: { facultyId: true, subjectCode: true, subjectName: true, section: true, group: true },
    }),
    prisma.user.findMany({
      where: { role: "FACULTY", deletedAt: null },
      select: { id: true, email: true, status: true, isSuspended: true, lastLoginAt: true },
    }),
  ]);

  const userByEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));

  return facultyList.map((f) => {
    const fAllocs = allocations.filter((a) => a.facultyId === f.id);
    const subjects = Array.from(new Set(fAllocs.map((a) => `${a.subjectCode} (${a.subjectName})`)));
    const sections = Array.from(new Set(fAllocs.map((a) => a.section).filter(Boolean)));
    const groups = Array.from(new Set(fAllocs.map((a) => a.group)));
    const linkedUser = f.email ? userByEmail.get(f.email.toLowerCase()) : undefined;

    return {
      id: f.id,
      employeeId: f.employeeId,
      fullName: f.fullName,
      title: f.title,
      email: f.email,
      department: f.department || "CSE",
      isActive: f.isActive,
      assignedSubjects: subjects,
      assignedSections: sections,
      assignedGroups: groups,
      studentCount: fAllocs.length,
      credentialConfigured: Boolean(linkedUser),
      accountStatus: linkedUser
        ? linkedUser.isSuspended || linkedUser.status === "SUSPENDED"
          ? "SUSPENDED"
          : "ACTIVE"
        : "NOT_CONFIGURED",
      lastLoginAt: linkedUser?.lastLoginAt || null,
    };
  });
}

export async function provisionOrResetFacultyCredential(params: {
  facultyId: string;
  adminUserId: string;
  adminPassword: string;
  mode: "create" | "reset";
}) {
  await verifyAdminReauth(params.adminUserId, params.adminPassword);

  const faculty = await prisma.facultyMaster.findUnique({ where: { id: params.facultyId } });
  if (!faculty) throw new ApiError("Faculty record not found", 404);
  if (!faculty.email) throw new ApiError("Faculty record has no authorized institutional email", 400);

  const tempPassword = `Cnx!${crypto.randomBytes(6).toString("base64url")}9`;
  const passwordHash = await argon2.hash(tempPassword);

  const existing = await prisma.user.findFirst({
    where: { email: { equals: faculty.email, mode: "insensitive" } },
  });

  if (params.mode === "create" && existing) {
    throw new ApiError("Login credentials already exist for this faculty member. Use Reset Password instead.", 409);
  }

  let userId: string;
  if (existing) {
    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: { passwordHash, status: "ACTIVE", isSuspended: false },
    });
    userId = updated.id;
    await revokeAllUserSessions(userId);
  } else {
    const created = await prisma.user.create({
      data: {
        email: faculty.email,
        passwordHash,
        fullName: faculty.fullName,
        role: "FACULTY",
        status: "ACTIVE",
        emailVerified: true,
        department: faculty.department || "CSE",
      },
    });
    userId = created.id;
  }

  await prisma.auditLog.create({
    data: {
      actorId: params.adminUserId,
      action: params.mode === "create" ? "FACULTY_CREDENTIAL_CREATED" : "FACULTY_PASSWORD_RESET",
      resource: "FacultyMaster",
      resourceId: faculty.id,
      details: { employeeId: faculty.employeeId, userId },
    },
  });

  // Returned ONCE to authorized HOD; never stored in plaintext
  return {
    employeeId: faculty.employeeId,
    fullName: faculty.fullName,
    email: faculty.email,
    temporaryPassword: tempPassword,
  };
}

export async function setFacultyAccountStatus(params: {
  facultyId: string;
  adminUserId: string;
  adminPassword: string;
  active: boolean;
}) {
  await verifyAdminReauth(params.adminUserId, params.adminPassword);

  const faculty = await prisma.facultyMaster.findUnique({ where: { id: params.facultyId } });
  if (!faculty) throw new ApiError("Faculty record not found", 404);

  await prisma.facultyMaster.update({
    where: { id: faculty.id },
    data: { isActive: params.active },
  });

  if (faculty.email) {
    const user = await prisma.user.findFirst({
      where: { email: { equals: faculty.email, mode: "insensitive" } },
    });
    if (user) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          isSuspended: !params.active,
          status: params.active ? "ACTIVE" : "SUSPENDED",
        },
      });
      if (!params.active) await revokeAllUserSessions(user.id);
    }
  }

  await prisma.auditLog.create({
    data: {
      actorId: params.adminUserId,
      action: params.active ? "FACULTY_ACTIVATED" : "FACULTY_SUSPENDED",
      resource: "FacultyMaster",
      resourceId: faculty.id,
      details: { employeeId: faculty.employeeId },
    },
  });

  return { employeeId: faculty.employeeId, active: params.active };
}

export async function revokeFacultySessions(facultyId: string, adminUserId: string) {
  const faculty = await prisma.facultyMaster.findUnique({ where: { id: facultyId } });
  if (!faculty || !faculty.email) throw new ApiError("Faculty record not found", 404);

  const user = await prisma.user.findFirst({
    where: { email: { equals: faculty.email, mode: "insensitive" } },
  });
  if (!user) throw new ApiError("No login identity found for this faculty member", 404);

  await revokeAllUserSessions(user.id);
  await prisma.auditLog.create({
    data: {
      actorId: adminUserId,
      action: "FACULTY_SESSIONS_REVOKED",
      resource: "FacultyMaster",
      resourceId: faculty.id,
      details: { employeeId: faculty.employeeId },
    },
  });
  return { revoked: true, employeeId: faculty.employeeId };
}

export async function getHodAllocationReconciliation() {
  const [students, facultyList, activeAllocs] = await Promise.all([
    prisma.studentMaster.findMany({
      where: { isActive: true },
      select: { id: true, registrationNumber: true, fullName: true, group: true, section: true },
    }),
    prisma.facultyMaster.findMany({
      where: { isActive: true },
      select: { id: true, employeeId: true, title: true, fullName: true, email: true },
    }),
    prisma.labAllocation.findMany({
      where: { isActive: true },
      include: {
        student: { select: { registrationNumber: true, fullName: true, group: true } },
        faculty: { select: { id: true, employeeId: true, title: true, fullName: true } },
      },
    }),
  ]);

  const allocsByStudent = new Map<string, typeof activeAllocs>();
  const allocsByFaculty = new Map<string, number>();
  const groupMismatches: Array<{ registrationNumber: string; subjectCode: string; allocGroup: string; studentGroup: string }> = [];
  const duplicateAssignments: Array<{ registrationNumber: string; subjectCode: string; count: number }> = [];

  for (const a of activeAllocs) {
    const arr = allocsByStudent.get(a.studentId) || [];
    arr.push(a);
    allocsByStudent.set(a.studentId, arr);
    allocsByFaculty.set(a.facultyId, (allocsByFaculty.get(a.facultyId) || 0) + 1);
    if (a.student?.group && a.group !== a.student.group) {
      groupMismatches.push({
        registrationNumber: a.student.registrationNumber,
        subjectCode: a.subjectCode,
        allocGroup: a.group,
        studentGroup: a.student.group,
      });
    }
  }

  const unassignedStudents: Array<{ registrationNumber: string; fullName: string; missingSubjects: string[] }> = [];
  for (const s of students) {
    const sAllocs = allocsByStudent.get(s.id) || [];
    const mlCount = sAllocs.filter((a) => a.subjectCode === "ML").length;
    const cnsCount = sAllocs.filter((a) => a.subjectCode === "CNS").length;
    const missing: string[] = [];
    if (mlCount === 0) missing.push("ML");
    if (cnsCount === 0) missing.push("CNS");
    if (missing.length > 0) {
      unassignedStudents.push({ registrationNumber: s.registrationNumber, fullName: s.fullName, missingSubjects: missing });
    }
    if (mlCount > 1) duplicateAssignments.push({ registrationNumber: s.registrationNumber, subjectCode: "ML", count: mlCount });
    if (cnsCount > 1) duplicateAssignments.push({ registrationNumber: s.registrationNumber, subjectCode: "CNS", count: cnsCount });
  }

  const facultyWithoutStudents = facultyList
    .filter((f) => (allocsByFaculty.get(f.id) || 0) === 0)
    .map((f) => ({ employeeId: f.employeeId, name: formatFacultyName(f.title, f.fullName), email: f.email }));

  const placeholderFaculty = facultyList
    .filter((f) => !f.email || f.email.endsWith("@college.edu") || /^EMP100\d$/i.test(f.employeeId))
    .map((f) => ({ employeeId: f.employeeId, name: formatFacultyName(f.title, f.fullName), email: f.email }));

  return {
    counts: {
      totalStudents: students.length,
      totalFaculty: facultyList.length,
      totalActiveAllocations: activeAllocs.length,
      unassignedStudentsCount: unassignedStudents.length,
      duplicateAssignmentsCount: duplicateAssignments.length,
      facultyWithoutStudentsCount: facultyWithoutStudents.length,
      groupMismatchesCount: groupMismatches.length,
      placeholderFacultyCount: placeholderFaculty.length,
    },
    unassignedStudents: unassignedStudents.slice(0, 100),
    duplicateAssignments,
    facultyWithoutStudents,
    groupMismatches: groupMismatches.slice(0, 100),
    placeholderFaculty,
  };
}

export async function createHodFacultyWithAllocations(
  adminUserId: string,
  payload: {
    fullName: string;
    employeeId?: string;
    email: string;
    password: string;
    confirmPassword?: string;
    department?: string;
    designation?: string;
    academicYear?: string;
    year?: number;
    semester?: number;
    status?: "ACTIVE" | "INACTIVE";
    allocations?: Array<{
      subjectCode: string;
      subjectName?: string;
      section: string;
      group?: string;
      year?: number;
      semester?: number;
    }>;
  }
) {
  const fullName = payload.fullName?.trim();
  const email = payload.email?.trim().toLowerCase();
  const password = payload.password || "";
  if (!fullName || fullName.length < 2) throw new ApiError("Faculty full name is required", 400);
  if (!email || !email.includes("@")) throw new ApiError("Valid institutional email is required", 400);
  if (password.length < 8) throw new ApiError("Temporary password must be at least 8 characters", 400);
  if (payload.confirmPassword !== undefined && payload.confirmPassword !== password) {
    throw new ApiError("Password and confirm password do not match", 400);
  }

  const employeeId = (
    payload.employeeId?.trim() || `FAC${Math.floor(100000 + Math.random() * 899999)}`
  ).toUpperCase();

  const [dupUser, dupFac] = await Promise.all([
    prisma.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } }),
    prisma.facultyMaster.findFirst({
      where: {
        OR: [
          { email: { equals: email, mode: "insensitive" } },
          { employeeId: { equals: employeeId, mode: "insensitive" } },
        ],
      },
      select: { id: true },
    }),
  ]);
  if (dupUser || dupFac) {
    throw new ApiError("A faculty account with this email or Faculty ID already exists", 409);
  }

  const passwordHash = await argon2.hash(password);
  const dept = payload.department?.trim() || "CSE";
  const designation = payload.designation?.trim() || "Assistant Professor";
  const isActive = payload.status !== "INACTIVE";
  const acadYear = payload.academicYear?.trim() || "2026-2027";
  const defaultYear = payload.year || 3;
  const defaultSem = payload.semester || 2;

  const deptRecord = await prisma.department.findFirst({ where: { code: "CSE" }, select: { id: true } });

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        passwordHash,
        fullName,
        role: "FACULTY",
        status: isActive ? "ACTIVE" : "SUSPENDED",
        isSuspended: !isActive,
        mustChangePassword: true,
        emailVerified: true,
        department: dept,
        registrationNumber: employeeId,
      },
      select: { id: true, email: true, fullName: true, role: true, status: true, registrationNumber: true },
    });

    const facultyMaster = await tx.facultyMaster.create({
      data: {
        employeeId,
        fullName,
        email,
        department: dept,
        designation,
        isActive,
      },
    });

    if (deptRecord) {
      await tx.facultyProfile.create({
        data: {
          userId: user.id,
          employeeId,
          departmentId: deptRecord.id,
          designation,
          isActive,
        },
      });
    }

    // Faculty-driven policy: record authorized FacultySubjectAssignment rows ONLY.
    // Do NOT automatically enroll students based on StudentMaster.section!
    let assignedStudentCount = 0;
    for (const alloc of payload.allocations || []) {
      const subCode = String(alloc.subjectCode || "").trim().toUpperCase();
      const sec = String(alloc.section || "").trim().toUpperCase();
      const grp = String(alloc.group || "A").trim().toUpperCase() === "B" ? "B" : "A";
      const yr = alloc.year || defaultYear;
      const sem = alloc.semester || defaultSem;
      if (!subCode || !sec) continue;
      const subName =
        alloc.subjectName?.trim() ||
        (subCode === "ML" ? "Machine Learning Lab" : subCode === "CNS" ? "Cryptography & Network Security Lab" : subCode);
      await tx.facultySubjectAssignment
        .upsert({
          where: {
            facultyId_subjectCode_academicYear_year_semester_labSection: {
              facultyId: facultyMaster.id,
              subjectCode: subCode,
              academicYear: acadYear,
              year: yr,
              semester: sem,
              labSection: sec,
            },
          },
          create: {
            facultyId: facultyMaster.id,
            subjectCode: subCode,
            subjectName: subName,
            academicYear: acadYear,
            year: yr,
            semester: sem,
            labSection: sec,
            labGroup: grp as any,
            isActive: true,
          },
          update: { isActive: true, labGroup: grp as any, subjectName: subName },
        })
        .catch(() => {});
      assignedStudentCount += 0;
    }

    await tx.auditLog.create({
      data: {
        actorId: adminUserId,
        action: "FACULTY_CREATED_BY_HOD",
        resource: "FacultyMaster",
        resourceId: facultyMaster.id,
        details: { employeeId, email, fullName, assignedStudentCount },
      },
    });

    return { faculty: facultyMaster, user, assignedStudentCount };
  });

  return result;
}

export async function bulkImportHodFaculty(
  adminUserId: string,
  rows: Array<{
    fullName: string;
    employeeId?: string;
    email: string;
    designation?: string;
    department?: string;
    academicYear?: string;
    year?: number;
    semester?: number;
    subjectCode?: string;
    section?: string;
    group?: string;
  }>
) {
  let createdCount = 0;
  let skippedCount = 0;
  const rejectedRows: Array<{ row: number; reason: string; email?: string }> = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r.fullName?.trim() || !r.email?.trim() || !r.email.includes("@")) {
      rejectedRows.push({ row: i + 1, reason: "Missing valid Faculty Name or Email", email: r.email });
      continue;
    }
    try {
      const tempPassword = `Rgm!${crypto.randomBytes(6).toString("base64url")}9`;
      await createHodFacultyWithAllocations(adminUserId, {
        fullName: r.fullName,
        employeeId: r.employeeId,
        email: r.email,
        password: tempPassword,
        confirmPassword: tempPassword,
        department: r.department,
        designation: r.designation,
        academicYear: r.academicYear,
        year: r.year,
        semester: r.semester,
        allocations:
          r.subjectCode && r.section
            ? [{ subjectCode: r.subjectCode, section: r.section, group: r.group || "ALL", year: r.year, semester: r.semester }]
            : [],
      });
      createdCount += 1;
    } catch (err: any) {
      if (err?.statusCode === 409) {
        skippedCount += 1;
      } else {
        rejectedRows.push({ row: i + 1, reason: err?.message || "Import error", email: r.email });
      }
    }
  }

  return { createdCount, skippedCount, rejectedRows };
}

export async function reconcileOfficialFacultyAndAllocations(
  adminUserId: string,
  payload: {
    adminPassword: string;
    temporaryPassword: string;
    facultyAccounts: Array<{
      fullName: string;
      email: string;
      employeeId: string;
      assignments: Array<{ subjectCode: string; subjectName: string; section: string; group: "A" | "B" }>;
    }>;
    studentRoster: Array<{ registrationNumber: string; section: string; group: "A" | "B" }>;
  }
) {
  await verifyAdminReauth(adminUserId, payload.adminPassword);
  if (!payload.temporaryPassword || payload.temporaryPassword.length < 6) {
    throw new ApiError("Valid temporaryPassword is required", 400);
  }

  const passwordHash = await argon2.hash(payload.temporaryPassword);
  const deptRecord = await prisma.department.findFirst({ where: { code: "CSE" }, select: { id: true } });

  const summary = await prisma.$transaction(
    async (tx) => {
      // 1. Update StudentMaster sections (A1..A6) and groups (A/B) from verified roster
      let studentsUpdated = 0;
      const studentBySec = new Map<string, Array<{ id: string; batch: string; group: "A" | "B" }>>();
      const allStudents = await tx.studentMaster.findMany({
        where: { isActive: true, year: 3, semester: 2 },
        select: { id: true, registrationNumber: true, batch: true, section: true, group: true },
      });
      const studentByReg = new Map(allStudents.map((s) => [s.registrationNumber.toUpperCase(), s]));

      for (const r of payload.studentRoster || []) {
        const reg = r.registrationNumber.trim().toUpperCase();
        const st = studentByReg.get(reg);
        if (!st) continue;
        const sec = r.section.trim().toUpperCase();
        const grp = r.group;
        if (st.section !== sec || st.group !== grp) {
          await tx.studentMaster.update({
            where: { id: st.id },
            data: { section: sec, group: grp as any },
          });
          studentsUpdated += 1;
        }
        if (!studentBySec.has(sec)) studentBySec.set(sec, []);
        studentBySec.get(sec)!.push({ id: st.id, batch: st.batch || "2024", group: grp });
      }

      // 2. Provision the 10 official faculty accounts idempotently (never reset existing passwords)
      const officialEmails = new Set(payload.facultyAccounts.map((f) => f.email.trim().toLowerCase()));
      const officialEmpIds = new Set(payload.facultyAccounts.map((f) => f.employeeId.trim().toUpperCase()));
      const facultyMasterByEmail = new Map<string, string>();
      let facultyCreated = 0;

      for (const f of payload.facultyAccounts) {
        const email = f.email.trim().toLowerCase();
        const empId = f.employeeId.trim().toUpperCase();
        const fullName = f.fullName.trim();

        let existingUser = await tx.user.findFirst({
          where: { email: { equals: email, mode: "insensitive" } },
        });
        if (!existingUser) {
          existingUser = await tx.user.create({
            data: {
              email,
              passwordHash,
              fullName,
              role: "FACULTY",
              status: "ACTIVE",
              isSuspended: false,
              mustChangePassword: true,
              emailVerified: true,
              department: "CSE",
              registrationNumber: empId,
            },
          });
          facultyCreated += 1;
        } else if (existingUser.role === "FACULTY") {
          await tx.user.update({
            where: { id: existingUser.id },
            data: { fullName, status: "ACTIVE", isSuspended: false, registrationNumber: empId },
          });
        }

        const existingFm = await tx.facultyMaster.findFirst({
          where: {
            OR: [
              { email: { equals: email, mode: "insensitive" } },
              { employeeId: { equals: empId, mode: "insensitive" } },
            ],
          },
        });
        let fmId: string;
        if (existingFm) {
          await tx.facultyMaster.update({
            where: { id: existingFm.id },
            data: { fullName, email, employeeId: empId, department: "CSE", isActive: true },
          });
          fmId = existingFm.id;
        } else {
          const createdFm = await tx.facultyMaster.create({
            data: { employeeId: empId, fullName, email, department: "CSE", designation: "Faculty", isActive: true },
          });
          fmId = createdFm.id;
        }
        facultyMasterByEmail.set(email, fmId);

        if (deptRecord) {
          const existingFp = await tx.facultyProfile.findUnique({ where: { userId: existingUser.id } });
          if (!existingFp) {
            await tx.facultyProfile.create({
              data: { userId: existingUser.id, employeeId: empId, departmentId: deptRecord.id, isActive: true },
            });
          }
        }
      }

      // 3. Deactivate placeholder/non-official faculty & old 3-2 LabAllocations (preserve history!)
      const allFm = await tx.facultyMaster.findMany({ select: { id: true, email: true, employeeId: true } });
      const placeholderFmIds = allFm
        .filter((fm) => !officialEmails.has((fm.email || "").toLowerCase()) && !officialEmpIds.has(fm.employeeId.toUpperCase()))
        .map((fm) => fm.id);
      if (placeholderFmIds.length > 0) {
        await tx.facultyMaster.updateMany({
          where: { id: { in: placeholderFmIds } },
          data: { isActive: false },
        });
      }
      const allFacUsers = await tx.user.findMany({ where: { role: "FACULTY" }, select: { id: true, email: true } });
      const placeholderUserIds = allFacUsers
        .filter((u) => !officialEmails.has(u.email.toLowerCase()))
        .map((u) => u.id);
      if (placeholderUserIds.length > 0) {
        await tx.user.updateMany({
          where: { id: { in: placeholderUserIds } },
          data: { status: "SUSPENDED", isSuspended: true },
        });
        await tx.facultyProfile.updateMany({
          where: { userId: { in: placeholderUserIds } },
          data: { isActive: false },
        });
      }
      const activeSectionCodes = Array.from(new Set(payload.studentRoster.map((r) => r.section.trim().toUpperCase())));
      if (activeSectionCodes.length > 0) {
        await tx.section.updateMany({
          where: { code: { notIn: activeSectionCodes }, isActive: true },
          data: { isActive: false },
        });
      }

      // Faculty-driven policy: preserve existing verified LabAllocation rows!
      // Only update/upsert FacultySubjectAssignment authorizations below.
      let allocationsCreated = 0;
      for (const f of payload.facultyAccounts) {
        const fmId = facultyMasterByEmail.get(f.email.trim().toLowerCase());
        if (!fmId) continue;
        for (const a of f.assignments) {
          const sec = a.section.toUpperCase();
          const subCode = a.subjectCode.toUpperCase();
          // Faculty-driven policy: record authorized FacultySubjectAssignment only.
          // NEVER automatically copy/overwrite LabAllocation rows using StudentMaster.section!
          await tx.facultySubjectAssignment
            .upsert({
              where: {
                facultyId_subjectCode_academicYear_year_semester_labSection: {
                  facultyId: fmId,
                  subjectCode: subCode,
                  academicYear: "2026-2027",
                  year: 3,
                  semester: 2,
                  labSection: sec,
                },
              },
              create: {
                facultyId: fmId,
                subjectCode: subCode,
                subjectName: a.subjectName,
                academicYear: "2026-2027",
                year: 3,
                semester: 2,
                labSection: sec,
                labGroup: a.group as any,
                isActive: true,
              },
              update: { isActive: true, labGroup: a.group as any, subjectName: a.subjectName },
            })
            .catch(() => {});
          allocationsCreated += 0;
        }
      }

      await tx.auditLog.create({
        data: {
          actorId: adminUserId,
          action: "OFFICIAL_FACULTY_RECONCILED",
          resource: "FacultyMaster",
          details: { studentsUpdated, facultyCreated, allocationsCreated },
        },
      });

      return { studentsUpdated, facultyCreated, allocationsCreated, placeholdersDeactivated: placeholderFmIds.length };
    },
    { timeout: 60000 }
  );

  await invalidateCachePrefix("hod:").catch(() => {});
  await invalidateCachePrefix("leaderboard:").catch(() => {});
  return summary;
}
