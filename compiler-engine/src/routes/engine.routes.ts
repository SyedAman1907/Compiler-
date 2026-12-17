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
import { interactiveManager } from "../services/interactive.service";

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
router.post("/interactive/start", requireApiKey, async (req, res) => {
  try {
    const data = await interactiveManager.startSession(req.body);
    res.json({ success: true, data });
  } catch (err: any) {
    res.status(503).json({ success: false, error: err?.message || "Failed to start interactive session" });
  }
});
router.get("/interactive/:sessionId/output", requireApiKey, (req, res) => {
  const cursor = Number(req.query.cursor || 0);
  const data = interactiveManager.pollOutput(req.params.sessionId, Number.isFinite(cursor) ? cursor : 0);
  if (!data) {
    res.status(404).json({ success: false, error: "Session not found" });
    return;
  }
  res.json({ success: true, data });
});
router.post("/interactive/:sessionId/stdin", requireApiKey, (req, res) => {
  const ok = interactiveManager.sendInput(req.params.sessionId, String(req.body?.input ?? ""), Boolean(req.body?.eof));
  if (!ok) {
    res.status(404).json({ success: false, error: "Active session not found" });
    return;
  }
  res.json({ success: true });
});
router.post("/interactive/:sessionId/stop", requireApiKey, async (req, res) => {
  const ok = await interactiveManager.stopSession(req.params.sessionId);
  res.json({ success: true, data: { stopped: ok } });
});
router.post("/pause", requireApiKey, pauseHandler);
router.post("/resume", requireApiKey, resumeHandler);
router.post("/cleanup", requireApiKey, cleanupHandler);

export default router;
