import { Router } from "express";
import {
  createContest,
  updateContest,
  deleteContest,
  submitForApproval,
  approveContest,
  rejectContest,
  assignContestLead,
  registerForContest,
  getContest,
  listContests,
  updateContestStatus,
} from "../controllers/contest.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";
import { requireContestLead, requireContestAccess, requireNotContestLead } from "../middleware/contestAuth";
import { submissionRateLimiter } from "../middleware/rateLimit";

const router = Router();

// Public listing
router.get("/", listContests);
router.get("/:contestId", getContest);

// Authenticated routes
router.use(authenticate, requireAuth);

router.post("/", authorize("SUPER_ADMIN", "CLUB_MEMBER", "STUDENT"), createContest);
router.put("/:contestId", requireContestLead, updateContest);
router.delete("/:contestId", authorize("SUPER_ADMIN"), deleteContest);
router.post("/:contestId/submit-for-approval", requireContestLead, submitForApproval);
router.post("/:contestId/approve", authorize("SUPER_ADMIN"), approveContest);
router.post("/:contestId/reject", authorize("SUPER_ADMIN"), rejectContest);
router.post("/:contestId/lead", authorize("SUPER_ADMIN"), assignContestLead);
router.post("/:contestId/register", submissionRateLimiter, requireNotContestLead, registerForContest);
router.post("/:contestId/status", authorize("SUPER_ADMIN"), updateContestStatus);

export default router;
