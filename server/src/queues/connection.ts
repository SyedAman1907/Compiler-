import { env } from "@/config/env";
import { Queue, Worker, Job } from "bullmq";
import { logger } from "@/lib/logger";

/**
 * Shared Redis/ioredis connection used by BullMQ queues and workers.
 * Falls back gracefully when Redis is unavailable so the core platform
 * remains functional (submissions are processed synchronously inline).
 */
let redisUrl: string | undefined;

export function getRedisUrl(): string {
  if (!redisUrl) {
    redisUrl = env.REDIS_URL || "redis://localhost:6379";
  }
  return redisUrl;
}

export const submissionQueueName = "submission-processing";
export const battleQueueName = "battle-processing";
export const notificationQueueName = "notification-processing";

/**
 * Create a BullMQ queue. Returns null when Redis is not reachable so
 * callers can degrade gracefully.
 */
export async function createQueue(name: string): Promise<Queue | null> {
  try {
    const queue = new Queue(name, {
      connection: { url: getRedisUrl() },
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 100,
        removeOnFail: 50,
      },
    });
    // Verify connectivity
    await queue.waitUntilReady();
    logger.info(`[Queue] ${name} connected`);
    return queue;
  } catch (err) {
    logger.warn(`[Queue] ${name} unavailable (Redis not reachable): ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

let submissionQueue: Queue | null = null;
let battleQueue: Queue | null = null;
let notificationQueue: Queue | null = null;

export async function getSubmissionQueue(): Promise<Queue | null> {
  if (!submissionQueue) submissionQueue = await createQueue(submissionQueueName);
  return submissionQueue;
}

export async function getBattleQueue(): Promise<Queue | null> {
  if (!battleQueue) battleQueue = await createQueue(battleQueueName);
  return battleQueue;
}

export async function getNotificationQueue(): Promise<Queue | null> {
  if (!notificationQueue) notificationQueue = await createQueue(notificationQueueName);
  return notificationQueue;
}

export async function addSubmissionJob(data: {
  submissionId: string;
  code: string;
  language: string;
  problemId: string;
  userId: string;
  contestId?: string;
  battleId?: string;
  battleSubmissionId?: string;
}) {
  const queue = await getSubmissionQueue();
  if (!queue) {
    logger.warn("[Queue] submission queue unavailable; cannot enqueue job");
    return null;
  }
  return queue.add("process-submission", data, {
    jobId: `submission-${data.submissionId}`,
    attempts: 3,
  });
}

export async function addBattleJob(data: any) {
  const queue = await getBattleQueue();
  if (!queue) return null;
  return queue.add("process-battle", data, { attempts: 3 });
}

export async function addNotificationJob(data: any) {
  const queue = await getNotificationQueue();
  if (!queue) return null;
  return queue.add("send-notification", data, { attempts: 3 });
}

/**
 * Graceful shutdown of all queues.
 */
export async function shutdownQueues() {
  await Promise.all([
    submissionQueue?.close(),
    battleQueue?.close(),
    notificationQueue?.close(),
  ]);
}
