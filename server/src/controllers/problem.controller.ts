import { Request, Response, NextFunction } from "express";
import * as problemService from "../services/problem.service";
import {
  createProblemSchema,
  updateProblemSchema,
  listProblemsSchema,
} from "../validators/problem.validator";
import { ApiError } from "../middleware/error";
import { AuthRequest } from "../middleware/auth";

export async function createProblem(req: Request, res: Response, next: NextFunction) {
  try {
    const data = createProblemSchema.parse(req.body);
    const authReq = req as AuthRequest;
    const problem = await problemService.createProblem({ ...data, createdBy: authReq.user?.id });
    res.status(201).json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function updateProblem(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const data = updateProblemSchema.parse(req.body);
    const problem = await problemService.updateProblem(problemId, data);
    res.json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function publishProblem(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const authReq = req as AuthRequest;
    const problem = await problemService.publishProblem(problemId, authReq.user!.id);
    res.json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function approveProblem(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const authReq = req as AuthRequest;
    const problem = await problemService.approveProblem(problemId, authReq.user!.id);
    res.json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function getProblemForStudent(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const problem = await problemService.getProblemForStudent(problemId);
    res.json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function getProblemFull(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const authReq = req as AuthRequest;
    const problem = await problemService.getProblemFull(problemId, authReq.user?.role || "STUDENT");
    res.json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function listProblems(req: Request, res: Response, next: NextFunction) {
  try {
    const filter = listProblemsSchema.parse(req.query);
    const result = await problemService.listProblems(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function addTestCase(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const data = req.body;
    const testCase = await problemService.addTestCase(problemId, data);
    res.status(201).json({ success: true, data: testCase });
  } catch (err) {
    next(err);
  }
}
