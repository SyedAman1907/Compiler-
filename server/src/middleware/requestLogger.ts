import { Request, Response, NextFunction } from "express";
import { getCorrelationId } from "./correlationId";

export const requestLogger = (req: Request, res: Response, next: NextFunction): void => {
  const start = Date.now();
  const correlationId = getCorrelationId(req);
  res.on("finish", () => {
    const duration = Date.now() - start;
    if (process.env.NODE_ENV === "development") {
      console.log(
        `${req.method} ${req.originalUrl} ${res.statusCode} - ${duration}ms [cid:${correlationId}]`
      );
    }
  });
  next();
};
