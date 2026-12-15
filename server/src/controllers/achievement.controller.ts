import { Request, Response, NextFunction } from "express";
import * as achievementService from "../services/achievement.service";
import { AuthRequest } from "../middleware/auth";

export async function listAchievements(req: Request, res: Response, next: NextFunction) {
  try {
    const achievements = await achievementService.listAchievements();
    res.json({ success: true, data: achievements });
  } catch (err) {
    next(err);
  }
}

export async function getMyAchievements(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const achievements = await achievementService.getMyAchievements(req.user!.id);
    res.json({ success: true, data: achievements });
  } catch (err) {
    next(err);
  }
}

export async function awardAchievement(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { achievementId } = req.body;
    const result = await achievementService.awardAchievement(req.user!.id, achievementId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}
