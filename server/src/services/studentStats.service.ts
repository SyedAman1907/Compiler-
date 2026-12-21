import { Prisma, SubmissionStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";

/**
 * Centralized statistics service for student academic data.
 * All counting logic lives here to ensure consistency across
 * dashboard, leaderboards, faculty views, admin views, and reports.
 *
 * Key invariant: problemsSolved counts UNIQUE problemIds with at least
 * one ACCEPTED submission, scoped to the authenticated student.
 * Multiple accepted submissions for the same problem count as ONE solved problem.
 */

interface StudentStats {
  problemsSolved: number;
  totalSubmissions: number;
  acceptedSubmissions: number;
  practiceSolved: number;
  communityPoints: number;
  attendancePercentage: number;
  attendanceCount: number;
  totalSessionsAttended: number;
  totalMarks: number;
  maxMarks: number;
  easySolved: number;
  mediumSolved: number;
  hardSolved: number;
  acceptanceRate: number;
}

/**
 * Compute authoritative statistics for a student.
 * Uses COUNT(DISTINCT problemId) for accepted submissions to avoid
 * double-counting when a student submits the same problem multiple times.
 */
export async function getStudentStats(userId: string): Promise<StudentStats> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, studentProfile: { select: { id: true } } },
  });
  const studentProfileId = user?.studentProfile?.id;
  if (!studentProfileId) {
    return emptyStats();
  }

  // 1. Total submissions (all)
  const totalSubmissions = await prisma.submission.count({ where: { userId } });

  // 2. Accepted submissions (all, not unique)
  const acceptedSubmissions = await prisma.submission.count({
    where: { userId, status: SubmissionStatus.ACCEPTED },
  });

  // 3. UNIQUE problems solved - distinct canonical target (problemId or questionId) for ACCEPTED submissions
  const acceptedTargets = await prisma.submission.findMany({
    where: {
      userId,
      status: SubmissionStatus.ACCEPTED,
      OR: [{ problemId: { not: null } }, { questionId: { not: null } }],
    },
    select: { problemId: true, questionId: true },
  });

  const uniqueProblemIds = new Set<string>();
  const uniqueQuestionIds = new Set<string>();
  const canonicalSolved = new Set<string>();
  for (const row of acceptedTargets) {
    if (row.problemId) {
      uniqueProblemIds.add(row.problemId);
      canonicalSolved.add(`p:${row.problemId}`);
    } else if (row.questionId) {
      uniqueQuestionIds.add(row.questionId);
      canonicalSolved.add(`q:${row.questionId}`);
    }
  }
  const problemsSolved = canonicalSolved.size;

  // 4. Difficulty breakdown - count unique solved problems/questions per difficulty
  const [problemsWithDifficulty, questionsWithDifficulty] = await Promise.all([
    uniqueProblemIds.size > 0
      ? prisma.problem.findMany({
          where: { id: { in: Array.from(uniqueProblemIds) } },
          select: { id: true, difficulty: true },
        })
      : Promise.resolve([]),
    uniqueQuestionIds.size > 0
      ? prisma.question.findMany({
          where: { id: { in: Array.from(uniqueQuestionIds) } },
          select: { id: true, difficulty: true },
        })
      : Promise.resolve([]),
  ]);

  let easySolved = 0;
  let mediumSolved = 0;
  let hardSolved = 0;
  for (const p of problemsWithDifficulty) {
    if (p.difficulty === "EASY") easySolved++;
    else if (p.difficulty === "MEDIUM") mediumSolved++;
    else if (p.difficulty === "HARD") hardSolved++;
  }
  for (const q of questionsWithDifficulty) {
    if (q.difficulty === "EASY") easySolved++;
    else if (q.difficulty === "MEDIUM") mediumSolved++;
    else if (q.difficulty === "HARD") hardSolved++;
  }

  // 5. Practice problems solved (unique)
  const practiceSolved = await prisma.practiceProgress.count({
    where: { studentId: studentProfileId, status: "COMPLETED" },
  });

  // 6. Community points
  const pointsAgg = await prisma.communityPointsLedger.aggregate({
    where: { userId },
    _sum: { points: true },
  });
  const communityPoints = pointsAgg._sum.points || 0;

  // 7. Attendance
  const attendanceRecords = await prisma.attendance.findMany({
    where: { studentId: studentProfileId },
  });
  const presentCount = attendanceRecords.filter(
    (a) => a.status === "PRESENT" || a.status === "LATE"
  ).length;
  const attendancePct =
    attendanceRecords.length > 0 ? Math.round((presentCount / attendanceRecords.length) * 100) : 0;

  // 8. Lab scores - marks from labScore (best score per problem)
  const labScores = await prisma.labScore.findMany({
    where: { studentId: studentProfileId },
  });
  const totalMarks = labScores.reduce((acc, s) => acc + (s.bestScore || 0), 0);
  const maxMarks = labScores.length * 100;

  return {
    problemsSolved,
    totalSubmissions,
    acceptedSubmissions,
    practiceSolved,
    communityPoints,
    attendancePercentage: attendancePct,
    attendanceCount: presentCount,
    totalSessionsAttended: attendanceRecords.length,
    totalMarks,
    maxMarks,
    easySolved,
    mediumSolved,
    hardSolved,
    acceptanceRate:
      totalSubmissions > 0 ? Math.round((acceptedSubmissions / totalSubmissions) * 100) : 0,
  };
}

