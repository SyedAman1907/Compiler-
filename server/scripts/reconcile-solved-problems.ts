#!/usr/bin/env node
/**
 * Reconciliation script for solved-problem counts.
 *
 * This script audits all accepted submissions and corrects inflated
 * StudentProfile.problemsSolved counts to reflect unique problems solved.
 *
 * Usage:
 *   npx ts-node scripts/reconcile-solved-problems.ts
 *
 * Safe to run multiple times (idempotent).
 * Does not delete submission history or legitimate academic records.
 */

import { prisma } from "../server/src/lib/prisma";
import { reconcileAllStudents } from "../server/src/services/studentStats.service";

async function main() {
  console.log("[Reconcile] Starting solved-problem reconciliation...");

  const result = await reconcileAllStudents();

  console.log(`[Reconcile] Total students: ${result.totalStudents}`);
  console.log(`[Reconcile] Updated students: ${result.updatedStudents}`);

  if (result.corrections.length > 0) {
    console.log("[Reconcile] Corrections:");
    for (const c of result.corrections) {
      console.log(`  - User ${c.userId}: ${c.previous} → ${c.current}`);
    }
  } else {
    console.log("[Reconcile] No corrections needed.");
  }

  console.log("[Reconcile] Complete.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[Reconcile] Fatal error:", err);
    process.exit(1);
  });
