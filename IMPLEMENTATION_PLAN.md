# IMPLEMENTATION PLAN — CYNEX CodeArena

**Repository:** `C:\Users\ZUBERIYA\OneDrive\Desktop\project 2\cynex-codearena`
**Based on:** PROJECT_AUDIT.md + BUG_TRACKER.md
**Plan date:** 2026-12-20
**Strategy:** Fix root causes in the existing codebase; preserve working functionality; implement missing features phase by phase; verify with builds/typechecks/tests; do NOT declare production-ready until mandatory release gates pass.

---

## Completed (prior to this plan)

| Item | Detail |
|------|--------|
| Repository cleanup | Removed 5 duplicate root directories with recursive `undefined` junctions; moved to backup |
| Anti-cheating policy | Locked max violations at 1; 24h suspension; requireFullscreen disabled everywhere; PostgreSQL single source of truth |
| Forced fullscreen | Removed `fullscreen` state + Expand/Restore button; zero fullscreen APIs in client |
| Question resolution | Canonical `resolveQuestion()` used by Run + Submit; no duplicate question records |
| Branding | README + root package.json: CYNEX CodeArena → RGMCSE Compiler |
| Builds/tests | `tsc --noEmit` (server+client) pass; `npm run build` (server+client) pass; `npm test` 12 passed |

---

## Phase 0 — Project Audit (this plan) ✅ COMPLETE

Deliverables created:
- `PROJECT_AUDIT.md` — architecture, duplicates, bugs, working features, missing features, security, performance, deployment, tests
- `BUG_TRACKER.md` — 12 bugs tracked (10 fixed, 1 identified, 1 blocked)
- `IMPLEMENTATION_PLAN.md` — this document
- `DATABASE_MIGRATION_PLAN.md` — schema extension plan (below)

---

## Phase 1 — Fix Existing Functionality

### 1.1 Student portal
- [ ] Login (reg no + DOB DD/MM/YYYY) — existing, preserve
- [ ] First-time profile completion — existing, preserve
- [ ] View assigned labs / scheduled sessions — existing via `/api/portal/student/*`
- [ ] Execute and submit programs — compiler routes exist; E2B interactive path implemented
- [ ] View marks and attendance — existing via `/api/portal/student/academics`
- [ ] Practice questions — existing via `PracticeProgress`/`Question`
- [ ] Discussion forums — existing via `ForumTopic`/`ForumAnswer`/`ForumComment`
- [ ] Personal performance + top-5 leaderboard + own rank — existing via `LeaderboardEntry`/coding profile
- [ ] Submit feedback — existing via `FeedbackResponse`
- [ ] Recover unfinished code after refresh — `CodeDraft` model + localStorage autosave in `CompilerWorkspacePage`

**Verification:** Existing vitest portal tests cover auth guards. No new code needed unless gaps found.

### 1.2 Faculty portal
- [ ] Assigned student visibility — `/api/portal/faculty/students` with `getAssignedStudentScope`
- [ ] Lab creation/scheduling — `/api/portal/hod/lab-schedules` (HOD) — faculty lab session activation needs verification
- [ ] Question creation/bulk upload — `/api/problems` + `Question` model
- [ ] Auto evaluation/marks — submission worker + Judge0/E2B providers
- [ ] Attendance — `Attendance` model + `correctAttendanceRecord`
- [ ] Violation reports — `/api/faculty/violations` (scope-limited to assigned students)
- [ ] Suspension/reactivation — `/api/portal/assessment/suspend|reactivate/:participantId`
- [ ] Faculty feedback — `/api/portal/faculty/feedback-dashboard`
- [ ] Student performance reports — existing aggregations
- [ ] Lab-wise leaderboards — existing `LeaderboardEntry`
- [ ] Manual marks adjustment with audit — submission update + `AuditLog`

**Gap:** Faculty lab session activation (automatic) — `updateHodLabScheduleStatusHandler` exists; faculty-only activation path needs route.

