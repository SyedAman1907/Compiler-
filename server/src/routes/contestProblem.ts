import { Router } from "express";
import { authenticate, requireAuth, authorize } from "../middleware/auth";
import { requireContestLead, requireContestAccess } from "../middleware/contestAuth";
import {
  addContestProblemHandler,
  getContestProblemsHandler,
  updateContestProblemHandler,
  removeContestProblemHandler,
} from "../controllers/contestProblem.controller";

const router = Router();

// All routes require authentication
router.use(authenticate, requireAuth);

// Contest Lead: manage problems
router.post(
  "/:contestId/problems",
  requireContestLead,
  addContestProblemHandler
);
router.put(
  "/:contestId/problems/:problemId",
  requireContestLead,
  updateContestProblemHandler
);
router.delete(
  "/:contestId/problems/:problemId",
  requireContestLead,
  removeContestProblemHandler
);

// View problems (role-scoped by requireContestAccess)
router.get(
  "/:contestId/problems",
  requireContestAccess,
  getContestProblemsHandler
);

export default router;
