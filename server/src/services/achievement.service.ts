import { prisma } from "../lib/prisma";

export async function listAchievements() {
  return prisma.achievement.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
}

export async function getMyAchievements(userId: string) {
  return prisma.userAchievement.findMany({
    where: { userId },
    include: { achievement: true },
    orderBy: { earnedAt: "desc" },
  });
}

export async function awardAchievement(userId: string, achievementId: string) {
  // Idempotent: unique constraint prevents duplicates
  return prisma.userAchievement.upsert({
    where: { userId_achievementId: { userId, achievementId } },
    create: { userId, achievementId },
    update: {},
  });
}
