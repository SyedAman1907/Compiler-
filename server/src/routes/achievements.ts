import { Router } from "express";
import {
  listAchievements,
  getMyAchievements,
  awardAchievement,
} from "../controllers/achievement.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

router.get("/", listAchievements);

router.use(authenticate, requireAuth);
router.get("/my", getMyAchievements);
router.post("/award", authorize("SUPER_ADMIN", "CLUB_MEMBER"), awardAchievement);

export default router;