### 1.3 HOD portal
- [ ] Student/faculty management — `/api/hod/*` profile routes + `listHodFacultyCredentials`
- [ ] Excel imports — `academicImport` routes + `CredentialImport` model
- [ ] Subject/lab allocation — `LabAllocation`/`FacultyAssignment` models + `manageHodAllocation`
- [ ] Section/group analytics — `getHodAllocations` + `getHodStudentWiseAllocations`
- [ ] Lab-wise/faculty-wise performance — `getHodFeedbackDashboard` + lab records
- [ ] Contest management — `Contest` model + admin routes
- [ ] Feedback analytics — `getHodFeedbackDashboard`
- [ ] Report downloads — `/api/reports/export` (PDF/XLSX/CSV)
- [ ] Audit logs — `AuditLog` model + `/api/admin/audit-logs` route area
- [ ] Live dashboard stats — `getHodDashboard` (DB aggregations, not hardcoded)

**Verification:** All route handlers exist in `portal.controller.ts`. Production data verification BLOCKED.

### 1.4 Anti-cheating system (per master prompt: max 3 violations)
**NOTE:** This master prompt specifies max 3 violations (warning → final warning → auto-submit). The prior RGMCSE-specific work locked at 1. This plan follows the MASTER PROMPT (max 3) going forward.

- [ ] Remove forced fullscreen — DONE
- [ ] Remove requestFullscreen/exitFullscreen — DONE (zero in client/src)
- [ ] Remove fullscreen violation detection — DONE (`ViolationType.FULLSCREEN_EXIT` exists in schema but not emitted)
- [ ] Detect tab-switching violations — `useAssessmentGuard` visibilitychange/pagehide
- [ ] Copy/paste restrictions — clipboard listeners in `useAssessmentGuard`
- [ ] Max violations: 3 — update `assessmentPolicy.service.ts` thresholds (currently locked at 1 per prior RGMCSE work; must be made configurable to 3 per master prompt)
- [ ] First=warning, second=final warning, third=auto-submit — `recordAssessmentViolation` actionTaken logic exists
- [ ] Backend authoritative count — `getActiveAssessmentPolicy` returns `violationCount`
- [ ] Prevent duplicate events — gracePeriodMs dedupe + `eventId` unique
- [ ] Refresh does not reset count — backed by PostgreSQL `Violation` + `labParticipant.violationCount`
- [ ] No network-failure false positives — `navigator.onLine` guard in client; try/catch swallow
- [ ] Store timestamps/event types — `Violation.timestamp`/`type`/`description`

**Action:** Reconfigure `assessmentPolicy.service.ts` to use `MAX_ASSESSMENT_VIOLATIONS=3` (configurable via env) instead of the locked 1, while keeping the 24h suspension and no-fullscreen requirements from the RGMCSE prompt where they don't conflict. The master prompt takes precedence for the max-violations value (3).

### 1.5 Report formatting
- [ ] Centralized professional reporting — `generateAcademicReportBuffer` + `generateFeedbackExportBuffer` exist
- [ ] RGMCET header, dept, college name, report title, year/semester, subject/section, faculty name, date, summary stats, tables, serial numbers, page numbers, margins, repeated headers, signature areas — `labRecord.service.ts` PDFKit exists; needs standardization across all reports
- [ ] PDF + Excel downloads — `/api/reports/export` + `/api/feedback/export`
- [ ] No overlapping/clipped content — PDFKit layout needs review

---

## Phase 2 — Interactive Compiler with E2B

### 2.1 Execution architecture
- [ ] Centralized execution service — `execution-router.ts` selects E2B/Judge0/docker provider
- [ ] Monaco + xterm.js — `CompilerWorkspacePage.tsx` + `InteractiveTerminal.tsx` exist
- [ ] E2B sandbox integration — `e2b.provider.ts` implements PTY interactive
- [ ] Redis + BullMQ — `queues/connection.ts` + workers exist
- [ ] Socket.IO — `socketHandler.ts` + `compiler:join|output|stdin|stop|resize` events exist
- [ ] PostgreSQL — `Submission`/`ExecutionResult` via Prisma

