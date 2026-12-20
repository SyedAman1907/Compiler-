-- Add Smart Viva, Digital Lab Record Entries, and Battle models (Phase 3, 4, 6)

-- Smart Viva enums
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'VivaStatus') THEN CREATE TYPE "VivaStatus" AS ENUM ('SCHEDULED','IN_PROGRESS','SUBMITTED','EVALUATED','EXPIRED','CANCELLED'); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'VivaQuestionType') THEN CREATE TYPE "VivaQuestionType" AS ENUM ('CONCEPTUAL','CODE_UNDERSTANDING','ALGORITHM','COMPLEXITY','ERROR_HANDLING','ALTERNATIVE_APPROACH','FOLLOW_UP'); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'VivaEvaluationStatus') THEN CREATE TYPE "VivaEvaluationStatus" AS ENUM ('PENDING','COMPLETED','FLAGGED_FOR_REVIEW'); END IF; END $$;

-- Smart Viva tables
CREATE TABLE IF NOT EXISTS "VivaConfiguration" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "labScheduleId" UUID NOT NULL,
  "questionId" UUID NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "questionCount" INTEGER NOT NULL DEFAULT 5,
  "durationMinutes" INTEGER NOT NULL DEFAULT 5,
  "difficulty" TEXT NOT NULL DEFAULT 'adaptive',
  "maxMarks" INTEGER NOT NULL DEFAULT 10,
  "passingScore" INTEGER NOT NULL DEFAULT 4,
  "autoApprove" BOOLEAN NOT NULL DEFAULT false,
  "allowFollowUp" BOOLEAN NOT NULL DEFAULT false,
  "availableFrom" TIMESTAMP(3),
  "availableTo" TIMESTAMP(3),
  "createdBy" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VivaConfiguration_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VivaConfiguration_labScheduleId_fkey" FOREIGN KEY ("labScheduleId") REFERENCES "LabSchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VivaConfiguration_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VivaConfiguration_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "VivaConfiguration_labScheduleId_questionId_key" ON "VivaConfiguration"("labScheduleId", "questionId");
CREATE INDEX IF NOT EXISTS "VivaConfiguration_labScheduleId_idx" ON "VivaConfiguration"("labScheduleId");
CREATE INDEX IF NOT EXISTS "VivaConfiguration_enabled_idx" ON "VivaConfiguration"("enabled");

CREATE TABLE IF NOT EXISTS "VivaSession" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "vivaConfigId" UUID NOT NULL,
  "studentId" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
  "currentQuestion" INTEGER NOT NULL DEFAULT 0,
  "totalQuestions" INTEGER NOT NULL DEFAULT 0,
  "score" INTEGER NOT NULL DEFAULT 0,
  "maxScore" INTEGER NOT NULL DEFAULT 0,
  "startedAt" TIMESTAMP(3),
  "submittedAt" TIMESTAMP(3),
  "evaluatedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "timeLimitSeconds" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VivaSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VivaSession_vivaConfigId_fkey" FOREIGN KEY ("vivaConfigId") REFERENCES "VivaConfiguration"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VivaSession_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "VivaSession_vivaConfigId_studentId_key" ON "VivaSession"("vivaConfigId", "studentId");
CREATE INDEX IF NOT EXISTS "VivaSession_studentId_idx" ON "VivaSession"("studentId");
CREATE INDEX IF NOT EXISTS "VivaSession_status_idx" ON "VivaSession"("status");
CREATE INDEX IF NOT EXISTS "VivaSession_expiresAt_idx" ON "VivaSession"("expiresAt");

CREATE TABLE IF NOT EXISTS "VivaQuestion" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "vivaSessionId" UUID NOT NULL,
  "questionText" TEXT NOT NULL,
  "concept" TEXT,
  "questionType" TEXT NOT NULL DEFAULT 'CONCEPTUAL',
  "difficulty" TEXT NOT NULL DEFAULT 'MEDIUM',
  "orderIndex" INTEGER NOT NULL DEFAULT 0,
  "modelAnswer" TEXT,
  "aiGenerated" BOOLEAN NOT NULL DEFAULT true,
  "facultyEdited" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VivaQuestion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VivaQuestion_vivaSessionId_fkey" FOREIGN KEY ("vivaSessionId") REFERENCES "VivaSession"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "VivaQuestion_vivaSessionId_idx" ON "VivaQuestion"("vivaSessionId");
CREATE INDEX IF NOT EXISTS "VivaQuestion_orderIndex_idx" ON "VivaQuestion"("orderIndex");

CREATE TABLE IF NOT EXISTS "VivaAnswer" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "vivaQuestionId" UUID NOT NULL,
  "vivaSessionId" UUID NOT NULL,
  "studentId" UUID NOT NULL,
  "answerText" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "isFollowUp" BOOLEAN NOT NULL DEFAULT false,
  "followUpTo" UUID,
  CONSTRAINT "VivaAnswer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VivaAnswer_vivaQuestionId_fkey" FOREIGN KEY ("vivaQuestionId") REFERENCES "VivaQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VivaAnswer_vivaSessionId_fkey" FOREIGN KEY ("vivaSessionId") REFERENCES "VivaSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VivaAnswer_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "VivaAnswer_vivaQuestionId_idx" ON "VivaAnswer"("vivaQuestionId");
