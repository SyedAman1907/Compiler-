-- Additive-only migration (no DROPs, no data changes).
-- Coding Battles: persist battle difficulty preference + participant readiness flag.
ALTER TABLE "CodingBattle" ADD COLUMN IF NOT EXISTS "difficulty" TEXT;
ALTER TABLE "BattleParticipant" ADD COLUMN IF NOT EXISTS "isReady" BOOLEAN NOT NULL DEFAULT false;
