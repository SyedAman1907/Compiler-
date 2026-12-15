DO $$ BEGIN
  CREATE TYPE "LabRecordPdfStatus" AS ENUM ('NOT_ELIGIBLE', 'GENERATING', 'READY', 'FAILED', 'UPDATE_AVAILABLE');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "LabRecordApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'CORRECTIONS_REQUESTED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "LaboratoryRecord" (
  "id" TEXT NOT NULL,
  "studentMasterId" TEXT NOT NULL,
  "labAllocationId" TEXT NOT NULL,
  "subjectCode" TEXT NOT NULL,
  "subjectName" TEXT NOT NULL,
  "academicYear" TEXT NOT NULL,
  "semester" INTEGER NOT NULL,
  "programVersion" INTEGER NOT NULL DEFAULT 1,
  "totalPrograms" INTEGER NOT NULL DEFAULT 0,
  "completedPrograms" INTEGER NOT NULL DEFAULT 0,
  "pendingPrograms" INTEGER NOT NULL DEFAULT 0,
  "failedPrograms" INTEGER NOT NULL DEFAULT 0,
  "completionPct" INTEGER NOT NULL DEFAULT 0,
  "completionStatus" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
  "pdfStatus" "LabRecordPdfStatus" NOT NULL DEFAULT 'NOT_ELIGIBLE',
  "storageKey" TEXT,
  "checksumSha256" TEXT,
  "recordVersion" INTEGER NOT NULL DEFAULT 1,
  "generatedAt" TIMESTAMP(3),
  "approvalStatus" "LabRecordApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "approvedBy" TEXT,
  "approvedAt" TIMESTAMP(3),
  "correctionNotes" TEXT,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LaboratoryRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LaboratoryRecord_labAllocationId_academicYear_semester_key"
  ON "LaboratoryRecord"("labAllocationId", "academicYear", "semester");
CREATE INDEX IF NOT EXISTS "LaboratoryRecord_studentMasterId_idx" ON "LaboratoryRecord"("studentMasterId");
CREATE INDEX IF NOT EXISTS "LaboratoryRecord_subjectCode_idx" ON "LaboratoryRecord"("subjectCode");
CREATE INDEX IF NOT EXISTS "LaboratoryRecord_pdfStatus_idx" ON "LaboratoryRecord"("pdfStatus");
CREATE INDEX IF NOT EXISTS "LaboratoryRecord_approvalStatus_idx" ON "LaboratoryRecord"("approvalStatus");
