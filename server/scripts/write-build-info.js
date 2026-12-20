#!/usr/bin/env node
/**
 * Build script that captures the current git commit SHA
 * and writes it to a file that the server can read at runtime.
 */
import { execSync } from "child_process";
import { writeFileSync, existsSync, mkdirSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

try {
  let commitSha = "unknown";
  try {
    commitSha = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  } catch {
    // git may not be available in all environments
  }

  const buildTime = new Date().toISOString();

  // Write to a JSON file in the server dist directory (one level up from scripts/)
  const distDir = join(__dirname, "..", "dist");
  if (!existsSync(distDir)) {
    mkdirSync(distDir, { recursive: true });
  }

  writeFileSync(
    join(distDir, "build-info.json"),
    JSON.stringify({
      commit: commitSha,
      buildTime: buildTime,
      version: "2.0.0",
    }),
  );

  console.log(`[Build] Commit SHA: ${commitSha}`);
  console.log(`[Build] Build time: ${buildTime}`);
} catch (err) {
  console.error("[Build] Failed to write build info:", err);
  process.exit(1);
}
