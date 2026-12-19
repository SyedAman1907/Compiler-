import { dockerCompiler } from "./docker.provider";
import { e2bCompiler } from "./e2b.provider";
import { judge0Compiler } from "./judge0.provider";
import type { CodeExecutionProvider } from "./provider";

export function getExecutionProvider(): CodeExecutionProvider {
  const configured = (process.env.COMPILER_PROVIDER || "judge0").trim().toLowerCase();
  if (configured === "e2b") {
    if (e2bCompiler.isConfigured()) {
      return e2bCompiler;
    }
    const fallback = (process.env.COMPILER_FALLBACK_PROVIDER || "judge0").trim().toLowerCase();
    if (fallback === "docker") {
      return dockerCompiler;
    }
    return judge0Compiler;
  }
  if (configured === "docker") {
    return dockerCompiler;
  }
  return judge0Compiler;
}

export function getBatchEvaluationProvider(): CodeExecutionProvider {
  const fallback = (process.env.COMPILER_FALLBACK_PROVIDER || "judge0").trim().toLowerCase();
  if (fallback === "e2b" && e2bCompiler.isConfigured()) {
    return e2bCompiler;
  }
  return judge0Compiler;
}
