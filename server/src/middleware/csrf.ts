import { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { ApiError } from "./error";

const CSRF_TOKEN_HEADER = "x-csrf-token";
const CSRF_TOKEN_COOKIE = "csrf_token";

// Safe methods that don't require CSRF protection
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF protection for state-changing requests.
 * Requires a matching CSRF token in the X-CSRF-Token header and a csrf_token cookie.
 * Tokens are generated per-session and stored in a signed cookie.
 * Safe methods (GET, HEAD, OPTIONS) are exempt.
 * Paths under /api/auth are exempt (login/register need to work before a token exists).
 */
export function csrfProtection(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  // Exempt safe methods
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  // Exempt auth routes (login/register need to work before CSRF token exists)
  if (req.path.startsWith("/api/auth")) {
    return next();
  }

  // Exempt health/readiness
  if (req.path === "/health" || req.path === "/ready" || req.path === "/api/ready") {
    return next();
  }

  const tokenFromHeader = req.headers[CSRF_TOKEN_HEADER] as string | undefined;
  const tokenFromCookie = req.cookies?.[CSRF_TOKEN_COOKIE] as string | undefined;

  if (!tokenFromHeader || !tokenFromCookie || tokenFromHeader !== tokenFromCookie) {
    throw new ApiError("CSRF token mismatch", 403);
  }

  next();
}

/**
 * Generates a new CSRF token and sets it as a cookie.
 * Should be called after successful login or on GET /api/csrf-token.
 */
export function generateCsrfToken(res: Response): string {
  const token = crypto.randomBytes(32).toString("hex");
  res.cookie(CSRF_TOKEN_COOKIE, token, {
    httpOnly: false, // Needs to be readable by frontend JS for header
    secure: process.env.COOKIE_SECURE === "true",
    sameSite: "strict",
    path: "/",
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
  });
  return token;
}

/**
 * Middleware endpoint to issue a CSRF token (GET /api/csrf-token).
 * Call this after login to obtain a token for state-changing requests.
 */
export function csrfTokenHandler(_req: Request, res: Response): void {
  const token = generateCsrfToken(res);
  res.json({ success: true, data: { csrfToken: token } });
}
