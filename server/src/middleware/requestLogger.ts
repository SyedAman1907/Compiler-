import { Request, Response, NextFunction } from "express";
import { getCorrelationId } from "./correlationId";
import { logger } from "../lib/logger";

export const requestLogger = (req: Request, res: Response, next: NextFunction): void => {
  const start = Date.now();
  const correlationId = getCorrelationId(req);
  res.on("finish", () => {
    const durationMs = Date.now() - start;
    if (process.env.NODE_ENV === "development") {
      console.log(
        `${req.method} ${req.originalUrl} ${res.statusCode} - ${durationMs}ms [cid:${correlationId}]`
      );
    } else if (res.statusCode >= 500 || durationMs >= 2000) {
      logger.warn("[HTTP] Slow or failed request", {
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs,
        correlationId,
      });
    }
  });
  next();
};
