import { Router } from "express";
import { aiController } from "../controllers/ai.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

router.post("/generate-problem", authorize("SUPER_ADMIN", "CLUB_MEMBER", "CONTEST_LEAD"), aiController.generateProblem);
router.post("/review-code", aiController.reviewCode);
router.post("/coach-performance", aiController.coachPerformance);

export default router;
