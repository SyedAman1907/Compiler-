import { Router } from "express";
import { battleController } from "./battle.controller";
import { authenticate, requireAuth } from "@/middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

router.post("/", battleController.createBattle);
router.get("/", battleController.listBattles);
router.get("/:battleId", battleController.getBattle);
router.post("/join", battleController.joinBattle);
router.post("/join-team", battleController.joinTeam);
router.post("/create-team", battleController.createTeam);
router.post("/:battleId/leave", battleController.leaveBattle);
router.post("/submit", battleController.submitBattleSolution);
router.post("/:battleId/complete", battleController.completeBattle);
router.post("/matchmaking", battleController.createMatchmakingQueue);
router.post("/matchmaking/cancel", battleController.cancelMatchmaking);
router.get("/active", battleController.getActiveBattles);
router.get("/:userId/rating-history", battleController.getRatingHistory);
router.get("/leaderboard", battleController.getLeaderboard);

export default router;
