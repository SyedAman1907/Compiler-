import { Request, Response, NextFunction } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { ApiError } from "./error";

export interface AuthUser {
  id: string;
  email: string;
  role: string;
  registrationNumber?: string | null;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export function authenticate(req: AuthRequest, res: Response, next: NextFunction): void {
  const token = req.cookies?.accessToken || req.headers.authorization?.split(" ")[1];

  if (!token) {
    return next(new ApiError("Authentication required", 401));
  }

  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtPayload & {
      userId: string;
      email: string;
      role: string;
    };

    req.user = {
      id: decoded.userId,
      email: decoded.email,
      role: decoded.role,
    };

    next();
  } catch {
    return next(new ApiError("Invalid or expired token", 401));
  }
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    return next(new ApiError("Authentication required", 401));
  }
  next();
}

export function authorize(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new ApiError("Authentication required", 401));
    }
    if (!roles.includes(req.user.role)) {
      return next(new ApiError("Insufficient permissions", 403));
    }
    next();
  };
}

// Object-level: user must own resource or be admin/club member/contest lead of the contest
export function requireOwnershipOrAdmin(
  getOwnerId: (req: AuthRequest) => string | Promise<string>
) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      return next(new ApiError("Authentication required", 401));
    }
    if (req.user.role === "SUPER_ADMIN") return next();

    try {
      const ownerId = await getOwnerId(req);
      if (ownerId === req.user.id) return next();
      return next(new ApiError("You do not own this resource", 403));
    } catch (err) {
      return next(new ApiError("Authorization check failed", 403));
    }
  };
}

export async function ensureNotSuspended(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user) {
    return next(new ApiError("Authentication required", 401));
  }
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { id: true, isSuspended: true },
  });
  if (!user) {
    return next(new ApiError("User not found", 404));
  }
  if (user.isSuspended) {
    return next(new ApiError("Account is suspended", 403));
  }
  next();
}

export async function ensureOnboardingComplete(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user || req.user.role !== "STUDENT") {
    return next();
  }
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { registrationNumber: true },
  });
  if (!user?.registrationNumber) {
    return next();
  }
  const master = await prisma.studentMaster.findUnique({
    where: { registrationNumber: user.registrationNumber },
    select: { profileCompleted: true },
  });
  if (master && !master.profileCompleted) {
    res.status(403).json({
      success: false,
      code: "ONBOARDING_REQUIRED",
      error: "Please complete your one-time student profile (Email, Mobile +91, and LeetCode profile) before accessing the portal.",
    });
    return;
  }
  next();
}
