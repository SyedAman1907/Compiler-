import { Request, Response, NextFunction } from "express";
import * as certificateService from "../services/certificate.service";
import { ApiError } from "../middleware/error";
import { AuthRequest } from "../middleware/auth";
import { z } from "zod";

export async function generateCertificate(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { userId, contestId, type } = z.object({
      userId: z.string(),
      contestId: z.string().optional().nullable(),
      type: z.enum(["PARTICIPATION", "FIRST_PLACE", "SECOND_PLACE", "THIRD_PLACE", "ORGANIZATION", "LEADERSHIP"]),
    }).parse(req.body);

    const actorId = req.user!.id;
    // Authorization: users can generate for themselves; admins/leads for others
    if (userId !== req.user!.id && !["SUPER_ADMIN", "CLUB_MEMBER", "CONTEST_LEAD"].includes(req.user!.role)) {
      throw new ApiError("Not authorized to generate certificate for this user", 403);
    }

    const result = await certificateService.generateCertificate(userId, contestId ?? null, type, actorId);
    res.status(201).json({ success: true, data: result.certificate });
  } catch (err) {
    next(err);
  }
}

export async function getCertificate(req: Request, res: Response, next: NextFunction) {
  try {
    const { certificateId } = req.params;
    const cert = await certificateService.getCertificate(certificateId);
    if (!cert) return next(new ApiError("Certificate not found", 404));
    res.json({ success: true, data: cert });
  } catch (err) {
    next(err);
  }
}

export async function listMyCertificates(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const certs = await certificateService.listMyCertificates(req.user!.id);
    res.json({ success: true, data: certs });
  } catch (err) {
    next(err);
  }
}

export async function listCertificates(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const filter = {
      userId: req.query.userId as string,
      type: req.query.type as string,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
    };
    const result = await certificateService.listCertificates(filter);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}
