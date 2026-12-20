import { Prisma, BattleStatus, BattleType, MatchmakingStatus, RatingDivision } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";
import {
  getOrCreateUserRating,
  updateRatingAfterBattle,
  getRatingHistory,
  getLeaderboard,
  computeEloUpdate,
  getDivision,
} from "@/features/rating/rating.service";
import { enqueueSubmissionProcessing } from "@/services/submission.service";
import { addBattleJob } from "@/queues/connection";
import { logger } from "@/lib/logger";

export async function createBattle(data: {
  title: string;
  description?: string;
  type: BattleType;
  problemId?: string;
  timeLimitMinutes?: number;
  isPrivate?: boolean;
  invitationCode?: string;
}, creatorId: string) {
  const slug = data.title.toLowerCase().replace(/\s+/g, "-") + "-" + Date.now().toString(36);

  const battle = await prisma.codingBattle.create({
    data: {
      title: data.title,
      slug,
      description: data.description,
      type: data.type,
      status: BattleStatus.WAITING,
      creatorId,
      problemId: data.problemId || null,
      timeLimitMinutes: data.timeLimitMinutes ?? 30,
      maxParticipants: data.type === BattleType.DUEL_1V1 ? 2 : 10,
      isPrivate: data.isPrivate ?? false,
      invitationCode: data.invitationCode || null,
    },
    include: {
      creator: { select: { id: true, fullName: true, registrationNumber: true } },
    },
  });

  await logger.info && logger.info("[Battle] Created", { battleId: battle.id, type: data.type, creatorId });
  return battle;
}

export async function createTeam(data: {
  title: string;
  description?: string;
  type: BattleType;
  difficulty: string;
  timeLimitMinutes?: number;
  maxPlayers?: number;
  teamName: string;
}, creatorId: string) {
  const slug = data.teamName.toLowerCase().replace(/\s+/g, "-") + "-" + Date.now().toString(36);
  const invitationCode = `${data.teamName.substring(0, 3).toUpperCase()}-${Date.now().toString(36).toUpperCase().slice(0, 4)}`;

  const battle = await prisma.codingBattle.create({
    data: {
      title: data.title,
      slug,
      description: data.description,
      type: data.type,
      status: BattleStatus.WAITING,
      creatorId,
      problemId: null,
      timeLimitMinutes: data.timeLimitMinutes ?? 30,
      maxParticipants: data.maxPlayers ?? 4,
      isPrivate: true,
      invitationCode,
    },
    include: {
      creator: { select: { id: true, fullName: true, registrationNumber: true } },
    },
  });

  // Add creator as first participant (captain)
  await prisma.battleParticipant.create({
    data: { battleId: battle.id, userId: creatorId, score: 0, problemsSolved: 0, totalPenalty: 0 },
  });

  await logger.info && logger.info("[Battle] Team created", { battleId: battle.id, teamName: data.teamName, invitationCode, creatorId });
  return { battle, invitationCode };
}

export async function joinTeam(invitationCode: string, userId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { invitationCode },
    include: { participants: true },
  });
  if (!battle) throw new ApiError("Invalid team invitation code", 404);
  if (battle.status !== BattleStatus.WAITING) {
    throw new ApiError("Team battle is not open for joining", 400);
  }
  if (battle.creatorId === userId) {
    throw new ApiError("Captain cannot join their own team via code", 400);
  }

  const existing = battle.participants.find((p) => p.userId === userId);
  if (existing) throw new ApiError("Already joined this team", 409);

  if (battle.participants.length >= (battle.maxParticipants || 4)) {
    throw new ApiError("Team is full", 400);
  }

  return prisma.$transaction(async (tx) => {
    const participant = await tx.battleParticipant.create({
      data: { battleId: battle.id, userId, score: 0, problemsSolved: 0, totalPenalty: 0 },
    });

    if (battle.participants.length + 1 >= (battle.maxParticipants || 4)) {
      await tx.codingBattle.update({
        where: { id: battle.id },
        data: { status: BattleStatus.STARTED, startedAt: new Date() },
      });
    }

    return { battleId: battle.id, battleTitle: battle.title, invitationCode: battle.invitationCode };
  });
}

