import { Request, Response, NextFunction } from "express";
import * as battleService from "@/features/battles/battle.service";
import { z } from "zod";
import { normalizedExecutionLanguageSchema } from "@/utils/language";

const createBattleSchema = z.object({
  title: z.string().min(3),
  description: z.string().optional(),
  type: z.enum(["DUEL_1V1", "MULTIPLAYER", "TEAM", "DEBUGGING", "OPTIMIZATION", "BLIND", "REVERSE", "GOLF", "SQL", "SYSTEM_DESIGN"]),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD", "MIXED"]).optional(),
  problemId: z.string().optional(),
  timeLimitMinutes: z.number().int().positive().optional(),
  maxPlayers: z.number().int().min(2).max(8).optional(),
  isPrivate: z.boolean().optional(),
});

const joinBattleSchema = z.object({ battleId: z.string() });
const createTeamSchema = z.object({
  title: z.string().min(3),
  description: z.string().optional(),
  type: z.enum(["TEAM"]),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD", "MIXED"]),
  timeLimitMinutes: z.number().int().positive().optional(),
  maxPlayers: z.number().int().min(2).max(8).optional(),
  teamName: z.string().min(1),
});
const joinTeamSchema = z.object({
  invitationCode: z.string().min(3),
  preferredTeam: z.enum(["A", "B"]).optional(),
});
const submitSolutionSchema = z.object({
  battleId: z.string().uuid(),
  problemId: z.string().uuid(),
  battleQuestionId: z.string().uuid().optional(),
  participantId: z.string().uuid().optional(),
  language: normalizedExecutionLanguageSchema,
  code: z.string().min(1),
  stdin: z.string().optional(),
});

export async function createBattle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = createBattleSchema.parse(req.body);
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const battle = await battleService.createBattle(data, userId);
    res.status(201).json({ success: true, data: battle });
  } catch (err) {
    return next(err);
  }
}

export async function createTeam(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = createTeamSchema.parse(req.body);
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const result = await battleService.createTeam(data, userId);
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function joinTeam(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = joinTeamSchema.parse(req.body);
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const result = await battleService.joinTeam(data.invitationCode, userId, data.preferredTeam);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function getActiveBattles(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const battles = await battleService.getActiveBattles(userId);
    res.json({ success: true, data: battles });
  } catch (err) {
    return next(err);
  }
}

export async function listBattles(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const filter = {
      status: req.query.status as any,
      type: req.query.type as any,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
      userId: req.query.userId as string,
    };
    const result = await battleService.listBattles(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function getBattle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const battle = await battleService.getBattle(req.params.battleId);
    res.json({ success: true, data: battle });
  } catch (err) {
    return next(err);
  }
}

export async function joinBattle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { battleId } = joinBattleSchema.parse(req.body);
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const participant = await battleService.joinBattle(battleId, userId);
    res.json({ success: true, data: participant });
  } catch (err) {
    return next(err);
  }
}

export async function leaveBattle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { battleId } = req.params;
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    await battleService.leaveBattle(battleId, userId);
    res.json({ success: true, message: "Left battle" });
  } catch (err) {
    return next(err);
  }
}

export async function submitBattleSolution(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = submitSolutionSchema.parse(req.body);
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const result = await battleService.submitBattleSolution(
      data.battleId,
      userId,
      data.problemId,
      data.language,
      data.code,
      {
        battleQuestionId: data.battleQuestionId,
        participantId: data.participantId,
      },
    );
    res.status(202).json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function completeBattle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { battleId } = req.params;
    const results = z.array(
      z.object({
        userId: z.string(),
        score: z.number(),
        problemsSolved: z.number(),
        penalty: z.number(),
      }),
    ).parse(req.body.results);
    const battle = await battleService.completeBattle(battleId, results);
    res.json({ success: true, data: battle });
  } catch (err) {
    return next(err);
  }
}

export async function createMatchmakingQueue(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = z.object({
      battleType: z.enum(["DUEL_1V1", "MULTIPLAYER", "TEAM", "DEBUGGING", "OPTIMIZATION", "BLIND", "REVERSE", "GOLF", "SQL", "SYSTEM_DESIGN"]),
      minElo: z.number().int().optional(),
      maxElo: z.number().int().optional(),
    }).parse(req.body);
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const queue = await battleService.createMatchmakingQueue(data, userId);
    res.json({ success: true, data: queue });
  } catch (err) {
    return next(err);
  }
}

export async function cancelMatchmaking(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    await battleService.cancelMatchmaking(userId);
    res.json({ success: true, message: "Matchmaking cancelled" });
  } catch (err) {
    return next(err);
  }
}

export async function getRatingHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { userId } = req.params;
    const filter = {
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 50,
    };
    const result = await battleService.getRatingHistoryApi(userId, filter);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function getLeaderboard(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const filter = {
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 50,
      division: req.query.division as any,
    };
    const result = await battleService.getLeaderboardApi(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function toggleReady(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const data = await battleService.toggleReady(req.params.battleId, userId, Boolean(req.body?.ready));
    res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

export async function moveParticipant(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const team = req.body?.team === "B" ? "B" : "A";
    const data = await battleService.moveParticipantTeam(req.params.battleId, userId, String(req.body?.userId || ""), team);
    res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

export async function swapParticipants(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const data = await battleService.swapParticipants(
      req.params.battleId,
      userId,
      String(req.body?.userAId || ""),
      String(req.body?.userBId || "")
    );
    res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

export async function removeParticipant(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const data = await battleService.removeParticipant(req.params.battleId, userId, String(req.body?.userId || ""));
    res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

export async function cancelBattle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const data = await battleService.cancelBattle(req.params.battleId, userId);
    res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

export async function startBattle(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const data = await battleService.startBattle(req.params.battleId, userId);
    res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

export async function getBattleQuestions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const data = await battleService.getBattleQuestions(req.params.battleId, userId);
    res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

export async function getBattleScoreboard(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await battleService.getBattleScoreboard(req.params.battleId);
    res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

export async function getBattleDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = (req as any).user;
    if (!user?.id) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const data = await battleService.getBattleDetails(req.params.battleId, user.id, user.role || "STUDENT");
    res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

export async function requestRematch(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const battle = await battleService.requestRematch(req.params.battleId, userId);
    res.status(201).json({ success: true, data: battle });
  } catch (err) {
    return next(err);
  }
}

export async function getMyBattleHistorySummary(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const data = await battleService.getMyBattleHistorySummary(userId);
    res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
}

export async function downloadBattleResultPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = (req as any).user;
    if (!user?.id) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const buf = await battleService.generateBattleResultPdf(req.params.battleId, user.id, user.role || "STUDENT");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="RGMCSE_BATTLE_RESULT_${req.params.battleId.slice(0, 8)}.pdf"`);
    res.send(buf);
  } catch (err) {
    return next(err);
  }
}

export const battleController = {
  createBattle,
  createTeam,
  joinTeam,
  getActiveBattles,
  listBattles,
  getBattle,
  getBattleDetails,
  requestRematch,
  getMyBattleHistorySummary,
  downloadBattleResultPdf,
  joinBattle,
  leaveBattle,
  toggleReady,
  moveParticipant,
  swapParticipants,
  removeParticipant,
  cancelBattle,
  startBattle,
  getBattleQuestions,
  getBattleScoreboard,
  submitBattleSolution,
  completeBattle,
  createMatchmakingQueue,
  cancelMatchmaking,
  getRatingHistory,
  getLeaderboard,
};
