import { Request, Response, NextFunction } from "express";
import * as userService from "../services/user.service";
import { ApiError } from "../middleware/error";
import { AuthRequest } from "../middleware/auth";
import { z } from "zod";

const updateProfileSchema = z.object({
  fullName: z.string().optional(),
  department: z.string().optional(),
  year: z.number().int().optional(),
  semester: z.number().int().optional(),
  section: z.string().optional(),
  collegeName: z.string().optional(),
  bio: z.string().optional(),
});

export async function getProfile(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const profile = await userService.getUserProfile(req.user!.id);
    res.json({ success: true, data: profile });
  } catch (err) {
    next(err);
  }
}

export async function updateProfile(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = updateProfileSchema.parse(req.body);
    const updated = await userService.updateUserProfile(req.user!.id, data);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function listUsers(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const filter = {
      role: req.query.role as string,
      status: req.query.status as string,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
      search: req.query.search as string,
    };
    const result = await userService.listUsers(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function suspendUser(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { userId } = req.params;
    const { reason } = z.object({ reason: z.string().min(1) }).parse(req.body);
    const actorId = req.user!.id;
    await userService.suspendUser(userId, actorId, reason);
    res.json({ success: true, message: "User suspended" });
  } catch (err) {
    next(err);
  }
}

export async function unsuspendUser(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { userId } = req.params;
    await userService.unsuspendUser(userId);
    res.json({ success: true, message: "User unsuspended" });
  } catch (err) {
    next(err);
  }
}