### 2.2 Supported languages
- [ ] C, C++, Java, Python, JavaScript — `buildSourceAndCommand` in `e2b.provider.ts` supports these
- [ ] TypeScript — NOT in `SUPPORTED_LANGUAGES`; needs verification (add if runtime verified)
- [ ] Compilation/execution/stdin/stdout/stderr/exit code/duration — implemented in provider

### 2.3 Interactive runtime input (CRITICAL)
- [ ] Genuine stdin/stdout bridge — E2B PTY via `sandbox.pty.create` + `sendInput`
- [ ] Python `input()`, Java `Scanner`, C `scanf()`, C++ `cin`, Node `readline` — supported via PTY
- [ ] Multiple sequential inputs — PTY stream supports
- [ ] No pre-entry of all inputs — `sendSessionStdin` sends on demand
- [ ] Batch mode — `batchStdin` modal as labeled fallback
- [ ] Real-time output streaming — Socket.IO `compiler:output`
- [ ] Process cancellation — `interactiveStopHandler` → `terminateSession`
- [ ] Sandbox cleanup — `finally { await sandbox.kill() }` + `terminateSession`
- [ ] Queue retry policies — BullMQ worker config

### 2.4 Compiler interface
- [ ] Language selector — `LANGUAGES` array in `CompilerWorkspacePage.tsx`
- [ ] Monaco editor — `CodeEditorPane`
- [ ] Run/Submit/Stop/Reset — buttons exist
- [ ] Interactive terminal — `InteractiveTerminal` (xterm.js)
- [ ] Custom input / Output / Test cases tabs — console tabs exist
- [ ] Execution status/time/memory — `execState`, `executionTimeMs`, `memoryUsedKb`
- [ ] Full error details — compileOutput/stderr displayed
- [ ] Auto-save — localStorage autosave (400ms debounce)
- [ ] Resizable panels — drag handles exist
- [ ] Keyboard shortcuts — Ctrl+Enter Run, Ctrl+S Save
- [ ] Professional palette — forest green/orange; no neon gradients

### 2.5 Execution lifecycle
- [ ] QUEUED/STARTING/RUNNING/WAITING_FOR_INPUT/COMPLETED/COMPILATION_ERROR/RUNTIME_ERROR/TIME_LIMIT_EXCEEDED/MEMORY_LIMIT_EXCEEDED/CANCELLED/FAILED — mapped in `mapExecStateLabel` + provider statuses
- [ ] Unique execution ID — `crypto.randomUUID()` sessionId
- [ ] Socket events scoped to owner — `interactiveOwners` map + `verifySessionOwner`
- [ ] No auto-retry after start — worker does not retry started executions
- [ ] Reconnection — `compiler:join` with cursor replay

### 2.6 E2B security
- [ ] API keys backend-only — `getE2bApiKey()` reads `process.env.E2B_API_KEY`; never in VITE env
- [ ] Isolated per-user — `activeSessions` keyed by sessionId + userId check
- [ ] CPU/memory/duration/output limits — env-configurable (`COMPILER_TIMEOUT_MS`, `MEMORY_LIMIT_MB`, `MAX_OUTPUT_BYTES`)
- [ ] Network restrictions — `COMPILER_NETWORK_DISABLED=true`
- [ ] No app credentials in sandboxes — code only
- [ ] Rate limits + concurrency — `getMaxConcurrentSessions()` (default 25)
- [ ] Idle/expired cleanup — `timeoutTimer` + `terminateSession`
- [ ] Usage/cost monitoring — `getMetrics()`
- [ ] No untrusted code on Railway host — E2B remote sandbox; Judge0 cloud

**BLOCKER:** `E2B_API_KEY` not configured → interactive execution returns 503. User to supply via Railway env vars.

