import { dockerCompiler } from "./docker.provider";
import type { CodeExecutionProvider } from "./provider";

export function getExecutionProvider(): CodeExecutionProvider {
  return dockerCompiler;
}
