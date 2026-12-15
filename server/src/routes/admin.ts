import { Router } from "express";
import {
  getDashboardStats,
  getRecentActivity,
  getSuspiciousActivities,
  listContests,
  listProposals,
  processProposal,
  getAuditLogs,
  getPlatformSettings,
  updatePlatformSetting,
} from "../controllers/admin.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

router.use(authenticate, requireAuth, authorize("SUPER_ADMIN"));

router.get("/dashboard", getDashboardStats);
router.get("/activity", getRecentActivity);
router.get("/suspicious", getSuspiciousActivities);
router.get("/contests", listContests);
router.get("/proposals", listProposals);
router.post("/proposals/:proposalId/process", processProposal);
router.get("/audit-logs", getAuditLogs);
router.get("/settings", getPlatformSettings);
router.put("/settings/:key", updatePlatformSetting);

export default router;