CREATE INDEX IF NOT EXISTS "VivaAnswer_vivaSessionId_idx" ON "VivaAnswer"("vivaSessionId");
CREATE INDEX IF NOT EXISTS "VivaAnswer_studentId_idx" ON "VivaAnswer"("studentId");

CREATE TABLE IF NOT EXISTS "VivaEvaluation" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "vivaSessionId" UUID NOT NULL,
  "studentId" UUID NOT NULL,
  "totalScore" INTEGER NOT NULL DEFAULT 0,
  "maxScore" INTEGER NOT NULL DEFAULT 0,
  "percentage" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "passed" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "feedback" TEXT,
  "missingConcepts" TEXT,
  "confidence" TEXT,
  "reviewRequired" BOOLEAN NOT NULL DEFAULT false,
  "facultyOverride" JSON,
  "evaluatedBy" UUID,
  "evaluatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VivaEvaluation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VivaEvaluation_vivaSessionId_fkey" FOREIGN KEY ("vivaSessionId") REFERENCES "VivaSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VivaEvaluation_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "VivaEvaluation_evaluatedBy_fkey" FOREIGN KEY ("evaluatedBy") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "VivaEvaluation_vivaSessionId_key" ON "VivaEvaluation"("vivaSessionId");
CREATE INDEX IF NOT EXISTS "VivaEvaluation_studentId_idx" ON "VivaEvaluation"("studentId");
CREATE INDEX IF NOT EXISTS "VivaEvaluation_status_idx" ON "VivaEvaluation"("status");

-- Add relations to existing models
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "createdVivaConfigurations" UUID;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "evaluatedVivaEvaluations" UUID;
ALTER TABLE "StudentProfile" ADD COLUMN IF NOT EXISTS "vivaSessions" UUID;
ALTER TABLE "StudentProfile" ADD COLUMN IF NOT EXISTS "vivaAnswers" UUID;
ALTER TABLE "StudentProfile" ADD COLUMN IF NOT EXISTS "vivaEvaluations" UUID;
ALTER TABLE "LabSchedule" ADD COLUMN IF NOT EXISTS "vivaConfigurations" UUID;
ALTER TABLE "Question" ADD COLUMN IF NOT EXISTS "vivaConfigurations" UUID;

-- Digital Lab Record Entry enums
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LabRecordEntryStatus') THEN CREATE TYPE "LabRecordEntryStatus" AS ENUM ('DRAFT','SUBMITTED','UNDER_REVIEW','CORRECTION_REQUIRED','APPROVED','LOCKED'); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LabRecordEntryApprovalStatus') THEN CREATE TYPE "LabRecordEntryApprovalStatus" AS ENUM ('PENDING','APPROVED','CORRECTION_REQUIRED','LOCKED'); END IF; END $$;

-- Digital Lab Record Entry tables
CREATE TABLE IF NOT EXISTS "LabRecordEntry" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "laboratoryRecordId" UUID NOT NULL,
  "experimentNo" INTEGER NOT NULL,
  "experimentTitle" TEXT NOT NULL,
  "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "aim" TEXT,
  "problemStatement" TEXT,
  "requiredTools" TEXT,
  "algorithm" TEXT,
  "sourceCode" TEXT,
  "sampleInput" TEXT,
  "actualOutput" TEXT,
  "testCaseResults" JSON,
  "result" TEXT,
  "programmingMarks" INTEGER NOT NULL DEFAULT 0,
  "vivaMarks" INTEGER NOT NULL DEFAULT 0,
  "facultyRemarks" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "entryApprovalStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "version" INTEGER NOT NULL DEFAULT 1,
  "submittedAt" TIMESTAMP(3),
  "reviewedAt" TIMESTAMP(3),
  "reviewedBy" UUID,
  "reviewReason" TEXT,
  "lockedAt" TIMESTAMP(3),
  "lockedBy" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabRecordEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LabRecordEntry_laboratoryRecordId_fkey" FOREIGN KEY ("laboratoryRecordId") REFERENCES "LaboratoryRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "LabRecordEntry_laboratoryRecordId_experimentNo_key" ON "LabRecordEntry"("laboratoryRecordId", "experimentNo");
CREATE INDEX IF NOT EXISTS "LabRecordEntry_laboratoryRecordId_idx" ON "LabRecordEntry"("laboratoryRecordId");
CREATE INDEX IF NOT EXISTS "LabRecordEntry_status_idx" ON "LabRecordEntry"("status");
CREATE INDEX IF NOT EXISTS "LabRecordEntry_entryApprovalStatus_idx" ON "LabRecordEntry"("entryApprovalStatus");

