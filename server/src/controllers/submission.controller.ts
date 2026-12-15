import { Request, Response, NextFunction } from "express";
import * as submissionService from "../services/submission.service";
import {
  runCodeSchema,
  submitCodeSchema,
} from "../validators/submission.validator";
import { ApiError } from "../middleware/error";
import { AuthRequest } from "../middleware/auth";

export async function runCode(req: Request, res: Response, next: NextFunction) {
  try {
    const data = runCodeSchema.parse(req.body);
    const authReq = req as AuthRequest;
    const result = await submissionService.runCode({
      ...data,
      userId: authReq.user!.id,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function submitCode(req: Request, res: Response, next: NextFunction) {
  try {
    const data = submitCodeSchema.parse(req.body);
    const authReq = req as AuthRequest;
    const result = await submissionService.submitCode({
      ...data,
      userId: authReq.user!.id,
    });
    res.status(202).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getSubmission(req: Request, res: Response, next: NextFunction) {
  try {
    const { submissionId } = req.params;
    const authReq = req as AuthRequest;
    const submission = await submissionService.getSubmission(
      submissionId,
      authReq.user!.id,
      authReq.user!.role
    );
    res.json({ success: true, data: submission });
  } catch (err) {
    next(err);
  }
}

export async function getMySubmissions(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    const filter = {
      problemId: req.query.problemId as string,
      contestId: req.query.contestId as string,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
    };
    const result = await submissionService.getSubmissionsForUser(authReq.user!.id, filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getContestSubmissions(req: Request, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const authReq = req as AuthRequest;
    const filter = {
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 50,
      userId: req.query.userId as string,
      status: req.query.status as any,
    };
    const result = await submissionService.getSubmissionsForContest(contestId, filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}
