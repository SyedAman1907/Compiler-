import { Response, NextFunction } from "express";
import { ai } from "../services/ai.service";
import { AuthRequest } from "../middleware/auth";
import { ApiError } from "../middleware/error";

export async function generateProblem(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { prompt } = req.body;
    if (!prompt) {
      return next(new ApiError("Prompt is required", 400));
    }
    const result = await ai.generateProblem(String(prompt));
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

export async function explainConcept(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { question, code, language } = req.body;
    if (!question || typeof question !== "string") {
      return next(new ApiError("Question is required", 400));
    }
    const result = await ai.explainConcept(question, code, language);
    res.json({ success: true, data: result, configured: ai.isConfigured() });
  } catch (err) {
    next(err);
  }
}

export const aiController = { generateProblem, reviewCode, coachPerformance, explainConcept };
