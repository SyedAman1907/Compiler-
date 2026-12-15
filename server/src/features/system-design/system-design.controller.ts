import { Request, Response, NextFunction } from "express";
import * as sdService from "@/features/system-design/system-design.service";
import { z } from "zod";

const submitDesignSchema = z.object({
  diagramData: z.string().min(1),
  description: z.string().min(1),
  architectureNotes: z.string().optional(),
});

export async function listChallenges(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const filter = {
      type: req.query.type as string,
      difficulty: req.query.difficulty as string,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
    };
    const result = await sdService.listChallenges(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function getChallenge(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const challenge = await sdService.getChallenge(req.params.challengeId);
    res.json({ success: true, data: challenge });
  } catch (err) {
    return next(err);
  }
}

export async function submitDesign(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = submitDesignSchema.parse(req.body);
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).json({ success: false, error: "Authentication required" }); return; }
    const result = await sdService.submitDesign(req.params.challengeId, userId, {
      diagramData: data.diagramData,
      description: data.description,
      architectureNotes: data.architectureNotes ?? "",
    });
    res.status(202).json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export async function getDesignSubmissions(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const filter = {
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 50,
      userId: req.query.userId as string,
    };
    const result = await sdService.getDesignSubmissions(req.params.challengeId, filter);
    res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
}

export const systemDesignController = {
  listChallenges,
  getChallenge,
  submitDesign,
  getDesignSubmissions,
};
