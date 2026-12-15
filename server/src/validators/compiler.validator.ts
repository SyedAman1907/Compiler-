/**
 * CYNEX CodeArena - Compiler Request Validators
 *
 * Zod schemas for compiler API request validation.
 * Enforces source code limits, language whitelist, and input sanitization.
 */

import { z } from "zod";

export const supportedLanguages = z.enum([
  "C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT", "TYPESCRIPT", "GO", "RUST", "CSHARP", "SQL",
]);

export const runCodeSchema = z.object({
  problemId: z.string().min(1, "Problem ID is required"),
  language: supportedLanguages,
  code: z.string().min(1, "Code is required").max(65536, "Code exceeds maximum length"),
  stdin: z.string().optional(),
  version: z.string().optional(), // Optional Piston version selector ("*", "3.x", etc.)
});

export const submitCodeSchema = z.object({
  problemId: z.string().min(1, "Problem ID is required"),
  language: supportedLanguages,
  code: z.string().min(1, "Code is required").max(65536, "Code exceeds maximum length"),
  stdin: z.string().optional(),
  contestId: z.string().optional(),
  version: z.string().optional(),
});

export const languagesQuerySchema = z.object({
  includeVersions: z.union([z.literal("true"), z.literal("false")]).optional(),
  adminOnly: z.union([z.literal("true"), z.literal("false")]).optional(),
});
