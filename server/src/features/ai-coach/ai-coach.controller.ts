import { Request, Response, NextFunction } from "express";
import * as aiCoachService from "@/features/ai-coach/ai-coach.service";
import { z } from "zod";

export async function generateProblem(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = z.object({
      difficulty: z.enum(["EASY", "MEDIUM", "HARD"]),
      topic: z.string().min(1),
      description: z.string().optional(),
      constraints: z.array(z.string()).optional(),
      tags: z.array(z.string()).optional(),
    }).parse(req.body);
    const result = await aiCoachService.generateProblem(data);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function generateTestCases(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { problemId } = req.params;
    const { count } = z.object({ count: z.number().int().min(1).max(20).optional() }).parse(req.query);
    const result = await aiCoachService.generateTestCases(problemId, count || 5);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function estimateDifficulty(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = z.object({
      title: z.string().min(1),
      description: z.string().min(1),
      constraints: z.string().optional(),
    }).parse(req.body);
    const result = await aiCoachService.estimateDifficulty(data.title, data.description, data.constraints);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function reviewCode(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = z.object({
      code: z.string().min(1),
      language: z.string(),
      problemDescription: z.string(),
      expectedOutput: z.string().optional(),
      testCases: z.array(z.object({ input: z.string(), expectedOutput: z.string() })).optional(),
    }).parse(req.body);
    const result = await aiCoachService.reviewCode(data);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function debugCode(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = z.object({
      code: z.string().min(1),
      language: z.string(),
      errorMessage: z.string().min(1),
      problemDescription: z.string().optional(),
    }).parse(req.body);
    const result = await aiCoachService.debugCode(data);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function estimateComplexity(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = z.object({
      code: z.string().min(1),
      language: z.string(),
    }).parse(req.body);
    const result = await aiCoachService.estimateComplexity(data.code, data.language);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function generateRoadmap(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = z.object({
      targetRole: z.string().min(1),
      targetCompany: z.string().optional(),
      currentLevel: z.enum(["beginner", "intermediate", "advanced"]),
      weeks: z.number().int().min(1).max(52),
    }).parse(req.body);
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const result = await aiCoachService.generateLearningRoadmap(data, userId);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function mockInterview(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = z.object({
      type: z.enum(["TECHNICAL", "BEHAVIORAL", "SYSTEM_DESIGN", "CODING", "ML_CASE"]),
      jobRole: z.string().min(1),
      experienceLevel: z.string().min(1),
      focusAreas: z.array(z.string()).optional(),
    }).parse(req.body);
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const result = await aiCoachService.conductMockInterview(data, userId);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function weeklyReport(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const result = await aiCoachService.generateWeeklyReport(userId);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function configStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await aiCoachService.getAIConfigStatus();
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export const aiCoachController = {
  generateProblem,
  generateTestCases,
  estimateDifficulty,
  reviewCode,
  debugCode,
  estimateComplexity,
  generateRoadmap,
  mockInterview,
  weeklyReport,
  configStatus,
};
