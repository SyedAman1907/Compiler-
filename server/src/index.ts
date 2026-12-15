import "express-async-errors";
import { validateRequiredSecrets } from "./config/env";
import { prisma } from "./lib/prisma";
import { logger } from "./lib/logger";
import { createApp } from "./app";
import { contestScheduler } from "./schedulers/contestScheduler";
import { startSubmissionWorker } from "./workers/submission.worker";
import { startCompilerWorker } from "./workers/compiler.worker";
import { shutdownQueues } from "./queues/connection";

let server: any = null;

async function bootstrap() {
  validateRequiredSecrets();

  const { app, io, server: httpServer } = createApp();
  server = httpServer;

  // Start persistent contest scheduler with startup recovery
  contestScheduler.start();

  // Start BullMQ submission worker (degrades gracefully without Redis)
  startSubmissionWorker();

  // Start BullMQ compiler worker (degrades gracefully without Redis)
  startCompilerWorker();

  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(port, () => {
    logger.info(`[CYNEX] Backend running on http://localhost:${port} (${process.env.NODE_ENV || "development"})`);
    logger.info(`[CYNEX] API docs: http://localhost:${port}/api-docs`);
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
    logger.info(`[CYNEX] ${signal} received, shutting down gracefully...`);
    try {
      contestScheduler.stop();
      await shutdownQueues();
      io.close();
      await httpServer.close();
      await prisma.$disconnect();
      logger.info("[CYNEX] Graceful shutdown complete");
      process.exit(0);
    } catch (err) {
      logger.error("[CYNEX] Error during shutdown", { error: err instanceof Error ? err.message : String(err) });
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