export async function getActiveBattles(userId: string) {
  const battles = await prisma.codingBattle.findMany({
    where: {
      status: { in: [BattleStatus.WAITING, BattleStatus.STARTED] },
      OR: [{ creatorId: userId }, { participants: { some: { userId } } }],
    },
    include: {
      creator: { select: { id: true, fullName: true, registrationNumber: true } },
      participants: { include: { user: { select: { id: true, fullName: true, registrationNumber: true } } } },
      _count: { select: { participants: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
  return battles;
}

export async function joinBattle(battleId: string, userId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: { participants: true },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  if (battle.status !== BattleStatus.WAITING) {
    throw new ApiError("Battle is not open for joining", 400);
  }
  if (battle.creatorId === userId) {
    throw new ApiError("Creator cannot join their own battle as participant", 400);
  }

  const existing = battle.participants.find((p) => p.userId === userId);
  if (existing) throw new ApiError("Already joined this battle", 409);

  if (battle.participants.length >= (battle.maxParticipants || 2)) {
    throw new ApiError("Battle is full", 400);
  }

  return prisma.$transaction(async (tx) => {
    const participant = await tx.battleParticipant.create({
      data: { battleId, userId, score: 0, problemsSolved: 0, totalPenalty: 0 },
    });

    if (battle.participants.length + 1 >= (battle.maxParticipants || 2)) {
      await tx.codingBattle.update({
        where: { id: battleId },
        data: { status: BattleStatus.STARTED, startedAt: new Date() },
      });
    }

    return participant;
  });
}

export async function leaveBattle(battleId: string, userId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: { participants: true },
  });
  if (!battle) throw new ApiError("Battle not found", 404);

  await prisma.battleParticipant.deleteMany({ where: { battleId, userId } });

  if (battle.creatorId === userId || battle.participants.length <= 1) {
    await prisma.codingBattle.update({
      where: { id: battleId },
      data: { status: BattleStatus.CANCELLED },
    });
  }

  return { message: "Left battle" };
}

export async function submitBattleSolution(
  battleId: string,
  userId: string,
  problemId: string,
  language: string,
  code: string,
  stdin?: string,
) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: { participants: true },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  if (battle.status !== BattleStatus.STARTED) {
    throw new ApiError("Battle is not active", 400);
  }

  const participant = await prisma.battleParticipant.findUnique({
    where: { battleId_userId: { battleId, userId } },
  });
  if (!participant) throw new ApiError("Not a participant in this battle", 403);

  const submission = await prisma.submission.create({
    data: {
      userId,
      problemId,
      language: language as any,
      code,
      status: "QUEUED",
      score: 0,
      totalTestCases: 0,
      passedTestCases: 0,
      contestId: battleId,
    },
  });

  await enqueueSubmissionProcessing({
    submissionId: submission.id,
    code,
    language: language as any,
    problemId,
    userId,
    contestId: battleId,
  });

  return { submissionId: submission.id, status: "QUEUED" };
}

export async function completeBattle(battleId: string, results: { userId: string; score: number; problemsSolved: number; penalty: number }[]) {
  return prisma.$transaction(async (tx) => {
    for (const r of results) {
      await tx.battleParticipant.update({
        where: { battleId_userId: { battleId, userId: r.userId } },
        data: { score: r.score, problemsSolved: r.problemsSolved, totalPenalty: r.penalty },
      });
    }

    let winnerId: string | null = null;
    if (results.length === 2) {
      const [p1, p2] = results;
      if (p1.score > p2.score) winnerId = p1.userId;
      else if (p2.score > p1.score) winnerId = p2.userId;
    }

    const battle = await tx.codingBattle.update({
      where: { id: battleId },
      data: { status: BattleStatus.COMPLETED, endedAt: new Date(), winnerId },
    });

    if (results.length === 2 && winnerId) {
      const loserId = results.find((r) => r.userId !== winnerId)!.userId;
      const playerAScore = winnerId === results[0].userId ? 1 : 0;
      await updateRatingAfterBattle(battleId, results[0].userId, results[1].userId, playerAScore, tx);
    }

    return battle;
  });
}

export async function listBattles(filter: {
  status?: BattleStatus;
  type?: BattleType;
  page?: number;
  limit?: number;
  userId?: string;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: Prisma.CodingBattleWhereInput = {};
  if (filter.status) where.status = filter.status;
  if (filter.type) where.type = filter.type;
  if (filter.userId) {
    where.OR = [{ creatorId: filter.userId }, { participants: { some: { userId: filter.userId } } }];
  }

  const [battles, total] = await Promise.all([
    prisma.codingBattle.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        creator: { select: { id: true, fullName: true } },
        opponent: { select: { id: true, fullName: true } },
        winner: { select: { id: true, fullName: true } },
        participants: { include: { user: { select: { id: true, fullName: true, registrationNumber: true } } } },
        _count: { select: { participants: true } },
      },
    }),
    prisma.codingBattle.count({ where }),
  ]);

  return { battles, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getBattle(battleId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: {
      creator: { select: { id: true, fullName: true, registrationNumber: true } },
      opponent: { select: { id: true, fullName: true, registrationNumber: true } },
      winner: { select: { id: true, fullName: true, registrationNumber: true } },
      participants: { include: { user: { select: { id: true, fullName: true, registrationNumber: true, section: true } } } },
      problem: { select: { id: true, title: true, slug: true, difficulty: true } },
    },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  return battle;
}

export async function createMatchmakingQueue(data: {
  battleType: BattleType;
  minElo?: number;
  maxElo?: number;
}, userId: string) {
  await prisma.matchmakingQueue.updateMany({
    where: { userId, status: MatchmakingStatus.QUEUED },
    data: { status: MatchmakingStatus.CANCELLED },
  });

  const userRating = await getOrCreateUserRating(userId);
  const queue = await prisma.matchmakingQueue.create({
    data: {
      userId,
      battleType: data.battleType,
      status: MatchmakingStatus.QUEUED,
      minElo: data.minElo,
      maxElo: data.maxElo,
      currentElo: userRating.currentRating,
    },
  });

  await addBattleJob({ type: "matchmaking", userId, battleType: data.battleType, queueId: queue.id });

  return queue;
}

export async function cancelMatchmaking(userId: string) {
  await prisma.matchmakingQueue.updateMany({
    where: { userId, status: MatchmakingStatus.QUEUED },
    data: { status: MatchmakingStatus.CANCELLED },
  });
  return { message: "Matchmaking cancelled" };
}

/**
 * Skill-based matchmaking: find an opponent with similar Elo within tolerance.
 * Tolerance widens the longer a user has been waiting.
 */
export async function findMatch(userId: string, battleType: BattleType) {
  const userRating = await getOrCreateUserRating(userId);
  const now = Date.now();

  const queues = await prisma.matchmakingQueue.findMany({
    where: {
      battleType,
      status: MatchmakingStatus.QUEUED,
      userId: { not: userId },
    },
    include: { user: true },
  });

  if (queues.length === 0) return null;

  // Sort by Elo proximity, then by wait time
  queues.sort((a, b) => {
    const aDiff = Math.abs(a.currentElo! - userRating.currentRating);
    const bDiff = Math.abs(b.currentElo! - userRating.currentRating);
    if (aDiff !== bDiff) return aDiff - bDiff;
    return a.joinedAt.getTime() - b.joinedAt.getTime();
  });

  const best = queues[0];
  const eloDiff = Math.abs(best.currentElo! - userRating.currentRating);
  const waitMinutes = (now - best.joinedAt.getTime()) / 60000;
  const tolerance = 300 + waitMinutes * 50; // widen tolerance over time

  if (eloDiff > tolerance) return null;

  return { opponent: best.user, queueId: best.id, eloDiff };
}

export async function getRatingHistoryApi(userId: string, filter: { page?: number; limit?: number }) {
  return getRatingHistory(userId, filter);
}

export async function getLeaderboardApi(filter: { page?: number; limit?: number; division?: RatingDivision }) {
  return getLeaderboard(filter);
}
