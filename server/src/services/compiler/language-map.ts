/**
 * CYNEX CodeArena - Piston Language Mapping
 *
 * Maps CYNEX language codes to Piston language names and file extensions.
 * Version selection is dynamic: the integration queries Piston's /runtimes
 * endpoint to fetch installed runtime versions at startup and on demand.
 */

import { CompilerLanguage, CompilerRuntime } from "./types";

// CYNEX language code -> Piston language identifier
export const CYNEX_TO_PISTON_LANGUAGE: Record<CompilerLanguage, string> = {
  C: "c",
  CPP: "c++",
  JAVA: "java",
  PYTHON: "python",
  JAVASCRIPT: "javascript",
  TYPESCRIPT: "typescript",
  GO: "go",
  RUST: "rust",
  CSHARP: "csharp",
  SQL: "sqlite3",
};

// Piston language identifier -> CYNEX language code
export const PISTON_TO_CYNEX_LANGUAGE: Record<string, CompilerLanguage> = {
  c: "C",
  "c++": "CPP",
  java: "JAVA",
  python: "PYTHON",
  javascript: "JAVASCRIPT",
  typescript: "TYPESCRIPT",
  go: "GO",
  rust: "RUST",
  csharp: "CSHARP",
  sqlite3: "SQL",
};

// File extension per language
export const LANGUAGE_FILE_EXTENSION: Record<CompilerLanguage, string> = {
  C: ".c",
  CPP: ".cpp",
  JAVA: ".java",
  PYTHON: ".py",
  JAVASCRIPT: ".js",
  TYPESCRIPT: ".ts",
  GO: ".go",
  RUST: ".rs",
  CSHARP: ".cs",
  SQL: ".sql",
};

// Main file name per language
export const LANGUAGE_MAIN_FILE: Record<CompilerLanguage, string> = {
  C: "main.c",
  CPP: "main.cpp",
  JAVA: "Main.java",
  PYTHON: "main.py",
  JAVASCRIPT: "main.js",
  TYPESCRIPT: "main.ts",
  GO: "main.go",
  RUST: "main.rs",
  CSHARP: "Program.cs",
  SQL: "main.sql",
};

// Whether the language requires a compile stage in Piston
export const LANGUAGE_IS_COMPILED: Record<CompilerLanguage, boolean> = {
  C: true,
  CPP: true,
  JAVA: true,
  PYTHON: false,
  JAVASCRIPT: false,
  TYPESCRIPT: true,
  GO: true,
  RUST: true,
  CSHARP: true,
  SQL: false,
};

// Default resource limits per language (overridable via env/config)
export const LANGUAGE_DEFAULT_LIMITS: Record<CompilerLanguage, {
  runTimeoutMs: number;
  compileTimeoutMs: number;
  memoryLimitMb: number;
}> = {
  C: { runTimeoutMs: 3000, compileTimeoutMs: 10000, memoryLimitMb: 256 },
  CPP: { runTimeoutMs: 3000, compileTimeoutMs: 15000, memoryLimitMb: 256 },
  JAVA: { runTimeoutMs: 5000, compileTimeoutMs: 30000, memoryLimitMb: 512 },
  PYTHON: { runTimeoutMs: 3000, compileTimeoutMs: 5000, memoryLimitMb: 256 },
  JAVASCRIPT: { runTimeoutMs: 3000, compileTimeoutMs: 5000, memoryLimitMb: 256 },
  TYPESCRIPT: { runTimeoutMs: 5000, compileTimeoutMs: 15000, memoryLimitMb: 256 },
  GO: { runTimeoutMs: 5000, compileTimeoutMs: 30000, memoryLimitMb: 256 },
  RUST: { runTimeoutMs: 5000, compileTimeoutMs: 60000, memoryLimitMb: 512 },
  CSHARP: { runTimeoutMs: 5000, compileTimeoutMs: 30000, memoryLimitMb: 512 },
  SQL: { runTimeoutMs: 3000, compileTimeoutMs: 5000, memoryLimitMb: 128 },
};

// Map Piston stage status to CYNEX submission status
export function pistonStatusToSubmissionStatus(
  pistonStatus: string | null,
  hasCompileError: boolean = false
): "ACCEPTED" | "WRONG_ANSWER" | "COMPILATION_ERROR" | "RUNTIME_ERROR" | "TIME_LIMIT_EXCEEDED" | "MEMORY_LIMIT_EXCEEDED" | "SYSTEM_ERROR" {
  // Compile errors take precedence
  if (hasCompileError) {
    return "COMPILATION_ERROR";
  }

  switch (pistonStatus) {
    case null: // success (no status field means OK)
      return "ACCEPTED";
    case "RE": // runtime error
      return "RUNTIME_ERROR";
    case "TO": // timeout
      return "TIME_LIMIT_EXCEEDED";
    case "OL": // output limit exceeded - treat as runtime error
      return "RUNTIME_ERROR";
    case "EL": // stderr limit exceeded
      return "RUNTIME_ERROR";
    case "SG": // signal (e.g. SIGKILL for memory limit)
      return "MEMORY_LIMIT_EXCEEDED";
    case "XX": // internal error
      return "SYSTEM_ERROR";
    default:
      return "SYSTEM_ERROR";
  }
}

/**
 * Map CYNEX language code to Piston language identifier and version.
 * Returns the installed version from Piston runtimes.
 */
export function mapLanguageToPiston(language: string): {
  language: string;
  version: string;
} {
  const pistonLang = CYNEX_TO_PISTON_LANGUAGE[language as CompilerLanguage];
  if (!pistonLang) {
    throw new Error(`Unsupported language: ${language}`);
  }
  // Return wildcard version - Piston resolves "*" to the installed version
  return { language: pistonLang, version: "*" };
}

export function isLanguageSupported(language: string, runtimes: CompilerRuntime[]): boolean {
  const pistonLang = CYNEX_TO_PISTON_LANGUAGE[language as CompilerLanguage];
  if (!pistonLang) return false;
  return runtimes.some((rt) => rt.language === pistonLang);
}

export function selectVersion(language: CompilerLanguage, runtimes: CompilerRuntime[], requestedVersion?: string): string {
  const pistonLang = CYNEX_TO_PISTON_LANGUAGE[language];
  const runtime = runtimes.find((rt) => rt.language === pistonLang);
  if (!runtime) {
    throw new Error(`Runtime not installed for language: ${language}`);
  }

  // If a specific version is requested, try to match it
  if (requestedVersion) {
    const exact = runtimes.find((rt) => rt.language === pistonLang && rt.version === requestedVersion);
    if (exact) return exact.version;
    // SemVer prefix match (e.g. "3.x" matches "3.11.4")
    const prefix = runtimes.find((rt) =>
      rt.language === pistonLang && rt.version.startsWith(requestedVersion.replace("x", ""))
    );
    if (prefix) return prefix.version;
  }

  // Return the installed version (Piston uses "*" as wildcard in execute requests)
  return runtime.version;
}
