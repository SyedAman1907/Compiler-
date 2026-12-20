# DATABASE MIGRATION PLAN — CYNEX CodeArena

**Repository:** `C:\Users\ZUBERIYA\OneDrive\Desktop\project 2\cynex-codearena`
**Database:** PostgreSQL (Prisma ORM)
**Plan date:** 2026-12-20
**Strategy:** Additive migrations only. No destructive operations. No production database reset. Back up production data before applying any migration.

---

## Current Schema State

**Schema file:** `server/prisma/schema.prisma`
**Existing migrations (5):**
1. `20241214000000_v2_schema_extensions`
2. `20241214000001_add_academic_master_tables`
3. `20241215000002_dob_credentials_and_profile`
4. `20241215000003_discussion_forum`
5. `20261215000001_laboratory_record`

**Boot-time additive DDL:** `server/src/lib/ensureAdditiveSchema.ts`
- Adds `ONGOING`/`FEEDBACK_OPEN` to `LabSessionStatus` enum
- Adds `feedbackOpensAt`, `feedbackClosesAt`, `groupName`, `attendancePolicy` to `LabSchedule`
- Adds `labScheduleId`, `taskCompletion`, `technicalIssues` to `FeedbackResponse`
- Creates `CodingProfile` and `LeetCodeSyncHistory` tables

---

## Migration Principles (Non-negotiable)

1. **Additive only** — `ALTER TABLE ... ADD COLUMN`, `CREATE TABLE`, `CREATE INDEX`. No `DROP COLUMN`, `DROP TABLE`, `ALTER TYPE ... DROP VALUE`, or data-destroying operations.
2. **No production reset** — `prisma migrate reset` and `prisma db push --force` are forbidden in production.
3. **Backup first** — Take a `pg_dump` of production PostgreSQL before applying any migration.
4. **Idempotent boot DDL** — `ensureAdditiveSchema` uses `ADD COLUMN IF NOT EXISTS`, `ADD VALUE IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`.
5. **Prisma migrations preferred** — New schema changes go through `prisma migrate dev` (dev) / `prisma migrate deploy` (prod) with versioned migration folders.
6. **Rollback** — Git revert of the migration + redeploy previous commit. Additive schema means rollback is low-risk (new columns/tables simply unused).

---

## Models to Extend (reuse existing)

| Existing model | Reuse for |
|---|---|
| `User` | Auth/identity for all roles |
| `StudentProfile` / `StudentMaster` | Student records, allocations |
| `FacultyProfile` / `FacultyMaster` | Faculty records |
| `LabAllocation` / `LabSchedule` / `LabParticipant` | Lab scheduling and participation |
| `Question` / `Problem` / `TestCase` | Contest & lab problems |
| `Submission` / `SubmissionTestResult` | Contest & battle submissions |
| `Violation` / `Suspension` | Anti-cheating & contest integrity |
| `FeedbackForm` / `FeedbackResponse` | Lab feedback |
| `LaboratoryRecord` | Digital lab records base |
| `CodingProfile` | Student coding profile |
| `Contest` / `ContestRegistration` / `ContestProblem` | Contests |
| `CodingBattle` / `BattleParticipant` / `UserRating` / `RatingHistory` | Battles |
| `ForumTopic` / `ForumAnswer` / `ForumComment` / `ForumVote` / `ForumBookmark` | Discussions |
| `PlatformSettings` | Policy & configuration |
| `AuditLog` | Audit trail |
| `CodeDraft` | Code drafts |

---

## New Models Required

### Smart Viva
- `VivaConfiguration` — per lab program: enabled, question count, duration, difficulty, max marks, passing score, approval mode, follow-up enabled, schedule
- `VivaSession` — student viva instance: status, start/end timer, current question index, submitted flag
- `VivaQuestion` — generated question: session ref, question text, concept, difficulty, order, model answer (hidden from student)
- `VivaAnswer` — student answer: question ref, answer text, submitted at
- `VivaEvaluation` — AI evaluation: answer ref, score, max score, feedback, missing concepts, confidence, review required, faculty override

### Digital Lab Records (extend `LaboratoryRecord`)
- `LabRecordEntry` — per experiment: record ref, experiment no., title, date, aim, problem statement, tools, algorithm, source code, input, actual output, test results, result, programming marks, viva marks, faculty remarks, approval status, version
- `LabRecordVersion` — history: entry ref, version number, changed fields, changed by, changed at
- `LabRecordApproval` — approval decision: entry ref, status (PENDING/APPROVED/CORRECTION_REQUIRED/LOCKED), approved by, approved at, reason

### Contests
- `ContestSubmission` — contest submission: contest ref, problem ref, student ref, code, language, status, score, submitted at
- `ContestResult` — final result: contest ref, student ref, total score, rank, penalty, problems solved
- `ContestAnnouncement` — contest announcements: contest ref, title, content, author, created at

