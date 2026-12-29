import { Worker } from "bullmq";
import { getRedisUrl, submissionQueueName } from "@/queues/connection";
import { getCircuitBreaker } from "@/lib/circuitBreaker";
import { logger } from "@/lib/logger";
import { processSubmissionAsync } from "../services/submission.service";

/**
 * Submission worker: processes code-execution jobs from the BullMQ queue.
 * Delegates to submission.processSubmissionAsync (Railway Sandbox primary, Piston optional).
 * When Redis is unavailable, submissions are processed synchronously inline
 * in submission.service.ts instead, so the platform stays functional.
 */
export function startSubmissionWorker() {
  const breaker = getCircuitBreaker("compiler", { failureThreshold: 5, resetTimeoutMs: 30_000 });

  try {
    const worker = new Worker(
      submissionQueueName,
      async (job) => {
        const { submissionId, code, language, problemId, userId, contestId, battleId, battleSubmissionId } = job.data as {
          submissionId: string;
          code: string;
          language: string;
          problemId: string;
          userId: string;
          contestId?: string;
          battleId?: string;
          battleSubmissionId?: string;
        };

        logger.info("[Worker] Processing submission", {
          submissionId,
          problemId,
          userId,
          contestId,
          battleId,
        });

        // Circuit-break around the external sandbox execution call
        await breaker.execute(async () => {
          await processSubmissionJob({
            submissionId,
            code,
            language,
            problemId,
            userId,
            contestId,
            battleId,
            battleSubmissionId,
          });
        });
      },
      { connection: { url: getRedisUrl() } },
    );

    worker.on("completed", (job) => {
      logger.info("[Worker] Job completed", { jobId: job.id, submissionId: (job.data as any)?.submissionId });
    });

    worker.on("failed", (job, err) => {
      logger.error("[Worker] Job failed", {
        jobId: job?.id,
        submissionId: (job?.data as any)?.submissionId,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
    });

    worker.on("error", (err) => {
      logger.error("[Worker] Worker error", { error: err instanceof Error ? err.message : String(err) });
    });

    return worker;
  } catch (err) {
    logger.warn("[Worker] Could not start submission worker (Redis unavailable):", err instanceof Error ? err.message : String(err));
    return null;
  }
}

async function processSubmissionJob(data: {
  submissionId: string;
  code: string;
  language: string;
  problemId: string;
  userId: string;
  contestId?: string;
  battleId?: string;
  battleSubmissionId?: string;
}) {
  await processSubmissionAsync(
    data.submissionId,
    data.code,
    data.language as any,
    data.problemId,
    data.userId,
    data.contestId,
    data.battleId,
    data.battleSubmissionId,
  );
}