### 2.7 Compiler acceptance tests
- [ ] Python input(), Java Scanner, C scanf, C++ cin, Node readline — code supports; live test BLOCKED (no E2B key)
- [ ] Multiple sequential inputs / numeric + string — PTY supports
- [ ] No input / infinite loops / compile errors / runtime errors / large output — provider handles
- [ ] Stop execution / browser refresh / socket reconnect — implemented
- [ ] Multiple simultaneous users — concurrency limit configurable
- [ ] Unauthorized execution access — `verifySessionOwner` + auth middleware

---

## Phase 3 — AI Smart Viva (NOT implemented)

### 3.1–3.2 Faculty configuration
- [ ] `VivaConfiguration` model — enable/disable per lab program, question count, duration, difficulty, max marks, passing score, auto/manual approval, follow-up, schedule
- [ ] Faculty UI to configure viva per program

### 3.3 AI question generation
- [ ] Centralized AI service (Gemini existing) — `ai.service.ts`/`ai.controller.ts` exist
- [ ] Generate code-specific questions from submitted code + subject + concepts
- [ ] Different but equivalent questions per student
- [ ] Treat code/answers as untrusted (no prompt injection as instructions)

### 3.4 Student viva workflow
- [ ] `VivaSession`/`VivaQuestion`/`VivaAnswer` models
- [ ] One question at a time, typed answer, save immediately
- [ ] Server-controlled timer, survives refresh
- [ ] Auto-submit on expiry
- [ ] No model answers revealed during viva

### 3.5 AI evaluation
- [ ] Rubric: conceptual 40%, code understanding 30%, reasoning 20%, clarity 10%
- [ ] Structured response: questionId, score, maxScore, feedback, missingConcepts, confidence, reviewRequired
- [ ] Low-confidence → faculty review queue
- [ ] Faculty override with reason
- [ ] Provisional marks until approval

### 3.6 Viva reports
- [ ] Student-wise, question-wise, lab-wise, average score, misunderstood concepts, faculty review queue, completion stats

### 3.7 Failure handling
- [ ] AI unavailable → preserve session, no zero marks, fallback questions, queue retry, notify faculty

---

## Phase 4 — Automated Digital Lab Records

### 4.1–4.2 Automatic record generation
- [ ] `LabRecord`/`LabRecordEntry`/`LabRecordVersion`/`LabRecordApproval` models (extend `LaboratoryRecord`)
- [ ] After approved submission → record entry with experiment no., title, date, aim, problem, tools, algorithm, source code, input, output, test results, result, marks, viva marks, remarks, approval status
- [ ] Actual code/output only; no fabrication
- [ ] AI-generated aim/algorithm labeled as draft until approved

### 4.3 Record lifecycle
- [ ] DRAFT → SUBMITTED → UNDER_REVIEW → CORRECTION_REQUIRED → APPROVED → LOCKED
- [ ] Students edit drafts/corrections only; not approved/locked
- [ ] Faculty request corrections/approve/reopen with reason
- [ ] Version history

### 4.4 Student record dashboard
- [ ] Total/completed/pending/approved/corrections-required experiments
- [ ] Viva completion, total marks, completion %
- [ ] Preview, view feedback, submit corrections, download individual/complete PDF

### 4.5 Professional lab record PDF (A4)
- [ ] Cover page: logo, RGMCET, Dept of CSE, subject, student name/reg no, year/semester, section, academic year, faculty
- [ ] Certificate page: configurable wording, student details, faculty approval, HOD signature (no fake signatures)
- [ ] Index page: serial, experiment no., title, date, marks, approval status, page number
- [ ] Experiment pages: aim, algorithm, source code, input, output, result, viva marks, faculty remarks
- [ ] Code wraps/paginates without clipping

### 4.6 Record verification
- [ ] Unique verification ID + optional QR code
- [ ] Verification endpoint exposes minimal authorized info only
- [ ] No DOB/mobile/email/private code exposed

---

## Phase 5 — Student-Led Coding Contests

### 5.1–5.2 Contest roles
- [ ] HOD/Admin, Contest Lead (authorized student/club member), Participant
- [ ] Exactly one primary Contest Lead per contest
- [ ] No global admin privileges for student leads

