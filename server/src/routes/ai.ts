import { Router, Response, NextFunction } from "express";
import { aiController } from "../controllers/ai.controller";
import { authenticate, requireAuth, authorize, AuthRequest } from "../middleware/auth";
import { rateLimiter } from "../middleware/rateLimit";
import { getActiveAssessmentPolicy } from "../services/assessmentPolicy.service";

const router = Router();

async function requirePracticeAiAccess(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, error: "Authentication required" });
      return;
    }
    const policy = await getActiveAssessmentPolicy(req.user.id);
    if (!policy.allowAi) {
      res.status(403).json({
        success: false,
        error: `AI assistance is disabled during active ${policy.mode.toLowerCase()} assessments.`,
      });
      return;
    }
    next();
  } catch (err) {
    next(err);
  }
}

router.use(authenticate, requireAuth, rateLimiter, requirePracticeAiAccess);

router.post(
  "/generate-problem",
  authorize("ADMIN", "SUPER_ADMIN", "FACULTY", "CLUB_MEMBER", "CONTEST_LEAD"),
  aiController.generateProblem
);
router.post("/review-code", aiController.reviewCode);
router.post("/coach-performance", aiController.coachPerformance);
router.post("/explain", aiController.explainConcept);

export default router;
