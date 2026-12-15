import { Request, Response, NextFunction } from "express";
import * as ceService from "../services/contest-extensions.service";
import { z } from "zod";
import { AuthRequest } from "../middleware/auth";
import { ApiError } from "../middleware/error";

const clarificationSchema = z.object({
  question: z.string().min(1),
  isPublic: z.boolean().optional(),
});

const disputeSchema = z.object({
  submissionId: z.string(),
  reason: z.string().min(1),
});

const waitlistSchema = z.object({});

const templateSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  isPublic: z.boolean().optional(),
  config: z.any(),
  problemIds: z.array(z.string()).optional(),
});

const cloneTemplateSchema = z.object({
  title: z.string().min(1),
  contestData: z.any().optional(),
});

const rejudgeSchema = z.object({
  reason: z.string().min(1),
});

export async function createClarification(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const data = clarificationSchema.parse(req.body);
    const clarification = await ceService.createClarification(contestId, req.user!.id, data.question, data.isPublic ?? false);
    res.status(201).json({ success: true, data: clarification });
  } catch (err) { next(err); }
}

export async function listClarifications(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const result = await ceService.listClarifications(contestId);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function answerClarification(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { clarificationId } = req.params;
    const { answer, isPublic } = z.object({ answer: z.string().min(1), isPublic: z.boolean().optional() }).parse(req.body);
    const clarification = await ceService.answerClarification(clarificationId, req.user!.id, answer, isPublic ?? false);
    res.json({ success: true, data: clarification });
  } catch (err) { next(err); }
}

export async function createDispute(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const data = disputeSchema.parse(req.body);
    const dispute = await ceService.createDispute(contestId, data.submissionId, req.user!.id, data.reason);
    res.status(201).json({ success: true, data: dispute });
  } catch (err) { next(err); }
}

export async function listDisputes(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const result = await ceService.listDisputes(contestId);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function resolveDispute(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { disputeId } = req.params;
    const { resolution, status } = z.object({ resolution: z.string().min(1), status: z.enum(["RESOLVED", "REJECTED"]) }).parse(req.body);
    const dispute = await ceService.resolveDispute(disputeId, req.user!.id, resolution, status);
    res.json({ success: true, data: dispute });
  } catch (err) { next(err); }
}

export async function createWaitlist(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const waitlist = await ceService.createWaitlist(contestId, req.user!.id);
    res.status(201).json({ success: true, data: waitlist });
  } catch (err) { next(err); }
}

export async function listWaitlists(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const result = await ceService.listWaitlists(contestId);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function admitWaitlist(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { waitlistId } = req.params;
    const waitlist = await ceService.admitWaitlist(waitlistId, req.user!.id);
    res.json({ success: true, data: waitlist });
  } catch (err) { next(err); }
}

export async function createTemplate(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = templateSchema.parse(req.body);
    const template = await ceService.createTemplate(req.user!.id, data.name, data.description, data.isPublic ?? false, data.config, data.problemIds ?? []);
    res.status(201).json({ success: true, data: template });
  } catch (err) { next(err); }
}

export async function listTemplates(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await ceService.listTemplates();
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function cloneTemplate(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { templateId } = req.params;
    const data = cloneTemplateSchema.parse(req.body);
    const contest = await ceService.cloneTemplate(templateId, req.user!.id, data.title, data.contestData);
    res.status(201).json({ success: true, data: contest });
  } catch (err) { next(err); }
}

export async function createRejudge(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { submissionId } = req.params;
    const data = rejudgeSchema.parse(req.body);
    const job = await ceService.createRejudge(submissionId, req.user!.id, data.reason);
    res.status(201).json({ success: true, data: job });
  } catch (err) { next(err); }
}

export async function listRejudgeJobs(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await ceService.listRejudgeJobs();
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function processRejudge(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { jobId } = req.params;
    const job = await ceService.processRejudge(jobId, req.user!.id);
    res.json({ success: true, data: job });
  } catch (err) { next(err); }
}

export const contestExtensionsController = {
  createClarification,
  listClarifications,
  answerClarification,
  createDispute,
  listDisputes,
  resolveDispute,
  createWaitlist,
  listWaitlists,
  admitWaitlist,
  createTemplate,
  listTemplates,
  cloneTemplate,
  createRejudge,
  listRejudgeJobs,
  processRejudge,
};
