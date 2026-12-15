import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export async function getStreak(userId: string) {
  let streak = await prisma.codingStreak.findUnique({ where: { userId } });
  if (!streak) {
    streak = await prisma.codingStreak.create({ data: { userId } });
  }
  return streak;
}

export async function updateStreak(userId: string) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  let streak = await prisma.codingStreak.findUnique({ where: { userId } });
  if (!streak) {
    streak = await prisma.codingStreak.create({ data: { userId, currentStreak: 1, longestStreak: 1, lastSolvedDate: today } });
    return streak;
  }

  const last = streak.lastSolvedDate ? new Date(streak.lastSolvedDate) : null;
  let newStreak = streak.currentStreak;

  if (last) {
    const diffDays = (today.getTime() - last.getTime()) / (1000 * 60 * 60 * 24);
    if (diffDays === 0) {
      // Already solved today
      return streak;
    } else if (diffDays === 1) {
      newStreak = streak.currentStreak + 1;
    } else {
      newStreak = 1;
    }
  }

  const longest = Math.max(streak.longestStreak, newStreak);

  return prisma.codingStreak.update({
    where: { userId },
    data: { currentStreak: newStreak, longestStreak: longest, lastSolvedDate: today },
  });
}
