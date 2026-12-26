export type BackendCompilerLanguage = "C" | "CPP" | "JAVA" | "PYTHON" | "JAVASCRIPT" | "SQL";
export type MonacoEditorLanguage = "c" | "cpp" | "java" | "python" | "javascript" | "sql";

const MONACO_TO_BACKEND: Record<string, BackendCompilerLanguage> = {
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
  sql: "SQL",
  postgresql: "SQL",
  postgres: "SQL",
};

const BACKEND_TO_MONACO: Record<BackendCompilerLanguage, MonacoEditorLanguage> = {
  C: "c",
  CPP: "cpp",
  JAVA: "java",
  PYTHON: "python",
  JAVASCRIPT: "javascript",
  SQL: "sql",
};

export function toBackendLanguage(language: string | undefined | null): BackendCompilerLanguage {
  const key = String(language || "PYTHON")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return MONACO_TO_BACKEND[key] || "PYTHON";
}

export function toMonacoLanguage(language: string | undefined | null): MonacoEditorLanguage {
  const backend = toBackendLanguage(language);
  return BACKEND_TO_MONACO[backend];
}
