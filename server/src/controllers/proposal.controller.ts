import { Request, Response, NextFunction } from "express";
import * as proposalService from "../services/proposal.service";
import { AuthRequest } from "../middleware/auth";
import { z } from "zod";

const createProposalSchema = z.object({
  title: z.string().min(2),
  objective: z.string().optional(),
  expectedParticipants: z.number().int().positive().optional(),
  proposedSchedule: z.any().optional(),
  problemTopics: z.array(z.string()).optional(),
  reason: z.string().optional(),
  clubId: z.string().optional(),
});

export async function createProposal(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = createProposalSchema.parse(req.body);
    const proposal = await proposalService.createProposal(data, req.user!.id);
    res.status(201).json({ success: true, data: proposal });
  } catch (err) {
    next(err);
  }
}

export async function listProposals(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const filter = {
      status: req.query.status as string,
      userId: req.query.userId as string,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
    };
    const result = await proposalService.listProposals(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getProposal(req: Request, res: Response, next: NextFunction) {
  try {
    const proposal = await proposalService.getProposal(req.params.proposalId);
    res.json({ success: true, data: proposal });
  } catch (err) {
    next(err);
  }
}