### 5.3 Contest creation
- [ ] `ContestProposal` model exists; proposal → approval flow
- [ ] Contest name, description, rules, category, dates, duration, eligibility, max participants, languages, problem set, difficulty, scoring, tie-break, penalty, anti-cheating, visibility
- [ ] HOD/Admin approval before publishing (unless trusted-organizer policy)

### 5.4 Contest lifecycle
- [ ] DRAFT → PENDING_APPROVAL → APPROVED → REGISTRATION_OPEN → REGISTRATION_CLOSED → SCHEDULED → LIVE → COMPLETED → RESULTS_PUBLISHED → REJECTED → CANCELLED
- [ ] Validate transitions; Asia/Kolkata display; UTC storage
- [ ] `contestScheduler` reconciles overdue transitions after restart

### 5.5 Contest problem management
- [ ] `ContestProblem` model exists
- [ ] Title, statement, I/O formats, constraints, examples, explanation, difficulty, marks, limits, public/hidden test cases, reference solution
- [ ] Validate against reference solution before publication
- [ ] Hidden test cases/reference never exposed to participants

### 5.6 Contest participation
- [ ] Browse/register/view rules/join at start/solve/run sample/submit/view history/leaderboard/results
- [ ] Server-synchronized timer; no submissions after deadline
- [ ] Idempotency keys for duplicate submissions

### 5.7 Contest scoring
- [ ] Points / ICPC / partial scoring; selected before start
- [ ] Deterministic tie-breaking; no rule changes mid-contest without audited correction

### 5.8 Contest leaderboard
- [ ] Rank, name, reg no (authorized), problems solved, score, penalty, submission time, status
- [ ] Socket.IO real-time updates
- [ ] Top-5 + own rank visibility for students (existing policy); full for leads/admins

### 5.9 Contest lead dashboard
- [ ] Registered/active participants, submissions, accepted/failed, problem-wise solve rates, progress, leaderboard, reports, violations, announcements
- [ ] Leads cannot modify marks arbitrarily or access unrelated academic records

### 5.10 Contest integrity
- [ ] Lead cannot compete in own ranked contest with hidden-test access
- [ ] Code similarity indicators (`plagiarism.service.ts` exists)
- [ ] Suspicious submission review, audit logs, contest-specific violation tracking, appeal process
- [ ] No auto-disqualification on AI similarity alone

---

## Phase 6 — Real-time 1v1 Coding Battles

### 6.1–6.2 Battle modes
- [ ] `CodingBattle`/`BattleParticipant`/`BattleInvitation` models exist
- [ ] Quick Match, Challenge a Friend, Private Battle (room code), Ranked, Casual

### 6.3 Battle settings
- [ ] Difficulty, topic, languages, duration (5/10/15/30 min), number of problems, ranked/casual
- [ ] Equivalent problem conditions for both players

### 6.4 Matchmaking (Redis-backed)
- [ ] No self-matching; no duplicate queue entries; no multiple active battles per student
- [ ] Compatible skill levels; queue cancellation; expire inactive entries
- [ ] No unauthorized room access; avoid excessive rematches
- [ ] Atomic/transactional to prevent race conditions

### 6.5 Battle lifecycle
- [ ] WAITING → MATCH_FOUND → READY_CHECK → COUNTDOWN → LIVE → COMPLETED → DRAW → FORFEITED → CANCELLED
- [ ] Both confirm readiness; server-controlled countdown; no timer before ready

### 6.6 Battle workspace
- [ ] Opponent name/rating, timer, problem, editor, compiler, test cases, submit, own status, opponent progress, connection status
- [ ] Never show opponent source or hidden test cases

### 6.7 Winner determination
- [ ] Higher accepted score; earlier submission tie-break; draw if equal
- [ ] Backend timestamps + verified results; never trust client winner

### 6.8 Rating system (Elo)
- [ ] `UserRating`/`RatingHistory` models exist
- [ ] Initial 1000, K=32, winner gains/loser loses, draw updates
- [ ] Separate ranked/casual stats; current/highest rating, totals, streaks, history
- [ ] Transactional + idempotent rating updates

