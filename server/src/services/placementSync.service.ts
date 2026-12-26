import { Queue, Worker } from "bullmq";
import { logger } from "../lib/logger";
import { invalidateCachePrefix } from "../lib/cache";
import { createQueue, getRedisUrl } from "../queues/connection";

const QUEUE_NAME = "placement-ranking-sync";
let ioRef: any = null;
let queue: Queue | null = null;
let worker: Worker | null = null;
let debounceTimer: NodeJS.Timeout | null = null;

export function setPlacementIO(io: any) {
  ioRef = io;
}

async function emitUpdated(reason: string, meta?: Record<string, any>) {
  await invalidateCachePrefix("placement:").catch(() => {});
  try {
    if (ioRef) {
      ioRef.emit("placement:updated", {
        reason,
        timestamp: new Date().toISOString(),
        ...(meta || {}),
      });
    }
  } catch {
    // Socket optional in tests/CLI
  }
}

export function triggerPlacementRecalc(reason: string, meta?: Record<string, any>) {
  void invalidateCachePrefix("placement:").catch(() => {});

  if (queue) {
    void queue
      .add(
        "recalc",
        { reason, meta, requestedAt: Date.now() },
        {
          jobId: `placement-recalc-${reason}`,
          delay: 1500,
          removeOnComplete: 10,
          removeOnFail: 20,
        }
      )
      .catch(() => {
        scheduleInlineEmit(reason, meta);
      });
    return;
  }

  scheduleInlineEmit(reason, meta);
}

function scheduleInlineEmit(reason: string, meta?: Record<string, any>) {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void emitUpdated(reason, meta);
  }, 800);
}

export function startPlacementSyncWorker() {
  void (async () => {
    try {
      const q = await createQueue(QUEUE_NAME);
      if (!q) return;
      queue = q;
      // Schedule automatic weekly snapshot (deduplicated by date+policyVersion in DB)
      await queue.add(
        "weekly-snapshot",
        { reason: "scheduled_weekly_snapshot" },
        {
          repeat: { every: 7 * 24 * 60 * 60 * 1000 },
          jobId: "placement-weekly-snapshot-job",
          removeOnComplete: 5,
          removeOnFail: 10,
        }
      ).catch(() => {});
      worker = new Worker(
        QUEUE_NAME,
        async (job) => {
          const { reason, meta } = (job.data || {}) as {
            reason?: string;
            meta?: Record<string, any>;
          };
          if (job.name === "weekly-snapshot") {
            const { capturePlacementSnapshot } = require("./placementLeaderboard.service");
            await capturePlacementSnapshot("WEEKLY").catch((err: any) =>
              logger.warn("[PlacementSync] Weekly snapshot skipped", { error: String(err) })
            );
          }
          await emitUpdated(reason || "background", meta);
          return { ok: true };
        },
        {
          connection: { url: getRedisUrl() },
          concurrency: 1,
        }
      );
      worker.on("error", (err) => {
        logger.warn("[PlacementSync] Worker error", { error: err.message });
      });
    } catch (err) {
      logger.warn("[PlacementSync] BullMQ skipped; using debounced inline sync", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
}

export async function stopPlacementSyncWorker() {
  if (debounceTimer) clearTimeout(debounceTimer);
  await worker?.close().catch(() => undefined);
  await queue?.close().catch(() => undefined);
}
