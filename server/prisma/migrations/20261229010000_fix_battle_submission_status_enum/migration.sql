-- Ensure BattleSubmission.status matches Prisma enum BattleSubmissionStatus
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'BattleSubmission'
      AND column_name = 'status'
      AND data_type = 'text'
  ) THEN
    ALTER TABLE "BattleSubmission" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "BattleSubmission"
      ALTER COLUMN "status" TYPE "BattleSubmissionStatus"
      USING ("status"::"BattleSubmissionStatus");
    ALTER TABLE "BattleSubmission"
      ALTER COLUMN "status" SET DEFAULT 'QUEUED'::"BattleSubmissionStatus";
  END IF;
END $$;