### 6.9 Disconnection handling
- [ ] Reconnection grace period (configurable); preserve code/submissions; restore on reconnect; show opponent connection; forfeit after grace
- [ ] No penalty for platform outages

### 6.10 Battle results
- [ ] Winner/draw, scores, problems solved, timestamps, rating change, prev/new rating, duration, performance summary
- [ ] Student battle history

---

## Phase 7 — Database Architecture

### Existing models to reuse
`User`, `StudentProfile`, `FacultyProfile`, `StudentMaster`, `FacultyMaster`, `LabAllocation`, `LabSchedule`, `LabParticipant`, `Question`, `Problem`, `TestCase`, `Submission`, `SubmissionTestResult`, `Violation`, `Suspension`, `FeedbackForm`, `FeedbackResponse`, `LaboratoryRecord`, `CodingProfile`, `Contest`, `ContestRegistration`, `ContestProblem`, `PlatformSettings`, `AuditLog`, `CodeDraft`, `CodingBattle`, `BattleParticipant`, `UserRating`, `RatingHistory`, `ForumTopic`, `ForumAnswer`, `ForumComment`, `ForumVote`, `ForumBookmark`

### New models needed
- `VivaConfiguration`, `VivaSession`, `VivaQuestion`, `VivaAnswer`, `VivaEvaluation`
- `LabRecordEntry`, `LabRecordVersion`, `LabRecordApproval` (extend `LaboratoryRecord`)
- `ContestSubmission`, `ContestResult`, `ContestAnnouncement`
- `BattleInvitation`, `BattleSubmission`, `BattleResult`
- `ExecutionSession`, `ExecutionResult`, `ExecutionUsage`

### Indexes needed
- Foreign keys (already on most)
- Query-heavy: `registrationNumber`, `subjectId`, `section`, `facultyId`, `contestId`, `studentId`, `execution status`, `createdAt`
- Composite based on query patterns (to be analyzed)

### Migration strategy
- Additive Prisma migrations only; `ensureAdditiveSchema` on boot
- No destructive operations; no production reset

---

## Phase 8 — Real-time Infrastructure (Socket.IO)

Namespaces/events already partially implemented:
- Compiler: `compiler:join|output|stdin|stop|resize|leave` (+ exit)
- Contest: `join:contest|leave:contest` rooms; `contest:started|announcement|submission|leaderboard|completed` to emit
- Battle: `join:battle|leave:battle` rooms; `battle:invitation|matched|ready|started|progress|reconnect|completed` to emit
- Viva: rooms to add

Requirements:
- [ ] Authenticate every socket (JWT) — done in `socketHandler.ts`
- [ ] Authorize room membership — done for compiler (`verifySessionOwner`)
- [ ] Prevent cross-user leakage — room-scoped emits
- [ ] Validate payloads — Zod on socket handlers (gap)
- [ ] Rate-limit abusive events — gap
- [ ] Remove duplicate listeners / cleanup disconnect — done
- [ ] Reconnect handling — `compiler:join` cursor replay
- [ ] Redis adapter when multi-instance — optional, degrades to in-memory

---

## Phase 9 — UI/UX Redesign and Navigation

Navigation maps already exist in `App.tsx`. Per master prompt:
- [ ] Student: Dashboard, My Labs, Compiler, Smart Viva, Digital Lab Records, Practice Arena, Contests, Coding Battles, Discussion Forum, Leaderboard, My Performance, My Profile
- [ ] Faculty: Dashboard, My Students, Lab Management, Question Bank, Smart Viva, Lab Record Approvals, Attendance, Marks, Violation Reports, Feedback, Reports
- [ ] HOD: Dashboard, Student Management, Faculty Management, Subject Allocation, Academic Labs, Contest Approvals, Contest Analytics, Battle Analytics, Viva Analytics, Digital Records, Reports, Audit Logs, System Health, Settings

