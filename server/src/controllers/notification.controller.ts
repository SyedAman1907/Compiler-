import { Request, Response, NextFunction } from "express";
import * as notificationService from "../services/notification.service";
import { AuthRequest } from "../middleware/auth";

export async function listNotifications(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const filter = {
      unreadOnly: req.query.unreadOnly === "true",
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
    };
    const result = await notificationService.listNotifications(req.user!.id, filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function markRead(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { notificationId } = req.params;
    await notificationService.markRead(notificationId, req.user!.id);
    res.json({ success: true, message: "Marked as read" });
  } catch (err) {
    next(err);
  }
}

export async function markAllRead(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    await notificationService.markAllRead(req.user!.id);
    res.json({ success: true, message: "All marked as read" });
  } catch (err) {
    next(err);
  }
}
