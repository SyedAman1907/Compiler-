import { Router } from "express";
import { compilerController } from "@/controllers/compiler.controller";
import { authenticate, requireAuth, authorize } from "@/middleware/auth";

const router = Router();

// Public health endpoint (no auth required)
router.get("/health", compilerController.compilerHealth);

// Public languages endpoint (no auth required)
router.get("/languages", compilerController.listLanguages);

// All other endpoints require authentication
router.use(authenticate, requireAuth);

router.post("/run", compilerController.runCode);
router.post("/submit", compilerController.submitCode);
router.post("/interactive/start", compilerController.interactiveStart);
router.get("/interactive/:sessionId/output", compilerController.interactiveOutput);
router.post("/interactive/:sessionId/stdin", compilerController.interactiveStdin);
router.post("/interactive/:sessionId/stop", compilerController.interactiveStop);
router.delete("/jobs/:jobId", compilerController.cancelMyQueuedJob);
router.get("/submissions/:submissionId", compilerController.getSubmission);
router.get(
  "/queue/status",
  authorize("ADMIN", "SUPER_ADMIN", "CLUB_MEMBER"),
  compilerController.queueStatus
);
router.get(
  "/monitoring",
  authorize("ADMIN", "SUPER_ADMIN"),
  compilerController.monitoring
);
router.post(
  "/monitoring/pause",
  authorize("ADMIN", "SUPER_ADMIN"),
  compilerController.pauseExecution
);
router.post(
  "/monitoring/resume",
  authorize("ADMIN", "SUPER_ADMIN"),
  compilerController.resumeExecution
);
router.delete(
  "/monitoring/jobs/:jobId",
  authorize("ADMIN", "SUPER_ADMIN"),
  compilerController.cancelQueuedJob
);

export default router;
