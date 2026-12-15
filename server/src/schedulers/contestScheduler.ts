import { prisma } from "../lib/prisma";
import { ContestStatus } from "@prisma/client";

let intervalId: NodeJS.Timeout | null = null;

const STATUS_SEQUENCE: Record<ContestStatus, ContestStatus | null> = {
  DRAFT: null,
  PENDING_APPROVAL: null,
  APPROVED: "REGISTRATION_OPEN",
  REGISTRATION_OPEN: "UPCOMING",
  UPCOMING: "LIVE",
  LIVE: "COMPLETED",
  COMPLETED: "RESULTS_PUBLISHED",
  RESULTS_PUBLISHED: null,
  REJECTED: null,
  CANCELLED: null,
};

export const contestScheduler = {
  start() {
    if (intervalId) return;

    // Run immediately on startup (recovery)
    this.tick();

    // Then every 30 seconds
    intervalId = setInterval(() => this.tick(), 30_000);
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
      const contests = await contestServiceGetContestsNeedingUpdate();

      for (const contest of contests) {
        const newStatus = determineStatus(contest, now);
        if (newStatus && newStatus !== contest.status) {
          await prisma.contest.update({
            where: { id: contest.id },
            data: { status: newStatus },
          });
          console.log(`[Scheduler] Contest ${contest.id} (${contest.title}): ${contest.status} → ${newStatus}`);
        }
      }
    } catch (err) {
      console.error("[Scheduler] Tick error:", err);
    }
  },
};

function determineStatus(contest: any, now: Date): ContestStatus | null {
  const current = contest.status as ContestStatus;
  const next = STATUS_SEQUENCE[current];
  if (!next) return null;

  // APPROVED → REGISTRATION_OPEN when registrationStartAt arrives
  if (current === "APPROVED" && next === "REGISTRATION_OPEN") {
    if (contest.registrationStartAt && new Date(contest.registrationStartAt) <= now) {
      return "REGISTRATION_OPEN";
    }
    return null;
  }

  // REGISTRATION_OPEN → UPCOMING when registrationEndAt arrives OR contestStartAt arrives
  if (current === "REGISTRATION_OPEN") {
    if (contest.contestStartAt && new Date(contest.contestStartAt) <= now) {
      return "UPCOMING";
    }
    if (contest.registrationEndAt && new Date(contest.registrationEndAt) <= now && !contest.contestStartAt) {
      return "UPCOMING";
    }
    return null;
  }

  // UPCOMING → LIVE when contestStartAt arrives
  if (current === "UPCOMING" && next === "LIVE") {
    if (contest.contestStartAt && new Date(contest.contestStartAt) <= now) {
      return "LIVE";
    }
    return null;
  }

  // LIVE → COMPLETED when contestEndAt arrives
  if (current === "LIVE" && next === "COMPLETED") {
    if (contest.contestEndAt && new Date(contest.contestEndAt) <= now) {
      return "COMPLETED";
    }
    return null;
  }

  // COMPLETED → RESULTS_PUBLISHED (manual, but auto after grace)
  if (current === "COMPLETED" && next === "RESULTS_PUBLISHED") {
    // Auto-publish 1 hour after completion unless already published
    const graceMs = 60 * 60 * 1000;
    if (contest.contestEndAt && new Date(contest.contestEndAt).getTime() + graceMs <= now.getTime()) {
      return "RESULTS_PUBLISHED";
    }
    return null;
  }

  return null;
}

// Re-exported function to avoid circular import; implemented inline
async function contestServiceGetContestsNeedingUpdate() {
  return prisma.contest.findMany({
    where: {
      status: {
        in: [
          "APPROVED",
          "REGISTRATION_OPEN",
          "UPCOMING",
          "LIVE",
          "COMPLETED",
        ],
      },
    },
  });
}
