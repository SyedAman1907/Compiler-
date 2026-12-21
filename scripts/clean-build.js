#!/usr/bin/env node
/**
 * CYNEX CodeArena — Clean Production Build
 *
 * Cross-platform (Windows + Railway Linux) Node.js script. Deletes only
 * generated build artifacts, then runs Prisma generate, compiles the backend,
 * builds the frontend, writes build metadata from the actual deployment
 * source commit, and verifies the compiled entry point exists.
 *
 * NEVER deletes: source files, .env files, prisma/migrations, database records.
 */
"use strict";

const { execSync } = require("child_process");
const { rm, readdir, stat } = require("fs/promises");
const { join } = require("path");

const ROOT = join(__dirname, ".."); // project root (contains scripts/, server/, client/)
const SERVER_DIR = join(ROOT, "server");
const CLIENT_DIR = join(ROOT, "client");

const GENERATED_DIRS = [join(SERVER_DIR, "dist"), join(CLIENT_DIR, "dist")];

function log(...args) {
  console.log("[clean-build]", ...args);
}

function run(cmd, opts = {}) {
  log("$", cmd);
  execSync(cmd, { stdio: "inherit", cwd: opts.cwd || ROOT, ...opts });
}

/**
 * Recursively delete *.tsbuildinfo files (TypeScript incremental build
 * artifacts) under a directory, without touching source files.
 */
async function removeTsBuildInfo(dir) {
  let removed = 0;
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        removed += await removeTsBuildInfo(full);
      } else if (entry.name.endsWith(".tsbuildinfo")) {
        await rm(full, { force: true });
        removed += 1;
      }
    }
  } catch (err) {
    // Directory may not exist — that's fine.
  }
  return removed;
}

async function main() {
  try {
    // --- 1. Delete only generated build directories & TS incremental artifacts ---
    log("Removing generated build directories and .tsbuildinfo artifacts...");
    for (const dir of GENERATED_DIRS) {
      await rm(dir, { recursive: true, force: true });
      log(`  cleaned ${dir}`);
    }
    let tsBuildInfoRemoved = 0;
    tsBuildInfoRemoved += await removeTsBuildInfo(SERVER_DIR);
    tsBuildInfoRemoved += await removeTsBuildInfo(CLIENT_DIR);
    log(`  removed ${tsBuildInfoRemoved} .tsbuildinfo file(s)`);

    // --- 2. Generate Prisma client from current schema ---
    log("Generating Prisma client...");
    run("npm run --prefix server prisma:generate");

    // --- 3. Compile backend from current source (tsc + tsc-alias + build-info) ---
    log("Compiling backend (tsc + tsc-alias + build metadata)...");
    run("npm run --prefix server build");

    // --- 4. Build frontend from current source ---
    log("Building frontend (vite)...");
    run("npm run --prefix client build");

    // --- 5. Verify the compiled backend entry point exists ---
    const entryPoint = join(SERVER_DIR, "dist", "index.js");
    const entryStat = await stat(entryPoint);
    if (!entryStat.isFile()) {
      throw new Error(`Compiled entry point missing: ${entryPoint}`);
    }
    log(`Verified compiled entry point: ${entryPoint}`);

    log("Clean production build completed successfully.");
  } catch (err) {
    console.error("[clean-build] BUILD FAILED:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

main();
