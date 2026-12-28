import { Request, Response, NextFunction } from "express";
import {
  getStudentProfile,
  updateStudentProfile,
  validateLeetCodeForOnboarding,
  listStudents,
  setStudentStatus,
} from "../services/profile.service";
import { authenticate, requireAuth, authorize } from "../middleware/auth";
import { ApiError } from "../middleware/error";
import { z } from "zod";

const updateProfileSchema = z.object({
  email: z.string().trim().email("Invalid email address"),
  mobileNumber: z.string().trim().min(1, "Mobile number is required"),
  leetcodeUsername: z.string().trim().optional(),
});

export async function validateLeetCodeController(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const raw = String(req.body?.leetcodeUsername || req.body?.url || "").trim();
    if (!raw) throw new ApiError("LeetCode profile URL or username is required", 400);
    const data = await validateLeetCodeForOnboarding(authReq.user.id, raw);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getProfile(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const profile = await getStudentProfile(authReq.user.id);
    res.json({ success: true, data: profile });
  } catch (err) {
    next(err);
  }
}

export async function putProfile(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const data = updateProfileSchema.parse(req.body);
    const profile = await updateStudentProfile(authReq.user.id, data);
    res.json({ success: true, data: profile });
  } catch (err) {
    next(err);
  }
}

export async function listStudentsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const students = await listStudents();
    res.json({ success: true, data: students });
  } catch (err) {
    next(err);
  }
}

export async function toggleStudentStatus(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { registrationNumber } = req.params;
    const isActive = z.boolean().parse(req.body.isActive);
    const student = await setStudentStatus(registrationNumber, isActive);
    res.json({ success: true, data: student });
  } catch (err) {
    next(err);
  }
}

export const profileRoutes = [
  { method: "get", path: "/profile", handler: [authenticate, requireAuth, getProfile] },
  { method: "put", path: "/profile", handler: [authenticate, requireAuth, putProfile] },
  { method: "post", path: "/profile/validate-leetcode", handler: [authenticate, requireAuth, validateLeetCodeController] },
  { method: "get", path: "/students", handler: [authenticate, requireAuth, authorize("ADMIN", "SUPER_ADMIN"), listStudentsController] },
  { method: "patch", path: "/students/:registrationNumber/status", handler: [authenticate, requireAuth, authorize("ADMIN", "SUPER_ADMIN"), toggleStudentStatus] },
];
