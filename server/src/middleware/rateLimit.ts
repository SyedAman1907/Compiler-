import rateLimit from "express-rate-limit";

export const rateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15000,
  skip: (req) => req.path === "/health" || req.path === "/ready",
  keyGenerator: (req) => String((req as any).user?.id || req.headers.authorization?.slice(-24) || req.ip || "anon"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: "Too many requests, please try again later." },
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  keyGenerator: (req) => {
    const id = req.body?.registrationNumber || req.body?.email || "";
    return `${req.ip || "anon"}:${String(id).toLowerCase()}`;
  },
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: "Too many authentication attempts, please try again later." },
});

export const submissionRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: (req) => String((req as any).user?.id || req.ip || "anon"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: "Submission rate limit exceeded. Slow down." },
});
