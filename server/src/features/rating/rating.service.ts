import { Prisma, RatingDivision, UserRating, RatingHistory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";

const K_FACTOR = 32;
const INITIAL_RATING = 1200;

export function getDivision(rating: number): RatingDivision {
  if (rating < 1400) return RatingDivision.BEGINNER;
  if (rating < 1600) return RatingDivision.INTERMEDIATE;
  if (rating < 1900) return RatingDivision.ADVANCED;
  if (rating < 2200) return RatingDivision.EXPERT;
  if (rating < 2500) return RatingDivision.MASTER;
  return RatingDivision.GRANDMASTER;
}

function expectedScore(ratingA: number, ratingB: number): number {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

export async function getOrCreateUserRating(userId: string): Promise<UserRating> {
  let rating = await prisma.userRating.findUnique({ where: { userId } });
  if (!rating) {
    rating = await prisma.userRating.create({
      data: {
        userId,
        currentRating: INITIAL_RATING,
        gamesPlayed: 0,
        gamesWon: 0,
        gamesLost: 0,
        gamesDrawn: 0,
        currentDivision: RatingDivision.BEGINNER,
        maxRating: INITIAL_RATING,
        maxDivision: RatingDivision.BEGINNER,
      },
    });
  }
  return rating;
}

export async function computeEloUpdate(
  playerARating: number,
  playerBRating: number,
  playerAScore: number, // 1 = win, 0.5 = draw, 0 = loss
): Promise<{ newRatingA: number; newRatingB: number; changeA: number; changeB: number }> {
  const expectedA = expectedScore(playerARating, playerBRating);
  const expectedB = expectedScore(playerBRating, playerARating);

  const changeA = K_FACTOR * (playerAScore - expectedA);
  const changeB = K_FACTOR * ((1 - playerAScore) - expectedB);

  return {
    newRatingA: Math.max(100, Math.round(playerARating + changeA)),
    newRatingB: Math.max(100, Math.round(playerBRating + changeB)),
    changeA: Math.round(changeA),
    changeB: Math.round(changeB),
  };
}

export async function updateRatingAfterBattle(
  battleId: string,
  playerAUserId: string,
  playerBUserId: string,
  playerAScore: number,
  tx?: any,
): Promise<{ ratingA: UserRating; ratingB: UserRating; historyA: RatingHistory; historyB: RatingHistory }> {
  const run = async (t: any) => {
    const ratingA = await t.userRating.upsert({
      where: { userId: playerAUserId },
      create: {
        userId: playerAUserId,
        currentRating: INITIAL_RATING,
        currentDivision: RatingDivision.BEGINNER,
        maxRating: INITIAL_RATING,
        maxDivision: RatingDivision.BEGINNER,
      },
      update: {},
    });
    const ratingB = await t.userRating.upsert({
      where: { userId: playerBUserId },
      create: {
        userId: playerBUserId,
        currentRating: INITIAL_RATING,
        currentDivision: RatingDivision.BEGINNER,
        maxRating: INITIAL_RATING,
        maxDivision: RatingDivision.BEGINNER,
      },
      update: {},
    });

    const { newRatingA, newRatingB, changeA, changeB } = await computeEloUpdate(
      ratingA.currentRating,
      ratingB.currentRating,
      playerAScore,
    );

    const divisionA = getDivision(newRatingA);
    const divisionB = getDivision(newRatingB);
    const divisionChangedA = divisionA !== ratingA.currentDivision;
    const divisionChangedB = divisionB !== ratingB.currentDivision;

    const updatedA = await t.userRating.update({
      where: { id: ratingA.id },
      data: {
        currentRating: newRatingA,
        currentDivision: divisionA,
        gamesPlayed: ratingA.gamesPlayed + 1,
        gamesWon: ratingA.gamesWon + (playerAScore === 1 ? 1 : 0),
        gamesLost: ratingA.gamesLost + (playerAScore === 0 ? 1 : 0),
        gamesDrawn: ratingA.gamesDrawn + (playerAScore === 0.5 ? 1 : 0),
        maxRating: Math.max(ratingA.maxRating, newRatingA),
        maxDivision: getDivision(Math.max(ratingA.maxRating, newRatingA)),
        lastRatingUpdate: new Date(),
      },
    });
    const updatedB = await t.userRating.update({
      where: { id: ratingB.id },
      data: {
        currentRating: newRatingB,
        currentDivision: divisionB,
        gamesPlayed: ratingB.gamesPlayed + 1,
        gamesWon: ratingB.gamesWon + (playerAScore === 0 ? 1 : 0),
        gamesLost: ratingB.gamesLost + (playerAScore === 1 ? 1 : 0),
        gamesDrawn: ratingB.gamesDrawn + (playerAScore === 0.5 ? 1 : 0),
        maxRating: Math.max(ratingB.maxRating, newRatingB),
        maxDivision: getDivision(Math.max(ratingB.maxRating, newRatingB)),
        lastRatingUpdate: new Date(),
      },
    });

    const historyA = await t.ratingHistory.create({
      data: {
        userId: playerAUserId,
        battleId,
        oldRating: ratingA.currentRating,
        newRating: newRatingA,
        ratingChange: changeA,
        division: divisionA,
        divisionChanged: divisionChangedA,
        reason: "battle",
      },
    });
    const historyB = await t.ratingHistory.create({
      data: {
        userId: playerBUserId,
        battleId,
        oldRating: ratingB.currentRating,
        newRating: newRatingB,
        ratingChange: changeB,
        division: divisionB,
        divisionChanged: divisionChangedB,
        reason: "battle",
      },
    });

    return { ratingA: updatedA, ratingB: updatedB, historyA, historyB };
  };
  return tx ? run(tx) : prisma.$transaction(run);
}

export async function getRatingHistory(
  userId: string,
  filter: { page?: number; limit?: number },
): Promise<{ history: RatingHistory[]; total: number; page: number; limit: number; totalPages: number }> {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 50, 100);
  const skip = (page - 1) * limit;

  const [history, total] = await Promise.all([
    prisma.ratingHistory.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
      include: {
        battle: { select: { id: true, title: true, type: true } },
        contest: { select: { id: true, title: true } },
      },
    }),
    prisma.ratingHistory.count({ where: { userId } }),
  ]);

  return {
    history,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getLeaderboard(
  filter: { page?: number; limit?: number; division?: RatingDivision },
): Promise<{ users: any[]; total: number; page: number; limit: number; totalPages: number }> {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 50, 100);
  const skip = (page - 1) * limit;

  const where: Prisma.UserRatingWhereInput = {};
  if (filter.division) where.currentDivision = filter.division;

  const [users, total] = await Promise.all([
    prisma.userRating.findMany({
      where,
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            registrationNumber: true,
            department: true,
            section: true,
            year: true,
          },
        },
      },
      orderBy: { currentRating: "desc" },
      skip,
      take: limit,
    }),
    prisma.userRating.count({ where }),
  ]);

  return {
    users: users.map((ur, idx) => ({
      rank: skip + idx + 1,
      userId: ur.userId,
      name: ur.user.fullName,
      registrationNumber: ur.user.registrationNumber,
      department: ur.user.department,
      section: ur.user.section,
      year: ur.user.year,
      rating: ur.currentRating,
      division: ur.currentDivision,
      maxRating: ur.maxRating,
      gamesPlayed: ur.gamesPlayed,
      gamesWon: ur.gamesWon,
      gamesLost: ur.gamesLost,
      gamesDrawn: ur.gamesDrawn,
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getUserRating(userId: string): Promise<UserRating | null> {
  return prisma.userRating.findUnique({ where: { userId } });
}
