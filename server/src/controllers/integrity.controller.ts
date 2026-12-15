import { Request, Response, NextFunction } from "express";
import * as integrityService from "../services/integrity.service";
import { AuthRequest } from "../middleware/auth";
import { authorize } from "../middleware/auth";

export async function logIntegrityEvent(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = req.body;
    const event = await integrityService.logIntegrityEvent({
      contestId: data.contestId,
      userId: req.user!.id,
      type: data.type,
      severity: data.severity || "LOW",
      description: data.description,
    });
    res.status(201).json({ success: true, data: event });
  } catch (err) {
    next(err);
  }
}

export async function listIntegrityEvents(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const filter = {
      contestId: req.query.contestId as string,
      severity: req.query.severity as any,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 50,
    };
    const result = await integrityService.listIntegrityEvents(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export const integrityController = {
  logIntegrityEvent,
  listIntegrityEvents,
};
