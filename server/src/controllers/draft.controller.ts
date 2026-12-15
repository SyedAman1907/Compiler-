import { Request, Response, NextFunction } from "express";
import * as draftService from "../services/draft.service";
import { AuthRequest } from "../middleware/auth";

export async function getDraft(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const draft = await draftService.getDraft(req.user!.id, problemId);
    res.json({ success: true, data: draft });
  } catch (err) {
    next(err);
  }
}

export async function saveDraft(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const { language, code } = req.body;
    const draft = await draftService.saveDraft(req.user!.id, problemId, language, code);
    res.json({ success: true, data: draft });
  } catch (err) {
    next(err);
  }
}

export async function deleteDraft(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    await draftService.deleteDraft(req.user!.id, problemId);
    res.json({ success: true, message: "Draft deleted" });
  } catch (err) {
    next(err);
  }
}