Design:
- [ ] Professional academic, neutral colors, light/dark mode, responsive, accessible contrast
- [ ] Loading skeletons, empty states, error states, confirmation dialogs
- [ ] Accessible forms, keyboard navigation, responsive tables, search/filter/pagination
- [ ] No decorative animations reducing performance
- [ ] Every button performs advertised function; no placeholders

---

## Phase 10 — Security and Performance Optimization

Security:
- [ ] JWT + refresh tokens — existing
- [ ] RBAC + resource authorization — existing (`authorize`, `requireOwnershipOrAdmin`)
- [ ] Input validation (Zod) — existing validators
- [ ] SQL injection protection — Prisma parameterized
- [ ] XSS — helmet CSP
- [ ] CSRF — gap (SameSite=lax only)
- [ ] CORS — existing (`corsOrigin` config)
- [ ] Rate limiting — existing (`express-rate-limit`)
- [ ] File upload limits — 2MB
- [ ] Secret management — `.env` gitignored; server-side only
- [ ] Brute-force protection — gap
- [ ] Audit logging — `AuditLog` model
- [ ] Secure error responses — `ApiError` + `errorHandler`
- [ ] DOB not exposed in responses/logs — verify
- [ ] E2B/Gemini/Redis/PostgreSQL/JWT secrets never exposed — server-side only

Performance:
- [ ] Fix N+1 queries — analyze query patterns
- [ ] Select required columns — partial
- [ ] Pagination — existing
- [ ] Optimize joins — partial
- [ ] Indexes — see Phase 7
- [ ] Cache rarely-changing data — `lib/cache.ts` exists
- [ ] Invalidate caches after mutations — partial
- [ ] Background PDF/AI jobs — BullMQ workers exist
- [ ] Separate execution workers — `compiler.worker.ts` exists
- [ ] Bounded queue concurrency — existing
- [ ] Idempotency / retries / failed-job handling — partial

Frontend:
- [ ] Route lazy loading — `lazyWithRetry` exists
- [ ] Lazy-load images — gap
- [ ] Avoid re-renders — partial
- [ ] Debounce search — partial
- [ ] Cancel outdated requests — partial (AbortController in some places)
- [ ] Cache server-state — TanStack Query exists
- [ ] Virtualize large tables — gap
- [ ] Optimistic UI only for reversible actions — partial

Reliability:
- [ ] Centralized error handling — `errorHandler` exists
- [ ] Structured logging — `logger.ts` (pino-style) exists
- [ ] Request correlation IDs — gap
- [ ] Graceful shutdown — `index.ts` SIGTERM/SIGINT
- [ ] Health checks — `/health`, `/ready`, `/health/details` exist
- [ ] Worker/queue monitoring — partial

---

## Phase 11 — Environment Variables

`server/.env.example` and `.env.example` (root) exist. Need to add:
- `E2B_API_KEY=`
- `E2B_TEMPLATE_ID=`
- `GEMINI_API_KEY=`
- `GEMINI_MODEL=`
- `MAX_ASSESSMENT_VIOLATIONS=3`
- `EXECUTION_TIMEOUT_MS=`
- `INTERACTIVE_SESSION_TIMEOUT_MS=`
- `MAX_CONCURRENT_EXECUTIONS=`
- `MAX_EXECUTION_OUTPUT_BYTES=`
- `BATTLE_RECONNECT_GRACE_SECONDS=`
- `BATTLE_INITIAL_RATING=1000`
- `BATTLE_ELO_K_FACTOR=32`

Frontend: `VITE_API_URL=`, `VITE_SOCKET_URL=`, `VITE_APP_NAME=`

**No secrets committed.** `.env` is gitignored.

---

## Phase 12 — Testing

Tools: Vitest (server), React Testing Library (client gap), Playwright (E2E config exists), k6 (load, not run against prod)

