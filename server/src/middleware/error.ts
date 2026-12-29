import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { PrismaClientKnownRequestError, PrismaClientInitializationError } from "@prisma/client/runtime/library";

interface AppError extends Error {
  statusCode?: number;
  isOperational?: boolean;
}

export const errorHandler = (
  err: AppError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  // Handle Zod validation errors
  if (err instanceof ZodError) {
    const issues = err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ");
    const statusCode = 400;
    console.error(`[${statusCode}] Validation error: ${issues}`);
    res.status(statusCode).json({
      success: false,
      error: `Validation error: ${issues}`,
    });
    return;
  }

  // Handle Prisma database connection errors
  if (err instanceof PrismaClientInitializationError) {
    console.error(`[503] Prisma initialization error: ${err.message}`);
    res.status(503).json({
      success: false,
      error: "Database temporarily unavailable",
    });
    return;
  }

  if (err instanceof PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      // Unique constraint violation
      res.status(409).json({
        success: false,
        error: "Email or registration number already registered",
      });
      return;
    }
    if (err.code === "P2003") {
      // Foreign key constraint violation
      console.error(
        `[400] Prisma P2003 on ${_req.method} ${_req.originalUrl}: field=${String((err.meta as any)?.field_name || "unknown")} model=${String((err.meta as any)?.modelName || "unknown")}`
      );
      res.status(400).json({
        success: false,
        error: "Invalid reference: related record not found",
      });
      return;
    }
    if (err.code === "P2025") {
      console.error(
        `[404] Prisma P2025 on ${_req.method} ${_req.originalUrl}: cause=${String((err.meta as any)?.cause || err.message)}`
      );
      res.status(404).json({
        success: false,
        error: "Requested record not found",
      });
      return;
    }
    // Connection-related Prisma errors
    if (
      err.code === "P2010" ||
      err.code === "P2011" ||
      err.code === "P2012" ||
      err.code === "P2013" ||
      err.code === "P2014" ||
      err.code === "P2015" ||
      err.code === "P2016" ||
      err.code === "P2017" ||
      err.code === "P2018" ||
      err.code === "P2019" ||
      err.code === "P2020" ||
      err.code === "P2021" ||
      err.code === "P2022" ||
      err.code === "P2023" ||
      err.code === "P2024"
    ) {
      res.status(503).json({
        success: false,
        error: "Database temporarily unavailable",
      });
      return;
    }
    // Generic Prisma error
    console.error(`[500] Prisma error: ${err.message}`);
    res.status(500).json({
      success: false,
      error: "Internal server error",
    });
    return;
  }

  // Handle any error with "Prisma" in the name (catch-all for prisma-related errors)
  if (err.name?.includes("Prisma")) {
    console.error(`[503] Prisma error: ${err.message}`);
    res.status(503).json({
      success: false,
      error: "Database temporarily unavailable",
    });
    return;
  }

  // Handle operational errors
  const statusCode = err.statusCode || 500;
  const message = err.isOperational ? err.message : "Internal server error";

  console.error(`[${statusCode}] ${err.message}`);
  if (statusCode === 500) {
    console.error(err.stack);
  }

  // Never expose internal stack traces or credentials to clients.
  res.status(statusCode).json({
    success: false,
    error: message,
  });
};

export const notFound = (_req: Request, res: Response): void => {
  res.status(404).json({ success: false, error: "Route not found" });
};

export class ApiError extends Error {
  public statusCode: number;
  public isOperational: boolean;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export function handleZodError(error: ZodError): ApiError {
  const issues = error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ");
  return new ApiError(`Validation error: ${issues}`, 400);
}
