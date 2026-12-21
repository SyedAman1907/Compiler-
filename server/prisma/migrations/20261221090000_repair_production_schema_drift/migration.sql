-- Repair production schema drift (STRICTLY ADDITIVE: no drops, no data modification)
-- Detected 2026-12-21: production DB was missing 3 tables, 7 columns and 5 enum types
-- that the Prisma schema declares. Prisma selects every model column on read, so the
-- missing BattleParticipant columns made ALL battle queries fail with P2022.

-- ---------------------------------------------------------------------------
-- 1. Enum types
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE "BattleQuestionAllocationStatus" AS ENUM ('PENDING', 'ACTIVE', 'COMPLETED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "ImportSource" AS ENUM ('PDF', 'CSV', 'EXCEL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "ImportStatus" AS ENUM ('PENDING', 'EXTRACTING', 'VALIDATING', 'PREVIEW', 'APPROVED', 'IMPORTED', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "ReportType" AS ENUM ('SUBMISSION', 'MARKS', 'ATTENDANCE', 'FEEDBACK', 'VIOLATION');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "ReportStatus" AS ENUM ('PENDING', 'SENT', 'DELIVERED', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 2. BattleParticipant: 7 missing columns (blocks every battle query)
-- ---------------------------------------------------------------------------
ALTER TABLE "BattleParticipant" ADD COLUMN IF NOT EXISTS "violationCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "BattleParticipant" ADD COLUMN IF NOT EXISTS "isSuspended" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BattleParticipant" ADD COLUMN IF NOT EXISTS "suspensionReason" TEXT;
ALTER TABLE "BattleParticipant" ADD COLUMN IF NOT EXISTS "suspensionAt" TIMESTAMP(3);
ALTER TABLE "BattleParticipant" ADD COLUMN IF NOT EXISTS "activeAttemptToken" TEXT;
ALTER TABLE "BattleParticipant" ADD COLUMN IF NOT EXISTS "lastHeartbeatAt" TIMESTAMP(3);
ALTER TABLE "BattleParticipant" ADD COLUMN IF NOT EXISTS "autoSubmittedAt" TIMESTAMP(3);

-- ---------------------------------------------------------------------------
-- 3. BattleQuestion: admin-approved, ordered battle question allocation
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "BattleQuestion" (
    "id" UUID NOT NULL,
    "battleId" UUID NOT NULL,
    "questionId" UUID NOT NULL,
    "teamId" UUID,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "durationMinutes" INTEGER NOT NULL DEFAULT 5,
    "marks" INTEGER NOT NULL DEFAULT 0,
    "difficulty" TEXT NOT NULL,
    "status" "BattleQuestionAllocationStatus" NOT NULL DEFAULT 'PENDING',
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BattleQuestion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BattleQuestion_battleId_idx" ON "BattleQuestion"("battleId");
CREATE INDEX IF NOT EXISTS "BattleQuestion_questionId_idx" ON "BattleQuestion"("questionId");
CREATE INDEX IF NOT EXISTS "BattleQuestion_teamId_idx" ON "BattleQuestion"("teamId");
CREATE INDEX IF NOT EXISTS "BattleQuestion_status_idx" ON "BattleQuestion"("status");
CREATE INDEX IF NOT EXISTS "BattleQuestion_battleId_teamId_idx" ON "BattleQuestion"("battleId", "teamId");

DO $$ BEGIN
  ALTER TABLE "BattleQuestion" ADD CONSTRAINT "BattleQuestion_battleId_fkey"
    FOREIGN KEY ("battleId") REFERENCES "CodingBattle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BattleQuestion" ADD CONSTRAINT "BattleQuestion_questionId_fkey"
    FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BattleQuestion" ADD CONSTRAINT "BattleQuestion_teamId_fkey"
    FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 4. ImportRecord (official academic record import audit trail)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "ImportRecord" (
    "id" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "source" "ImportSource" NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'PENDING',
    "totalRows" INTEGER NOT NULL,
    "uniqueStudents" INTEGER NOT NULL,
    "duplicates" INTEGER NOT NULL,
    "missingNames" INTEGER NOT NULL,
    "missingSections" INTEGER NOT NULL,
    "missingFacultyMappings" INTEGER NOT NULL,
    "conflictingNames" INTEGER NOT NULL,
    "conflictingFacultyAssignments" INTEGER NOT NULL,
    "existingRecordsUpdated" INTEGER NOT NULL,
    "importLog" JSONB,
    "sourceFilePath" TEXT,
    "pageReferences" JSONB,
    "importedBy" UUID,
    "importedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ImportRecord_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ImportRecord_source_idx" ON "ImportRecord"("source");
CREATE INDEX IF NOT EXISTS "ImportRecord_status_idx" ON "ImportRecord"("status");
CREATE INDEX IF NOT EXISTS "ImportRecord_createdAt_idx" ON "ImportRecord"("createdAt");

-- Implicit many-to-many join tables (StudentMaster.id and FacultyMaster.id are TEXT)
CREATE TABLE IF NOT EXISTS "_ImportRecordToStudentMaster" (
    "A" UUID NOT NULL,
    "B" TEXT NOT NULL,
    CONSTRAINT "_ImportRecordToStudentMaster_A_fkey" FOREIGN KEY ("A") REFERENCES "ImportRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "_ImportRecordToStudentMaster_B_fkey" FOREIGN KEY ("B") REFERENCES "StudentMaster"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "_ImportRecordToStudentMaster_AB_unique" ON "_ImportRecordToStudentMaster"("A", "B");
CREATE INDEX IF NOT EXISTS "_ImportRecordToStudentMaster_B_index" ON "_ImportRecordToStudentMaster"("B");

CREATE TABLE IF NOT EXISTS "_FacultyMasterToImportRecord" (
    "A" TEXT NOT NULL,
    "B" UUID NOT NULL,
    CONSTRAINT "_FacultyMasterToImportRecord_A_fkey" FOREIGN KEY ("A") REFERENCES "FacultyMaster"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "_FacultyMasterToImportRecord_B_fkey" FOREIGN KEY ("B") REFERENCES "ImportRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "_FacultyMasterToImportRecord_AB_unique" ON "_FacultyMasterToImportRecord"("A", "B");
CREATE INDEX IF NOT EXISTS "_FacultyMasterToImportRecord_B_index" ON "_FacultyMasterToImportRecord"("B");

-- ---------------------------------------------------------------------------
-- 5. FacultyReport (report download / delivery tracking)
--    NOTE: "facultyId" is TEXT because FacultyMaster.id is TEXT in this database.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "FacultyReport" (
    "id" UUID NOT NULL,
    "facultyId" TEXT NOT NULL,
    "submissionId" UUID,
    "reportType" "ReportType" NOT NULL,
    "reportData" JSONB NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'PENDING',
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "deliveryLog" JSONB,
    "academicYear" TEXT NOT NULL,
    "batch" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "semester" INTEGER NOT NULL,
    "subjectCode" TEXT NOT NULL,
    "labScheduleId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FacultyReport_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "FacultyReport_facultyId_idx" ON "FacultyReport"("facultyId");
CREATE INDEX IF NOT EXISTS "FacultyReport_submissionId_idx" ON "FacultyReport"("submissionId");
CREATE INDEX IF NOT EXISTS "FacultyReport_reportType_idx" ON "FacultyReport"("reportType");
CREATE INDEX IF NOT EXISTS "FacultyReport_status_idx" ON "FacultyReport"("status");
CREATE INDEX IF NOT EXISTS "FacultyReport_subjectCode_idx" ON "FacultyReport"("subjectCode");
CREATE INDEX IF NOT EXISTS "FacultyReport_academicYear_idx" ON "FacultyReport"("academicYear");
CREATE INDEX IF NOT EXISTS "FacultyReport_year_idx" ON "FacultyReport"("year");
CREATE INDEX IF NOT EXISTS "FacultyReport_semester_idx" ON "FacultyReport"("semester");

DO $$ BEGIN
  ALTER TABLE "FacultyReport" ADD CONSTRAINT "FacultyReport_facultyId_fkey"
    FOREIGN KEY ("facultyId") REFERENCES "FacultyMaster"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "FacultyReport" ADD CONSTRAINT "FacultyReport_submissionId_fkey"
    FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "FacultyReport" ADD CONSTRAINT "FacultyReport_labScheduleId_fkey"
    FOREIGN KEY ("labScheduleId") REFERENCES "LabSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
