import { Request, Response, NextFunction } from "express";
import crypto from "crypto";

const CORRELATION_ID_HEADER = "x-correlation-id";

/**
 * Generates or propagates a correlation ID for every request.
 * The ID is added to the response header so clients can trace requests.
 * It is also attached to req.correlationId for use in logging and error context.
 */
export function correlationIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const incomingId = req.headers[CORRELATION_ID_HEADER] as string | undefined;
  const correlationId =
    incomingId && typeof incomingId === "string" && incomingId.length > 0
      ? incomingId
      : crypto.randomUUID();

  (req as any).correlationId = correlationId;
  res.setHeader(CORRELATION_ID_HEADER, correlationId);
  next();
}

export function getCorrelationId(req: Request): string | undefined {
  return (req as any).correlationId;
}
