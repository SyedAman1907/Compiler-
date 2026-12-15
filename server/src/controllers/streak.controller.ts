import { Request, Response, NextFunction } from "express";
import * as streakService from "../services/streak.service";
import { AuthRequest } from "../middleware/auth";

export async function getStreak(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const streak = await streakService.getStreak(req.user!.id);
    res.json({ success: true, data: streak });
  } catch (err) {
    next(err);
  }
}

export async function updateStreak(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const streak = await streakService.updateStreak(req.user!.id);
    res.json({ success: true, data: streak });
  } catch (err) {
    next(err);
  }
}
