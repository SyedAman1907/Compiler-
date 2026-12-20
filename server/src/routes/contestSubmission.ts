import { Router } from "express";
import { authenticate, requireAuth, authorize } from "../middleware/auth";
import { requireContestAccess } from "../middleware/contestAuth";
import {
  submitContestCodeHandler,
  getMyContestSubmissionsHandler,
  getContestSubmissionsHandler,
} from "../controllers/contestSubmission.controller";

const router = Router();

// All routes require authentication
router.use(authenticate, requireAuth);

// Student: submit solution to a contest problem
router.post(
  "/:contestId/submissions",
  requireContestAccess,
  submitContestCodeHandler
);

// Student: get their own submissions
router.get(
  "/:contestId/submissions/my",
  requireContestAccess,
  getMyContestSubmissionsHandler
);

// Contest Lead/Admin: get all submissions for a contest
router.get(
  "/:contestId/submissions",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  getContestSubmissionsHandler
);

export default router;
