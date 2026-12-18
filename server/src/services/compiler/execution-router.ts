import { dockerCompiler } from "./docker.provider";
import { judge0Compiler } from "./judge0.provider";
import type { CodeExecutionProvider } from "./provider";

export function getExecutionProvider(): CodeExecutionProvider {
  const configured = (process.env.COMPILER_PROVIDER || "judge0").trim().toLowerCase();
  if (configured === "docker") {
    return dockerCompiler;
  }
  return judge0Compiler;
}