### Coding Battles
- `BattleInvitation` — challenge invite: from, to, battle ref, status, room code
- `BattleSubmission` — battle submission: battle ref, student ref, problem ref, code, language, score, status, submitted at
- `BattleResult` — battle outcome: battle ref, winner ref, draw flag, score A, score B, rating change A, rating change B

### Compiler / Execution
- `ExecutionSession` — execution record: user ref, language, code, provider, status, started at, ended at, duration
- `ExecutionResult` — output: session ref, stdout, stderr, exit code, compile output, artifacts
- `ExecutionUsage` — metering: user ref, date, sandbox seconds, count, estimated cost

---

## Migration Sequence

### Migration 1: Smart Viva tables
```
CREATE TABLE "VivaConfiguration" (...)
CREATE TABLE "VivaSession" (...)
CREATE TABLE "VivaQuestion" (...)
CREATE TABLE "VivaAnswer" (...)
CREATE TABLE "VivaEvaluation" (...)
```

### Migration 2: Digital Lab Record extensions
```
CREATE TABLE "LabRecordEntry" (...)
CREATE TABLE "LabRecordVersion" (...)
CREATE TABLE "LabRecordApproval" (...)
-- Extend LaboratoryRecord if needed via ADD COLUMN
```

### Migration 3: Contest extensions
```
CREATE TABLE "ContestSubmission" (...)
CREATE TABLE "ContestResult" (...)
CREATE TABLE "ContestAnnouncement" (...)
```

### Migration 4: Battle extensions
```
CREATE TABLE "BattleInvitation" (...)
CREATE TABLE "BattleSubmission" (...)
CREATE TABLE "BattleResult" (...)
```

### Migration 5: Compiler execution tables
```
CREATE TABLE "ExecutionSession" (...)
CREATE TABLE "ExecutionResult" (...)
CREATE TABLE "ExecutionUsage" (...)
```

### Indexes to add (composite, based on query patterns)
- `Violation(studentId, reviewStatus, createdAt)`
- `Submission(userId, status, submittedAt)`
- `Submission(problemId, userId)`
- `LabParticipant(labScheduleId, studentId)`
- `LabAllocation(studentId, subjectCode)`
- `ContestRegistration(contestId, userId)`
- `ContestProblem(contestId, problemId)`
- `CodingBattle(creatorId, status)`
- `BattleParticipant(battleId, userId)`
- `UserRating(userId, currentRating)`
- `ExecutionSession(userId, status, createdAt)`
- `FeedbackResponse(feedbackFormId, studentId)`
- `LaboratoryRecord(studentMasterId, labAllocationId)`

---

## Anti-Cheating Policy Configuration (PostgreSQL)

Stored in `PlatformSettings`:
- `assessment_policy_config`: `{ maxLabViolations, maxContestViolations, practiceMaxViolations, suspensionDurationHours, gracePeriodMs }`
- `practice_anti_cheating`: `{ enabled, maxViolations, requireFullscreen, allowClipboard, showWatermark }`
- `suspension:{userId}`: per-user active suspension record

**Per master prompt:** `MAX_ASSESSMENT_VIOLATIONS = 3` (configurable via env). First = warning, second = final warning, third = automatic submission.

**Per RGMCSE prompt (prior work):** locked at 1, 24h suspension, no fullscreen. These are not in conflict if the master prompt's max-violations=3 is treated as the institutional default while retaining the no-fullscreen and 24h-suspension behaviors.

**Decision:** Implement `MAX_ASSESSMENT_VIOLATIONS` as an env-configurable default (default 3) stored in `PlatformSettings`, with `requireFullscreen: false` and `suspensionDurationHours: 24` retained.

---

## Execution Plan

| Step | Action | Command | Environment |
|------|--------|---------|-------------|
| 1 | Backup production DB | `pg_dump DATABASE_URL > backup.sql` | Production |
| 2 | Generate Prisma client | `npm run db:generate` | Dev/CI |
| 3 | Create migration | `npx prisma migrate dev --name <name>` | Dev |
| 4 | Apply to staging | `npx prisma migrate deploy` | Staging |
| 5 | Run boot DDL | `ensureAdditiveSchema()` (on app start) | All |
| 6 | Verify schema | `prisma validate` + query checks | All |
| 7 | Deploy to production | `npx prisma migrate deploy` | Production (after backup) |

---

## Safety Checks Before Production

- [ ] `pg_dump` backup completed and verified
- [ ] `prisma validate` passes
- [ ] Migration reviewed (no DROP operations)
- [ ] Staging migration applied successfully
- [ ] Application starts and health endpoints respond
- [ ] Rollback procedure documented (git revert + redeploy)

---

## Files Involved

- `server/prisma/schema.prisma` — source of truth
- `server/prisma/migrations/` — versioned migrations
- `server/src/lib/ensureAdditiveSchema.ts` — boot-time additive DDL
- `server/src/index.ts` — calls `ensureAdditiveSchema()` on bootstrap
- `server/.env` — `DATABASE_URL` (never committed)
