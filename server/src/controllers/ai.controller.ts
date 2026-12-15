import { Request, Response, NextFunction } from "express";
import { ai } from "../services/ai.service";
import { AuthRequest } from "../middleware/auth";
import { authorize } from "../middleware/auth";

export async function generateProblem(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { prompt } = req.body;
    if (!prompt) {
      return next(new (require("../middleware/error").ApiError)("Prompt is required", 400));
    }
    const result = await ai.generateProblem(prompt);
    res.json({ success: true, data: result, configured: ai.isConfigured() });
  } catch (err) {
    next(err);
  }
}

export async function reviewCode(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { code, language, problemDescription } = req.body;
    const result = await ai.reviewCode(code || "", language || "", problemDescription || "");
    res.json({ success: true, data: result, configured: ai.isConfigured() });
  } catch (err) {
    next(err);
  }
}

export async function coachPerformance(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const userStats = req.body;
    const result = await ai.coachPerformance(userStats);
    res.json({ success: true, data: result, configured: ai.isConfigured() });
  } catch (err) {
    next(err);
  }
}

export const aiController = { generateProblem, reviewCode, coachPerformance };
