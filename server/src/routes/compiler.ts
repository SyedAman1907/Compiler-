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
router.get("/submissions/:submissionId", compilerController.getSubmission);
router.get(
  "/queue/status",
  authorize("SUPER_ADMIN", "CLUB_MEMBER"),
  compilerController.queueStatus
);

export default router;
