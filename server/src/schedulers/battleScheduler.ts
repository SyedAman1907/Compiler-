import { prisma } from "../lib/prisma";
import { BattleStatus } from "@prisma/client";

let intervalId: NodeJS.Timeout | null = null;

export const battleScheduler = {
  start() {
    if (intervalId) return;
    // Run immediately on startup (recovery for expired battles)
    void this.tick();
    // Then every 30 seconds
    intervalId = setInterval(() => void this.tick(), 30_000);
  },

  stop() {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
  },

  async tick() {
    try {
      const now = new Date();
      const battles = await prisma.codingBattle.findMany({
        where: {
          status: BattleStatus.STARTED,
          startedAt: { not: null },
        },
        include: { participants: true },
      });

      for (const battle of battles) {
        const startMs = new Date(battle.startedAt!).getTime();
        const expiryMs = startMs + (battle.timeLimitMinutes || 30) * 60 * 1000;
        if (now.getTime() >= expiryMs) {
          await this.completeExpiredBattle(battle.id);
          console.log(
            `[BattleScheduler] Battle ${battle.id} (${battle.title}) auto-completed due to timer expiry`,
          );
        }
      }
    } catch (err) {
      console.error("[BattleScheduler] Tick error:", err);
    }
  },

  async completeExpiredBattle(battleId: string) {
    const battle = await prisma.codingBattle.findUnique({
      where: { id: battleId },
      include: { participants: true },
    });
    if (!battle || battle.status !== BattleStatus.STARTED) return;

    let winnerId: string | null = null;
    const participants = battle.participants || [];

    if (participants.length === 2) {
      const [p1, p2] = participants;
      if (p1.score > p2.score) winnerId = p1.userId;
      else if (p2.score > p1.score) winnerId = p2.userId;
    }

    await prisma.codingBattle.update({
      where: { id: battleId },
      data: {
        status: BattleStatus.COMPLETED,
        endedAt: new Date(),
        winnerId,
      },
    });
  },
};
