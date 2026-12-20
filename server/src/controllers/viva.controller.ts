import { Request, Response, NextFunction } from "express";
import { AuthRequest } from "../middleware/auth";
import { ApiError } from "../middleware/error";
import {
  getVivaConfigurations,
  createOrUpdateVivaConfiguration,
  getOrCreateVivaSession,
  generateVivaQuestions,
  submitVivaAnswer,
  submitVivaSession,
  evaluateVivaSession,
  overrideVivaMarks,
  getVivaEvaluationForReview,
  listVivaSessionsForReview,
} from "../services/viva.service";

export async function listVivaConfigurationsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { labScheduleId } = req.query;
    if (!labScheduleId || typeof labScheduleId !== "string") {
      throw new ApiError("labScheduleId is required", 400);
    }
    const data = await getVivaConfigurations(labScheduleId, req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function upsertVivaConfigurationHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await createOrUpdateVivaConfiguration(req.user!.id, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getVivaSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { labScheduleId, questionId } = req.query;
    if (!labScheduleId || !questionId) {
      throw new ApiError("labScheduleId and questionId are required", 400);
    }
    const data = await getOrCreateVivaSession(req.user!.id, String(labScheduleId), String(questionId));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function generateVivaQuestionsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { sessionId } = req.params;
    const { studentCode, language, problemTitle, problemDescription } = req.body || {};
    if (!studentCode || !language || !problemTitle) {
      throw new ApiError("studentCode, language, and problemTitle are required", 400);
    }
    const data = await generateVivaQuestions(sessionId, req.user!.id, studentCode, language, problemTitle, problemDescription);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function submitVivaAnswerHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { sessionId, questionId } = req.params;
    const { answerText, isFollowUp, followUpTo } = req.body || {};
    if (!answerText) throw new ApiError("answerText is required", 400);
    const data = await submitVivaAnswer(sessionId, req.user!.id, questionId, answerText, Boolean(isFollowUp), followUpTo || null);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function submitVivaSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { sessionId } = req.params;
    const data = await submitVivaSession(sessionId, req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function evaluateVivaSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { sessionId } = req.params;
    const data = await evaluateVivaSession(sessionId, req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function overrideVivaMarksHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { sessionId } = req.params;
    const { overriddenMarks, reason } = req.body || {};
    const data = await overrideVivaMarks(sessionId, req.user!.id, Number(overriddenMarks), reason);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getVivaEvaluationReviewHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { sessionId } = req.params;
    const data = await getVivaEvaluationForReview(sessionId, req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listVivaSessionsReviewHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await listVivaSessionsForReview(req.user!.id, {
      labScheduleId: req.query.labScheduleId ? String(req.query.labScheduleId) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      studentSearch: req.query.search ? String(req.query.search) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export const vivaController = {
  listVivaConfigurations: listVivaConfigurationsHandler,
  upsertVivaConfiguration: upsertVivaConfigurationHandler,
  getVivaSession: getVivaSessionHandler,
  generateVivaQuestions: generateVivaQuestionsHandler,
  submitVivaAnswer: submitVivaAnswerHandler,
  submitVivaSession: submitVivaSessionHandler,
  evaluateVivaSession: evaluateVivaSessionHandler,
  overrideVivaMarks: overrideVivaMarksHandler,
  getVivaEvaluationReview: getVivaEvaluationReviewHandler,
  listVivaSessionsReview: listVivaSessionsReviewHandler,
};