function emptyStats(): StudentStats {
  return {
    problemsSolved: 0,
    totalSubmissions: 0,
    acceptedSubmissions: 0,
    practiceSolved: 0,
    communityPoints: 0,
    attendancePercentage: 0,
    attendanceCount: 0,
    totalSessionsAttended: 0,
    totalMarks: 0,
    maxMarks: 0,
    easySolved: 0,
    mediumSolved: 0,
    hardSolved: 0,
    acceptanceRate: 0,
  };
}

/**
 * Reconcile StudentProfile.problemsSolved against actual accepted submissions.
 * Idempotent: safe to run multiple times. Corrects inflated historical statistics.
 * Only updates StudentProfile if the stored value differs from the computed value.
 */
export async function reconcileStudentSolvedProblems(userId: string): Promise<{
  updated: boolean;
  previous: number;
  current: number;
}> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, studentProfile: { select: { id: true, problemsSolved: true } } },
  });
  if (!user || !user.studentProfile) {
    return { updated: false, previous: 0, current: 0 };
  }

  const previous = user.studentProfile.problemsSolved;

  // Compute actual unique solved problems (canonical problemId or questionId)
  const acceptedRows = await prisma.submission.findMany({
    where: {
      userId,
      status: SubmissionStatus.ACCEPTED,
      OR: [{ problemId: { not: null } }, { questionId: { not: null } }],
    },
    select: { problemId: true, questionId: true },
  });
  const canonical = new Set<string>();
  for (const r of acceptedRows) {
    if (r.problemId) canonical.add(`p:${r.problemId}`);
    else if (r.questionId) canonical.add(`q:${r.questionId}`);
  }
  const current = canonical.size;

  if (previous === current) {
    return { updated: false, previous, current };
  }

  await prisma.studentProfile.update({
    where: { id: user.studentProfile.id },
    data: { problemsSolved: current },
  });

  logger.info("[StudentStats] Reconciled problemsSolved", {
    userId,
    previous,
    current,
  });

  return { updated: true, previous, current };
}

/**
 * Reconcile ALL students' solved problem counts.
 * Safe to run as a one-time migration or periodically.
 */
export async function reconcileAllStudents(): Promise<{
  totalStudents: number;
  updatedStudents: number;
  corrections: Array<{ userId: string; previous: number; current: number }>;
}> {
  const users = await prisma.user.findMany({
    where: { role: "STUDENT" },
    select: { id: true },
  });

  const corrections: Array<{ userId: string; previous: number; current: number }> = [];
  let updatedStudents = 0;

  for (const user of users) {
    const result = await reconcileStudentSolvedProblems(user.id);
    if (result.updated) {
      updatedStudents++;
      corrections.push({
        userId: result.previous === result.current ? user.id : user.id,
        previous: result.previous,
        current: result.current,
      });
    }
  }

  return {
    totalStudents: users.length,
    updatedStudents,
    corrections,
  };
}

export { getStudentStats as getStudentStatistics, emptyStats };
export type { StudentStats };
