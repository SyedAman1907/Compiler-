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
  const limit = Math.min(filter.limit || 50, 200);
  const skip = (page - 1) * limit;

  const profiles = await prisma.studentProfile.findMany({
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
    orderBy: { totalXp: "desc" },
    skip,
    take: limit,
  });

  const total = await prisma.studentProfile.count();

  const data = profiles.map((p, idx) => ({
    rank: skip + idx + 1,
    userId: p.user.id,
    name: p.user.fullName,
    registrationNumber: p.user.registrationNumber,
    section: p.user.section,
    year: p.user.year,
    department: p.user.department,
    totalXp: p.totalXp,
    level: p.level,
    problemsSolved: p.problemsSolved,
    totalScore: p.totalScore,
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
