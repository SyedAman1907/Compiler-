-- Migration: Add SolvedProblem table for unique problem tracking
-- This table enforces database-level uniqueness on (studentId, problemId)
-- to prevent double-counting of solved problems.

-- Run this on the production database before deploying the code changes.

CREATE TABLE IF NOT EXISTS "SolvedProblem" (
    "id" TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "studentId" TEXT NOT NULL,
    "problemId" TEXT NOT NULL,
    "solvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "language" TEXT,
    CONSTRAINT "SolvedProblem_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "StudentProfile"("id") ON DELETE CASCADE,
    CONSTRAINT "SolvedProblem_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "Problem"("id") ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "SolvedProblem_studentId_problemId_key" ON "SolvedProblem"("studentId", "problemId");
CREATE INDEX IF NOT EXISTS "SolvedProblem_studentId_idx" ON "SolvedProblem"("studentId");
CREATE INDEX IF NOT EXISTS "SolvedProblem_problemId_idx" ON "SolvedProblem"("problemId");

-- Populate SolvedProblem from existing accepted submissions
-- This ensures historical data is consistent with the new unique constraint
INSERT INTO "SolvedProblem" ("id", "studentId", "problemId", "solvedAt", "language")
SELECT
    gen_random_uuid()::text,
    s."userId" as "studentId",
    s."problemId",
    MIN(s."submittedAt") as "solvedAt",
    MIN(s."language") as "language"
FROM "Submission" s
WHERE s."status" = 'ACCEPTED'
  AND s."problemId" IS NOT NULL
GROUP BY s."userId", s."problemId"
ON CONFLICT ("studentId", "problemId") DO NOTHING;

-- Reconcile StudentProfile.problemsSolved from actual unique solved counts
UPDATE "StudentProfile" sp
SET "problemsSolved" = sub.problem_count
FROM (
    SELECT sp."userId" as user_id, COUNT(DISTINCT s."problemId") as problem_count
    FROM "StudentProfile" sp
    JOIN "Submission" s ON s."userId" = sp."userId"
    WHERE s."status" = 'ACCEPTED' AND s."problemId" IS NOT NULL
    GROUP BY sp."userId"
) sub
WHERE sp."userId" = sub.user_id
  AND sp."problemsSolved" IS DISTINCT FROM sub.problem_count;

-- Also fix totalScore to match sum of unique solved problem marks
-- (Only count marks from the first accepted submission per problem)
WITH first_accepts AS (
    SELECT DISTINCT ON (s."userId", s."problemId")
        s."userId",
        s."problemId",
        s."obtainedMarks",
        s."submittedAt"
    FROM "Submission" s
    WHERE s."status" = 'ACCEPTED'
      AND s."problemId" IS NOT NULL
    ORDER BY s."userId", s."problemId", s."submittedAt" ASC
),
score_totals AS (
    SELECT "userId", SUM("obtainedMarks")::int as total_score
    FROM first_accepts
    GROUP BY "userId"
)
UPDATE "StudentProfile" sp
SET "totalScore" = st.total_score
FROM score_totals st
WHERE sp."userId" = st."userId"
  AND sp."totalScore" IS DISTINCT FROM st.total_score;
