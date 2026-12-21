import { Router } from "express";
import { battleController } from "./battle.controller";
import { authenticate, requireAuth } from "@/middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

router.post("/", battleController.createBattle);
router.get("/", battleController.listBattles);
router.get("/active", battleController.getActiveBattles);
router.get("/leaderboard", battleController.getLeaderboard);
router.post("/join", battleController.joinBattle);
router.post("/join-team", battleController.joinTeam);
router.post("/join-by-code", battleController.joinTeam);
router.post("/create-team", battleController.createTeam);
router.post("/submit", battleController.submitBattleSolution);
router.post("/matchmaking", battleController.createMatchmakingQueue);
router.post("/matchmaking/cancel", battleController.cancelMatchmaking);
router.get("/:userId/rating-history", battleController.getRatingHistory);

router.get("/:battleId", battleController.getBattle);
router.post("/:battleId/leave", battleController.leaveBattle);
router.post("/:battleId/ready", battleController.toggleReady);
router.post("/:battleId/move", battleController.moveParticipant);
router.post("/:battleId/swap", battleController.swapParticipants);
router.post("/:battleId/remove", battleController.removeParticipant);
router.post("/:battleId/cancel", battleController.cancelBattle);
router.post("/:battleId/start", battleController.startBattle);
router.get("/:battleId/questions", battleController.getBattleQuestions);
router.get("/:battleId/scoreboard", battleController.getBattleScoreboard);
router.post("/:battleId/complete", battleController.completeBattle);

export default router;
