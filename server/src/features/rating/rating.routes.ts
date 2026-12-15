import { Router } from "express";
import { ratingController } from "./rating.controller";
import { authenticate, requireAuth } from "@/middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

router.get("/me", ratingController.getMyRating);
router.get("/:userId", ratingController.getUserRating);
router.get("/:userId/history", ratingController.getRatingHistory);
router.get("/leaderboard", ratingController.getLeaderboard);

export default router;
