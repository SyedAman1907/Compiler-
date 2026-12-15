import { Request, Response, NextFunction } from "express";
import * as ratingService from "@/features/rating/rating.service";

export async function getUserRating(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { userId } = req.params;
    const rating = await ratingService.getUserRating(userId);
    if (!rating) { res.json({ success: true, data: null }); return; }
    res.json({ success: true, data: rating });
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
    const result = await ratingService.getRatingHistory(userId, filter);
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
    const result = await ratingService.getLeaderboard(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function getMyRating(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const rating = await ratingService.getUserRating(userId);
    res.json({ success: true, data: rating });
  } catch (err) {
    return next(err);
  }
}

export const ratingController = {
  getUserRating,
  getRatingHistory,
  getLeaderboard,
  getMyRating,
};
