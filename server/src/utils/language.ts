import { Language } from "@prisma/client";
import { z } from "zod";

export type SupportedExecutionLanguage = "C" | "CPP" | "JAVA" | "PYTHON" | "JAVASCRIPT";

const LANGUAGE_ALIASES: Record<string, SupportedExecutionLanguage> = {
  c: "C",
  cpp: "CPP",
  "c++": "CPP",
  java: "JAVA",
  python: "PYTHON",
  python3: "PYTHON",
  py: "PYTHON",
  python_ml: "PYTHON",
  javascript: "JAVASCRIPT",
  js: "JAVASCRIPT",
  node: "JAVASCRIPT",
};

export function normalizeExecutionLanguage(input: unknown): unknown {
  if (typeof input !== "string") return input;
  const key = input.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return LANGUAGE_ALIASES[key] ?? input.trim().toUpperCase();
}

export const normalizedExecutionLanguageSchema = z.preprocess(
  normalizeExecutionLanguage,
  z.enum(["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"])
);

export const normalizedPrismaLanguageSchema = z.preprocess(
  normalizeExecutionLanguage,
  z.nativeEnum(Language)
);
