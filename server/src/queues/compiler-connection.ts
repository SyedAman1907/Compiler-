/**
 * CYNEX CodeArena - Compiler Queue Connection (BullMQ)
 *
 * Dedicated BullMQ queue for asynchronous compiler execution jobs.
 * Separate from the submission-processing queue to allow independent
 * worker concurrency and backpressure management for compiler workloads.
 *
 * Falls back gracefully when Redis is unavailable.
 */

import { env } from "@/config/env";
import { Queue } from "bullmq";
import { logger } from "@/lib/logger";

export const compilerQueueName = "compiler-execution";

let compilerQueue: Queue | null = null;

export async function createCompilerQueue(): Promise<Queue | null> {
  try {
    const queue = new Queue(compilerQueueName, {
      connection: { url: env.REDIS_URL || "redis://localhost:6379" },
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 100,
        removeOnFail: 50,
      },
    });
    await queue.waitUntilReady();
    logger.info(`[Queue] ${compilerQueueName} connected`);
    return queue;
  } catch (err) {
    logger.warn(
      `[Queue] ${compilerQueueName} unavailable (Redis not reachable): ${err instanceof Error ? err.message : String(err)}`
    );
    return null;
  }
}

export async function getCompilerQueue(): Promise<Queue | null> {
  if (!compilerQueue) compilerQueue = await createCompilerQueue();
  return compilerQueue;
}

export async function addCompilerJob(data: {
  submissionId: string;
  code: string;
  language: string;
  problemId: string;
  userId: string;
  contestId?: string;
}) {
  const queue = await getCompilerQueue();
  if (!queue) {
    logger.warn("[Queue] compiler queue unavailable; cannot enqueue job");
    return null;
  }
  return queue.add("process-compiler-submission", data, {
    jobId: `compiler:${data.submissionId}`,
    attempts: 3,
    backoff: { type: "exponential", delay: 2000 },
  });
}

export async function shutdownCompilerQueue() {
  await compilerQueue?.close();
}
