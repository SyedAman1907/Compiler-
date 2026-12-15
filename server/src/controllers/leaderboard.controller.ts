import { Request, Response, NextFunction } from "express";
import * as leaderboardService from "../services/leaderboard.service";
import { ApiError } from "../middleware/error";

export async function getLeaderboard(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const filter = {
      groupBy: req.query.groupBy as any,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 50,
    };
    const result = await leaderboardService.getLeaderboard(contestId, filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getGlobalLeaderboard(req: Request, res: Response, next: NextFunction) {
  try {
    const filter = {
      groupBy: req.query.groupBy as any,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 50,
    };
    const result = await leaderboardService.getGlobalLeaderboard(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function recalculateLeaderboard(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const result = await leaderboardService.recalculateContestLeaderboard(contestId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}
