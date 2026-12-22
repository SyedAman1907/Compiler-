import { z } from "zod";
import { normalizedExecutionLanguageSchema } from "@/utils/language";

export const runCodeSchema = z.object({
  problemId: z.string().min(1),
  language: normalizedExecutionLanguageSchema,
  code: z.string().min(1),
  stdin: z.string().optional(),
});

export const submitCodeSchema = z.object({
  problemId: z.string().min(1),
  language: normalizedExecutionLanguageSchema,
  code: z.string().min(1),
  stdin: z.string().optional(),
  contestId: z.string().optional(),
});
