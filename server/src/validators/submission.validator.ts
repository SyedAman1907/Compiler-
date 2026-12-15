import { z } from "zod";

export const runCodeSchema = z.object({
  problemId: z.string().min(1),
  language: z.enum(["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"]),
  code: z.string().min(1),
  stdin: z.string().optional(),
});

export const submitCodeSchema = z.object({
  problemId: z.string().min(1),
  language: z.enum(["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"]),
  code: z.string().min(1),
  stdin: z.string().optional(),
  contestId: z.string().optional(),
});
