import { Router } from "express";
import {
  getLeaderboard,
  getGlobalLeaderboard,
  recalculateLeaderboard,
} from "../controllers/leaderboard.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

router.get("/contest/:contestId", getLeaderboard);
router.get("/global", getGlobalLeaderboard);
router.post("/contest/:contestId/recalculate", authenticate, requireAuth, authorize("SUPER_ADMIN", "CLUB_MEMBER"), recalculateLeaderboard);

export default router;
