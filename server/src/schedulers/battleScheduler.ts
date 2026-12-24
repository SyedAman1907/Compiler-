import { prisma } from "../lib/prisma";
import { BattleStatus } from "@prisma/client";
import { finalizeBattleIdempotent } from "../features/battles/battle.service";

let intervalId: NodeJS.Timeout | null = null;
const WAITING_EXPIRY_MS = 24 * 60 * 60 * 1000;

export const battleScheduler = {
  start() {
    if (intervalId) return;
    // Run immediately on startup (recovery for expired started & waiting battles)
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
        select: { id: true, title: true, startedAt: true, timeLimitMinutes: true },
      });

      for (const battle of battles) {
        const startMs = new Date(battle.startedAt!).getTime();
        const expiryMs = startMs + (battle.timeLimitMinutes || 30) * 60 * 1000;
        if (now.getTime() >= expiryMs) {
          await finalizeBattleIdempotent(battle.id);
          console.log(
            `[BattleScheduler] Battle ${battle.id} (${battle.title}) auto-completed due to timer expiry`
          );
        }
      }

      const staleBefore = new Date(now.getTime() - WAITING_EXPIRY_MS);
      const expiredWaiting = await prisma.codingBattle.updateMany({
        where: {
          status: BattleStatus.WAITING,
          createdAt: { lt: staleBefore },
        },
        data: {
          status: BattleStatus.EXPIRED,
          endedAt: now,
        },
      });
      if (expiredWaiting.count > 0) {
        console.log(`[BattleScheduler] Expired ${expiredWaiting.count} unstarted waiting battle(s)`);
      }
    } catch (err) {
      console.error("[BattleScheduler] Tick error:", err);
    }
  },
};
