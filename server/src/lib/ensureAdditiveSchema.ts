import { prisma } from "./prisma";
import { logger } from "./logger";

/**
 * Applies additive-only PostgreSQL DDL for new tables, columns, and enum values
 * without altering or risking any existing official academic tables.
 */
export async function ensureAdditiveSchema(): Promise<void> {
  const statements = [
    `ALTER TYPE "LabSessionStatus" ADD VALUE IF NOT EXISTS 'ONGOING'`,
    `ALTER TYPE "LabSessionStatus" ADD VALUE IF NOT EXISTS 'FEEDBACK_OPEN'`,
    `ALTER TABLE "LabSchedule" ADD COLUMN IF NOT EXISTS "feedbackOpensAt" TIMESTAMP(3)`,
    `ALTER TABLE "LabSchedule" ADD COLUMN IF NOT EXISTS "feedbackClosesAt" TIMESTAMP(3)`,
    `ALTER TABLE "LabSchedule" ADD COLUMN IF NOT EXISTS "groupName" TEXT`,
    `ALTER TABLE "LabSchedule" ADD COLUMN IF NOT EXISTS "attendancePolicy" TEXT NOT NULL DEFAULT 'FEEDBACK_MARKED'`,
    `ALTER TABLE "FeedbackResponse" ADD COLUMN IF NOT EXISTS "labScheduleId" UUID`,
    `ALTER TABLE "FeedbackResponse" ADD COLUMN IF NOT EXISTS "taskCompletion" TEXT`,
    `ALTER TABLE "FeedbackResponse" ADD COLUMN IF NOT EXISTS "technicalIssues" TEXT`,
    `CREATE INDEX IF NOT EXISTS "FeedbackResponse_labScheduleId_idx" ON "FeedbackResponse"("labScheduleId")`,
    `CREATE INDEX IF NOT EXISTS "FeedbackResponse_feedbackFormId_studentId_idx" ON "FeedbackResponse"("feedbackFormId", "studentId")`,
    `CREATE TABLE IF NOT EXISTS "CodingProfile" (
      "id" UUID NOT NULL DEFAULT gen_random_uuid(),
      "studentId" UUID NOT NULL,
      "leetcodeUsername" TEXT,
      "leetcodeProfileUrl" TEXT,
      "verified" BOOLEAN NOT NULL DEFAULT false,
      "verificationCode" TEXT,
      "verificationStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
      "easySolved" INTEGER NOT NULL DEFAULT 0,
      "mediumSolved" INTEGER NOT NULL DEFAULT 0,
      "hardSolved" INTEGER NOT NULL DEFAULT 0,
      "totalSolved" INTEGER NOT NULL DEFAULT 0,
      "codingPoints" INTEGER NOT NULL DEFAULT 0,
      "contestRating" DOUBLE PRECISION,
      "contestsAttended" INTEGER NOT NULL DEFAULT 0,
      "globalRanking" INTEGER,
      "lastSyncedAt" TIMESTAMP(3),
      "lastSyncStatus" TEXT NOT NULL DEFAULT 'NEVER',
      "lastSyncError" TEXT,
      "isStale" BOOLEAN NOT NULL DEFAULT false,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "CodingProfile_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "CodingProfile_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "CodingProfile_studentId_key" ON "CodingProfile"("studentId")`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "CodingProfile_leetcodeUsername_key" ON "CodingProfile"("leetcodeUsername")`,
    `CREATE INDEX IF NOT EXISTS "CodingProfile_codingPoints_idx" ON "CodingProfile"("codingPoints")`,
    `CREATE TABLE IF NOT EXISTS "LeetCodeSyncHistory" (
      "id" UUID NOT NULL DEFAULT gen_random_uuid(),
      "codingProfileId" UUID NOT NULL,
      "status" TEXT NOT NULL,
      "totalSolved" INTEGER NOT NULL DEFAULT 0,
      "codingPoints" INTEGER NOT NULL DEFAULT 0,
      "errorMessage" TEXT,
      "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "LeetCodeSyncHistory_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "LeetCodeSyncHistory_codingProfileId_fkey" FOREIGN KEY ("codingProfileId") REFERENCES "CodingProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS "LeetCodeSyncHistory_codingProfileId_idx" ON "LeetCodeSyncHistory"("codingProfileId")`,
  ];

  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
    } catch (err) {
      logger.warn("[Schema] Additive DDL warning", {
        sql: sql.slice(0, 60),
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  logger.info("[Schema] Additive DDL verified");
}
