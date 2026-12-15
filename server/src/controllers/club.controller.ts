import { Request, Response, NextFunction } from "express";
import * as clubService from "../services/club.service";
import { ApiError } from "../middleware/error";
import { AuthRequest } from "../middleware/auth";
import { z } from "zod";

const createClubSchema = z.object({
  name: z.string().min(2),
  description: z.string().optional(),
  bannerUrl: z.string().url().optional(),
  collegeName: z.string().optional(),
});

export async function createClub(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = createClubSchema.parse(req.body);
    const club = await clubService.createClub(data, req.user!.id);
    res.status(201).json({ success: true, data: club });
  } catch (err) {
    next(err);
  }
}

export async function listClubs(req: Request, res: Response, next: NextFunction) {
  try {
    const filter = {
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
      search: req.query.search as string,
    };
    const result = await clubService.listClubs(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getClub(req: Request, res: Response, next: NextFunction) {
  try {
    const club = await clubService.getClub(req.params.clubId);
    res.json({ success: true, data: club });
  } catch (err) {
    next(err);
  }
}

export async function joinClub(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const membership = await clubService.joinClub(req.params.clubId, req.user!.id);
    res.json({ success: true, data: membership });
  } catch (err) {
    next(err);
  }
}

export const clubController = { createClub, listClubs, getClub, joinClub };
