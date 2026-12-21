-- Additive-only migration (no DROPs, no data changes).
-- Coding Battles: persist participant team assignment ("A" or "B").
ALTER TABLE "BattleParticipant" ADD COLUMN IF NOT EXISTS "team" TEXT NOT NULL DEFAULT 'A';
