import { Request, Response, NextFunction } from "express";
import * as placementService from "@/features/placement/placement.service";

export async function listRoadmaps(req: Request, res: Response, next: NextFunction) {
  try {
    const filter = {
      targetRole: req.query.targetRole as string,
      targetCompany: req.query.targetCompany as string,
      isPublic: req.query.isPublic === "true",
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
    };
    const result = await placementService.listRoadmaps(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getRoadmap(req: Request, res: Response, next: NextFunction) {
  try {
    const roadmap = await placementService.getRoadmap(req.params.roadmapId);
    res.json({ success: true, data: roadmap });
  } catch (err) {
    next(err);
  }
}

export async function listQuestions(req: Request, res: Response, next: NextFunction) {
  try {
    const filter = {
      company: req.query.company as string,
      role: req.query.role as string,
      type: req.query.type as any,
      difficulty: req.query.difficulty as any,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
      search: req.query.search as string,
    };
    const result = await placementService.listQuestions(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getQuestion(req: Request, res: Response, next: NextFunction) {
  try {
    const question = await placementService.getQuestion(req.params.questionId);
    res.json({ success: true, data: question });
  } catch (err) {
    next(err);
  }
}

export async function getCompanies(req: Request, res: Response, next: NextFunction) {
  try {
    const companies = await placementService.getCompanies();
    res.json({ success: true, data: companies });
  } catch (err) {
    next(err);
  }
}

export async function getRoles(req: Request, res: Response, next: NextFunction) {
  try {
    const roles = await placementService.getRoles();
    res.json({ success: true, data: roles });
  } catch (err) {
    next(err);
  }
}

export const placementController = {
  listRoadmaps,
  getRoadmap,
  listQuestions,
  getQuestion,
  getCompanies,
  getRoles,
};
