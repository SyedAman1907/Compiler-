import { Router } from "express";
import { aiCoachController } from "./ai-coach.controller";
import { authenticate, requireAuth, authorize } from "@/middleware/auth";

const router = Router();

router.get("/config", aiCoachController.configStatus);

// AI generation - available to club members and leads
router.post("/generate-problem", authenticate, requireAuth, authorize("SUPER_ADMIN", "CLUB_MEMBER", "CONTEST_LEAD"), aiCoachController.generateProblem);
router.post("/problems/:problemId/test-cases", authenticate, requireAuth, aiCoachController.generateTestCases);
router.post("/estimate-difficulty", authenticate, requireAuth, aiCoachController.estimateDifficulty);

// Code assistance - available to all authenticated users
router.post("/review-code", authenticate, requireAuth, aiCoachController.reviewCode);
router.post("/debug-code", authenticate, requireAuth, aiCoachController.debugCode);
router.post("/estimate-complexity", authenticate, requireAuth, aiCoachController.estimateComplexity);

// Roadmap and interviews - authenticated users
router.post("/roadmap", authenticate, requireAuth, aiCoachController.generateRoadmap);
router.post("/mock-interview", authenticate, requireAuth, aiCoachController.mockInterview);
router.get("/weekly-report", authenticate, requireAuth, aiCoachController.weeklyReport);

export default router;