- [ ] Regression: login flows, profile completion, Excel import, allocation, ML/CNS labs, submission, marks, attendance, discussions, feedback, leaderboards, reports, anti-cheating
- [ ] Compiler: all languages, interactive input, batch, hidden cases, compile/runtime errors, timeout, stop, reconnect, isolation, concurrency, cleanup, provider failure
- [ ] Smart Viva: generation, code-specific, faculty config, persistence, timer, auto-submit, evaluation, override, AI failure, prompt injection, unauthorized
- [ ] Lab Records: auto-creation, actual output, duplicate prevention, approval, corrections, versions, locking, PDFs, QR, unauthorized access
- [ ] Contests: authorized creation, unauthorized rejection, HOD approval, registration, scheduled activation, restart recovery, timer, hidden cases, scoring, tie-break, leaderboard, deadline, completion, publication
- [ ] Battles: quick match, friend invite, private room, ready check, countdown, simultaneous submissions, winner/draw, reconnect, forfeit, ratings, duplicate prevention, unauthorized access, race conditions
- [ ] Security: cross-student access, faculty unassigned access, lead escalation, hidden case exposure, socket auth, JWT expiry, file upload, SQLi, XSS, rate limits, secret exposure, sandbox isolation

---

## Phase 13 — Production Acceptance Tests (AC-01 to AC-35)

See acceptance matrix in final report. Each AC requires actual execution; BLOCKED where credentials missing.

---

## Phase 14 — Load and Stress Testing

Scenarios: 500 dashboard users, concurrent logins, lab submissions, 500 contest participants, battles, vivas, reports, execution bursts.
Targets: cached reads p95 <300ms; DB APIs p95 <800ms; leaderboard <2s; battle events <1s; error rate <1%.
**BLOCKED:** Needs staging + authorization; no uncontrolled prod tests.

---

## Phase 15 — Railway Deployment

- Inspect existing services; use existing PostgreSQL/Redis
- Frontend connects to correct backend URL; Socket.IO connects correctly
- CORS allows frontend origin
- Migrations applied safely (additive only)
- Existing data intact
- Workers start; scheduled jobs recover
- Secrets server-side; health endpoints respond; logs no credentials
- No paid upgrades without approval

**BLOCKED:** No Railway CLI/token/deploy authorization.

---

## Phase 16 — Documentation and Final Deliverables

Documents to create/update:
- `README.md` (started — branding updated)
- `PROJECT_AUDIT.md` ✅
- `BUG_TRACKER.md` ✅
- `IMPLEMENTATION_PLAN.md` ✅
- `DATABASE_MIGRATION_PLAN.md` (below)
- `API_DOCUMENTATION.md`
- `DATABASE_SCHEMA.md`
- `SECURITY_REPORT.md`
- `TEST_REPORT.md`
- `PERFORMANCE_REPORT.md`
- `DEPLOYMENT_REPORT.md`
- `CHANGELOG.md`
- `FINAL_VERIFICATION_REPORT.md`

---

## Execution Order

1. Phase 0 audit ✅ (documents created)
2. Phase 1 fixes (student/faculty/HOD/anti-cheating/reports) — reconfigure max violations to 3
3. Phase 2 compiler (verify E2B; BLOCKED without key)
4. Phase 3 Smart Viva (new models + service + UI)
5. Phase 4 Digital Lab Records (models + lifecycle + PDF)
6. Phase 5 Contests (proposal flow + student lead)
7. Phase 6 Battles (matchmaking + rating + workspace)
8. Phase 7 DB migrations (additive)
9. Phase 8 Socket.IO (viva/battle/contest events + validation)
10. Phase 9 UI/UX (navigation + design)
11. Phase 10 security/performance
12. Phase 11 env vars
13. Phase 12 testing (unit/integration; E2E BLOCKED without prod)
14. Phase 13 acceptance (BLOCKED without credentials)
15. Phase 14 load testing (BLOCKED without staging)
16. Phase 15 deploy (BLOCKED without Railway access)
17. Phase 16 documentation + final report

**Immediate next step:** Begin Phase 1 implementation — reconfigure anti-cheating max violations to 3 per master prompt, verify faculty lab-session activation route, standardize report headers.
