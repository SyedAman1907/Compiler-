/**
 * CYNEX CodeArena - Admin Authorization Middleware
 *
 * Restricts compiler management endpoints to authorized users (ADMIN, SUPER_ADMIN).
 * Students and faculty cannot access administrative compiler functions such as
 * runtime installation, queue management, or system-level configuration.
 */

import { Request, Response, NextFunction } from "express";
import { AuthRequest } from "./auth";
import { ApiError } from "./error";

export function requireAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    return next(new ApiError("Authentication required", 401));
  }
  if (req.user.role !== "ADMIN" && req.user.role !== "SUPER_ADMIN") {
    return next(new ApiError("Admin access required", 403));
  }
  next();
}

export function requireAdminOrFaculty(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    return next(new ApiError("Authentication required", 401));
  }
  const allowedRoles = ["ADMIN", "SUPER_ADMIN", "FACULTY"];
  if (!allowedRoles.includes(req.user.role)) {
    return next(new ApiError("Insufficient permissions", 403));
  }
  next();
}
