import { Router } from "express";
import {
  runCode,
  submitCode,
  getSubmission,
  getMySubmissions,
  getContestSubmissions,
} from "../controllers/submission.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";
import { requireContestAccess } from "../middleware/contestAuth";
import { submissionRateLimiter } from "../middleware/rateLimit";

const router = Router();

router.use(authenticate, requireAuth);

router.post("/run", submissionRateLimiter, runCode);
router.post("/submit", submissionRateLimiter, submitCode);
router.get("/:submissionId", getSubmission);
router.get("/my", getMySubmissions);
router.get("/contest/:contestId", requireContestAccess, getContestSubmissions);

export default router;
