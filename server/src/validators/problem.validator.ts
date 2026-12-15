import { z } from "zod";

export const createProblemSchema = z.object({
  title: z.string().min(2),
  slug: z.string().min(2),
  description: z.string().min(10),
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]),
  inputFormat: z.string().optional(),
  outputFormat: z.string().optional(),
  constraints: z.string().optional(),
  maxTimeLimit: z.number().int().positive().optional(),
  maxMemoryLimit: z.number().int().positive().optional(),
  marks: z.number().int().positive().optional(),
  tags: z.array(z.string()).optional(),
  starterCode: z.array(
    z.object({ language: z.string(), code: z.string() })
  ).optional(),
  testCases: z.array(
    z.object({
      input: z.string(),
      expectedOutput: z.string(),
      isHidden: z.boolean().optional(),
      isSample: z.boolean().optional(),
      scoreWeight: z.number().int().nonnegative().optional(),
    })
  ).optional(),
});

export const updateProblemSchema = createProblemSchema.partial();

export const problemIdSchema = z.object({
  problemId: z.string().min(1),
});

export const listProblemsSchema = z.object({
  difficulty: z.enum(["EASY", "MEDIUM", "HARD"]).optional(),
  tag: z.string().optional(),
  page: z.string().transform((v) => parseInt(v, 10) || 1).optional(),
  limit: z.string().transform((v) => Math.min(parseInt(v, 10) || 20, 100)).optional(),
  search: z.string().optional(),
  publishedOnly: z.string().transform((v) => v === "true").optional(),
});
