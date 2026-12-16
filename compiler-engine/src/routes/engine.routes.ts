import crypto from "crypto";
import { NextFunction, Request, Response, Router } from "express";
import { env } from "../config/env";
import {
  cleanupHandler,
  executeHandler,
  healthHandler,
  metricsHandler,
  pauseHandler,
  resumeHandler,
} from "../controllers/engine.controller";

function requireApiKey(req: Request, res: Response, next: NextFunction) {
  const provided = req.header("x-compiler-api-key") || "";
  const expected = env.COMPILER_ENGINE_API_KEY;
  if (!provided || provided.length !== expected.length) {
    res.status(401).json({ success: false, error: "Unauthorized compiler engine access" });
    return;
  }
  const ok = crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
  if (!ok) {
    res.status(401).json({ success: false, error: "Unauthorized compiler engine access" });
    return;
  }
  next();
}

const router = Router();

router.get("/health", healthHandler);
router.get("/metrics", requireApiKey, metricsHandler);
router.post("/execute", requireApiKey, executeHandler);
router.post("/pause", requireApiKey, pauseHandler);
router.post("/resume", requireApiKey, resumeHandler);
router.post("/cleanup", requireApiKey, cleanupHandler);

export default router;
