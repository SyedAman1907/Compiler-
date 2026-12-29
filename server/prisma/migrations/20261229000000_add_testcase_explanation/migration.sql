-- Track TestCase.explanation cleanly in Prisma migration history
ALTER TABLE "TestCase" ADD COLUMN IF NOT EXISTS "explanation" TEXT;
