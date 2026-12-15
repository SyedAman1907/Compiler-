-- Add DOB credential and profile fields to StudentMaster (additive, non-destructive)
ALTER TABLE "public"."StudentMaster" ADD COLUMN IF NOT EXISTS "dobHash" TEXT;
ALTER TABLE "public"."StudentMaster" ADD COLUMN IF NOT EXISTS "dobConfigured" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "public"."StudentMaster" ADD COLUMN IF NOT EXISTS "mobileNumber" TEXT;
ALTER TABLE "public"."StudentMaster" ADD COLUMN IF NOT EXISTS "profileCompleted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "public"."StudentMaster" ADD COLUMN IF NOT EXISTS "profileCompletedAt" TIMESTAMP(3);

-- Index for DOB lookup
CREATE INDEX IF NOT EXISTS "StudentMaster_dobConfigured_idx" ON "public"."StudentMaster"("dobConfigured");
