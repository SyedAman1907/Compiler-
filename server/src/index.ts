import "express-async-errors";
import { validateRequiredSecrets } from "./config/env";
import { ensureAdditiveSchema } from "./lib/ensureAdditiveSchema";
import { prisma } from "./lib/prisma";
import { logger } from "./lib/logger";
import { createApp } from "./app";
import { contestScheduler } from "./schedulers/contestScheduler";
import { labScheduler, setLabSchedulerIo } from "./services/labFeedbackAttendance.service";
import { startLeetCodeSyncScheduler, stopLeetCodeSyncScheduler } from "./services/leetcodeSync.service";
import { startSubmissionWorker } from "./workers/submission.worker";
import { startCompilerWorker } from "./workers/compiler.worker";
import { shutdownQueues } from "./queues/connection";
import { ensureDefaultInstitutionalPolicy } from "./services/assessmentPolicy.service";
import { ensureMlRoteLearningQuestion } from "./services/mlRoteQuestion.service";
import bcrypt from "bcryptjs";

async function ensureAdminSeeded() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return;
  try {
    const existing = await prisma.user.findFirst({ where: { email } });
    if (!existing) {
      const passwordHash = await bcrypt.hash(password, 12);
      await prisma.user.create({
        data: {
          email,
          fullName: process.env.ADMIN_NAME || "RGMCSE Administrator",
          role: "ADMIN",
          status: "ACTIVE",
          emailVerified: true,
          passwordHash,
        },
      });
      logger.info(`[RGMCSE] Initialized administrator account (${email})`);
    }
  } catch (err) {
    logger.warn("[RGMCSE] Admin bootstrap skipped", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

let server: any = null;

async function bootstrap() {
  validateRequiredSecrets();
  await ensureAdditiveSchema();
  await ensureAdminSeeded();
  await ensureDefaultInstitutionalPolicy();
  await ensureMlRoteLearningQuestion();

  const { io, server: httpServer } = createApp();
  server = httpServer;

  // Start persistent contest scheduler with startup recovery
  contestScheduler.start();
  setLabSchedulerIo(io);
  labScheduler.start();
  startLeetCodeSyncScheduler();

  // Start BullMQ submission worker (degrades gracefully without Redis)
  startSubmissionWorker();

  // Start BullMQ compiler worker (degrades gracefully without Redis)
  startCompilerWorker();

  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(port, () => {
    logger.info(`[RGMCSE] Backend running on http://localhost:${port} (${process.env.NODE_ENV || "development"})`);
    logger.info(`[RGMCSE] API docs: http://localhost:${port}/api-docs`);
  });

  process.on("unhandledRejection", (err) => {
    logger.error("Unhandled rejection", { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined });
    process.exit(1);
  });

  process.on("uncaughtException", (err) => {
    logger.error("Uncaught exception", { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined });
    process.exit(1);
  });

  // Graceful shutdown
  async function shutdown(signal: string) {
    logger.info(`[RGMCSE] ${signal} received, shutting down gracefully...`);
    try {
      contestScheduler.stop();
      labScheduler.stop();
      await stopLeetCodeSyncScheduler();
      await shutdownQueues();
      io.close();
      await httpServer.close();
      await prisma.$disconnect();
      logger.info("[RGMCSE] Graceful shutdown complete");
      process.exit(0);
    } catch (err) {
      logger.error("[RGMCSE] Error during shutdown", { error: err instanceof Error ? err.message : String(err) });
      process.exit(1);
    }
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

bootstrap().catch((err) => {
  logger.error("Failed to bootstrap server", { error: err instanceof Error ? err.message : String(err), stack: err instanceof Error ? err.stack : undefined });
  process.exit(1);
});