CREATE TABLE IF NOT EXISTS "LabRecordVersion" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "entryId" UUID NOT NULL,
  "versionNo" INTEGER NOT NULL,
  "changedFields" JSON,
  "changedBy" UUID,
  "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabRecordVersion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LabRecordVersion_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "LabRecordEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "LabRecordVersion_entryId_idx" ON "LabRecordVersion"("entryId");

CREATE TABLE IF NOT EXISTS "LabRecordApproval" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "entryId" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "approvedBy" UUID,
  "approvedAt" TIMESTAMP(3),
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabRecordApproval_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LabRecordApproval_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "LabRecordEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "LabRecordApproval_entryId_idx" ON "LabRecordApproval"("entryId");
CREATE INDEX IF NOT EXISTS "LabRecordApproval_status_idx" ON "LabRecordApproval"("status");

-- Add entries relation to LaboratoryRecord
ALTER TABLE "LaboratoryRecord" ADD COLUMN IF NOT EXISTS "entries" UUID;

-- Battle enums
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BattleInvitationStatus') THEN CREATE TYPE "BattleInvitationStatus" AS ENUM ('PENDING','ACCEPTED','REJECTED','EXPIRED'); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BattleSubmissionStatus') THEN CREATE TYPE "BattleSubmissionStatus" AS ENUM ('QUEUED','ACCEPTED','WRONG_ANSWER','COMPILATION_ERROR','RUNTIME_ERROR','TIME_LIMIT_EXCEEDED','SYSTEM_ERROR'); END IF; END $$;

-- Battle tables
CREATE TABLE IF NOT EXISTS "BattleInvitation" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "battleId" UUID NOT NULL,
  "fromUserId" UUID NOT NULL,
  "toUserId" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "roomCode" TEXT,
  "expiresAt" TIMESTAMP(3),
  "acceptedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BattleInvitation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BattleInvitation_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "CodingBattle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BattleInvitation_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BattleInvitation_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "BattleInvitation_roomCode_key" ON "BattleInvitation"("roomCode");
CREATE INDEX IF NOT EXISTS "BattleInvitation_battleId_idx" ON "BattleInvitation"("battleId");
CREATE INDEX IF NOT EXISTS "BattleInvitation_fromUserId_idx" ON "BattleInvitation"("fromUserId");
CREATE INDEX IF NOT EXISTS "BattleInvitation_toUserId_idx" ON "BattleInvitation"("toUserId");
CREATE INDEX IF NOT EXISTS "BattleInvitation_status_idx" ON "BattleInvitation"("status");

CREATE TABLE IF NOT EXISTS "BattleSubmission" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "battleId" UUID NOT NULL,
  "participantId" UUID NOT NULL,
  "problemId" UUID NOT NULL,
  "language" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "score" INTEGER NOT NULL DEFAULT 0,
  "passedTestCases" INTEGER NOT NULL DEFAULT 0,
  "totalTestCases" INTEGER NOT NULL DEFAULT 0,
  "executionTime" INTEGER,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BattleSubmission_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BattleSubmission_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "CodingBattle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BattleSubmission_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "BattleParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "BattleSubmission_battleId_idx" ON "BattleSubmission"("battleId");
CREATE INDEX IF NOT EXISTS "BattleSubmission_participantId_idx" ON "BattleSubmission"("participantId");
CREATE INDEX IF NOT EXISTS "BattleSubmission_status_idx" ON "BattleSubmission"("status");

CREATE TABLE IF NOT EXISTS "BattleResult" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "battleId" UUID NOT NULL,
  "winnerId" UUID,
  "isDraw" BOOLEAN NOT NULL DEFAULT false,
  "participantAScore" INTEGER NOT NULL DEFAULT 0,
  "participantBScore" INTEGER NOT NULL DEFAULT 0,
  "participantAProblemsSolved" INTEGER NOT NULL DEFAULT 0,
  "participantBProblemsSolved" INTEGER NOT NULL DEFAULT 0,
  "ratingChangeA" INTEGER NOT NULL DEFAULT 0,
  "ratingChangeB" INTEGER NOT NULL DEFAULT 0,
  "battleDurationMs" INTEGER,
  "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BattleResult_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BattleResult_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "CodingBattle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BattleResult_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "BattleResult_battleId_idx" ON "BattleResult"("battleId");
CREATE INDEX IF NOT EXISTS "BattleResult_winnerId_idx" ON "BattleResult"("winnerId");

-- Add relations to CodingBattle
ALTER TABLE "CodingBattle" ADD COLUMN IF NOT EXISTS "battleInvitations" UUID;
ALTER TABLE "CodingBattle" ADD COLUMN IF NOT EXISTS "battleSubmissions" UUID;
ALTER TABLE "CodingBattle" ADD COLUMN IF NOT EXISTS "battleResults" UUID;

-- Add submissions relation to BattleParticipant
ALTER TABLE "BattleParticipant" ADD COLUMN IF NOT EXISTS "submissions" UUID;

-- Add relations to User
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "sentBattleInvitations" UUID;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "receivedBattleInvitations" UUID;
