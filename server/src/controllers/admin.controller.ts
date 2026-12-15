import { Request, Response, NextFunction } from "express";
import * as adminService from "../services/admin.service";
import { ApiError } from "../middleware/error";
import { AuthRequest } from "../middleware/auth";

export async function getDashboardStats(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const stats = await adminService.getDashboardStats();
    res.json({ success: true, data: stats });
  } catch (err) {
    next(err);
  }
}

export async function getRecentActivity(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;
    const activity = await adminService.getRecentActivity(limit);
    res.json({ success: true, data: activity });
  } catch (err) {
    next(err);
  }
}

export async function getSuspiciousActivities(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
    const activities = await adminService.getSuspiciousActivities(limit);
    res.json({ success: true, data: activities });
  } catch (err) {
    next(err);
  }
}

export async function listContests(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const filter = {
      status: req.query.status as string,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
    };
    const result = await adminService.listContestsForAdmin(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function listProposals(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const filter = {
      status: req.query.status as string,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
    };
    const result = await adminService.listProposalsForAdmin(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function processProposal(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { proposalId } = req.params;
    const { status, notes } = req.body;
    const actorId = req.user!.id;
    const result = await adminService.processProposal(proposalId, actorId, status, notes);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getAuditLogs(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const filter = {
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 50,
      actorId: req.query.actorId as string,
      action: req.query.action as string,
    };
    const result = await adminService.getAuditLogs(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getPlatformSettings(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const settings = await adminService.getPlatformSettings();
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
}

export async function updatePlatformSetting(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { key } = req.params;
    const { value } = req.body;
    const actorId = req.user!.id;
    const result = await adminService.updatePlatformSetting(key, value, actorId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}
