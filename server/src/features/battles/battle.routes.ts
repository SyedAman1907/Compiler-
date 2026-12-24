import { Router } from "express";
import { battleController } from "./battle.controller";
import { authenticate, requireAuth, authorize } from "@/middleware/auth";
import { prisma } from "@/lib/prisma";

const router = Router();

router.use(authenticate, requireAuth);

// Admin / Faculty Battle Question Bank management (must come before /:battleId)
router.get("/questions", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), async (_req, res, next) => {
  try {
    const questions = await prisma.question.findMany({
      orderBy: [{ isApproved: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        title: true,
        difficulty: true,
        marks: true,
        maxMarks: true,
        isPublished: true,
        isApproved: true,
        _count: { select: { testCases: true } },
      },
      take: 200,
    });
    res.json({ success: true, data: { questions } });
  } catch (err) {
    next(err);
  }
});

router.patch("/questions/:questionId", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), async (req, res, next) => {
  try {
    const updated = await prisma.question.update({
      where: { id: req.params.questionId },
      data: { isApproved: Boolean(req.body?.isApproved) },
      select: { id: true, isApproved: true, isPublished: true },
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

router.post("/", battleController.createBattle);
router.get("/", battleController.listBattles);
router.get("/active", battleController.getActiveBattles);
router.get("/history/summary", battleController.getMyBattleHistorySummary);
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
router.get("/:battleId/details", battleController.getBattleDetails);
router.get("/:battleId/result-pdf", battleController.downloadBattleResultPdf);
router.post("/:battleId/rematch", battleController.requestRematch);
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
