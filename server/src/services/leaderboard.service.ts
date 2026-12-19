import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export async function getLeaderboard(contestId: string, filter: {
  groupBy?: "section" | "year" | "club" | "individual";
  page?: number;
  limit?: number;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 50, 200);
  const skip = (page - 1) * limit;

  const entries = await prisma.leaderboardEntry.findMany({
    where: { contestId },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          registrationNumber: true,
          section: true,
          year: true,
          department: true,
        },
      },
    },
    orderBy: [{ totalScore: "desc" }, { problemsSolved: "desc" }, { penaltyTime: "asc" }, { lastAcceptedAt: "asc" }],
    skip,
    take: limit,
  });

  const total = await prisma.leaderboardEntry.count({ where: { contestId } });

  // Hide registration number if leaderboard visibility hides it
  const contest = await prisma.contest.findUnique({
    where: { id: contestId },
    select: { leaderboardVisibility: true },
  });

  const data = entries.map((e, idx) => ({
    rank: e.rank || skip + idx + 1,
    userId: e.user.id,
    name: e.user.fullName,
    registrationNumber: contest?.leaderboardVisibility ? e.user.registrationNumber : undefined,
    section: e.user.section,
    year: e.user.year,
    department: e.user.department,
    problemsSolved: e.problemsSolved,
    totalScore: e.totalScore,
    submissionCount: e.submissionCount,
    penaltyTime: e.penaltyTime,
    lastAcceptedAt: e.lastAcceptedAt,
  }));

  return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getGlobalLeaderboard(filter: {
  groupBy?: "section" | "year" | "club";
  page?: number;
  limit?: number;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 50, 500);
  const skip = (page - 1) * limit;

  // Authoritative base dataset: all active official StudentMaster records (431+)
  const [students, total] = await Promise.all([
    prisma.studentMaster.findMany({
      where: { isActive: true },
      orderBy: [{ registrationNumber: "asc" }],
      skip,
      take: limit,
      select: {
        id: true,
        registrationNumber: true,
        fullName: true,
        section: true,
        group: true,
        year: true,
        department: true,
      },
    }),
    prisma.studentMaster.count({ where: { isActive: true } }),
  ]);

  const regNos = students.map((s) => s.registrationNumber);
  const users = await prisma.user.findMany({
    where: { registrationNumber: { in: regNos }, deletedAt: null },
    select: {
      id: true,
      registrationNumber: true,
      studentProfile: {
        select: { totalXp: true, level: true, problemsSolved: true, totalScore: true },
      },
    },
  });
  const userMap = new Map(users.map((u) => [u.registrationNumber, u]));

  const rows = students.map((s) => {
    const u = userMap.get(s.registrationNumber);
    const sp = u?.studentProfile;
    const solved = sp?.problemsSolved ?? 0;
    const score = sp?.totalScore ?? 0;
    return {
      userId: u?.id || s.id,
      name: s.fullName,
      registrationNumber: s.registrationNumber,
      section: s.section,
      group: s.group,
      year: s.year,
      department: s.department,
      totalXp: sp?.totalXp ?? 0,
      level: sp?.level ?? 1,
      problemsSolved: solved,
      totalScore: score,
      academicStatus: solved > 0 || score > 0 ? "Evaluated" : "Not Attempted",
    };
  });

  rows.sort((a, b) => b.totalScore - a.totalScore || b.problemsSolved - a.problemsSolved || a.registrationNumber.localeCompare(b.registrationNumber));

  const data = rows.map((r, idx) => ({
    rank: skip + idx + 1,
    ...r,
  }));

  return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function recalculateContestLeaderboard(contestId: string) {
  const entries = await prisma.leaderboardEntry.findMany({
    where: { contestId },
    orderBy: [{ totalScore: "desc" }, { problemsSolved: "desc" }, { penaltyTime: "asc" }, { lastAcceptedAt: "asc" }],
  });

  for (let i = 0; i < entries.length; i++) {
    await prisma.leaderboardEntry.update({
      where: { id: entries[i].id },
      data: { rank: i + 1 },
    });
  }

  return { message: "Leaderboard recalculated", entries: entries.length };
}
