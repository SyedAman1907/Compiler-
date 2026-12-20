# PROJECT AUDIT — CYNEX CodeArena

**Repository:** `C:\Users\ZUBERIYA\OneDrive\Desktop\project 2\cynex-codearena`
**Git remote:** `https://github.com/SyedAman1907/Compiler-.git`
**Branch:** `main`
**Audit date:** 2026-12-20
**Technology stack:** React 18, TypeScript, Vite, Tailwind + Shadcn, Monaco Editor, xterm.js, Node.js, Express, TypeScript, Prisma ORM, PostgreSQL, Redis, BullMQ, Socket.IO, E2B, Judge0, Railway

---

## 1. Architecture Overview

### 1.1 Monorepo structure (workspaces)

| Path | Purpose |
|------|---------|
| `/` | Root workspace (concurrently dev, Playwright, typecheck) |
| `server/` | Express + TypeScript backend (port 5000) |
| `client/` | React + Vite frontend (port 5173) |
| `compiler-engine/` | Legacy Docker compiler engine (port 4000) — NOT the active path |
| `deploy/`, `docs/`, `e2e/`, `scripts/`, `tests/` | Auxiliary |

### 1.2 Backend layers (`server/src/`)

```
config/         env validation (Zod), dotenv
controllers/    HTTP route handlers (auth, portal, compiler, forum, ai, etc.)
middleware/     authenticate, requireAuth, authorize, rateLimit, error, notFound, requestLogger
routes/         Express routers mounted under /api
services/       Business logic (auth, portal, assessmentPolicy, compiler providers, labFeedback, leetcode, forum, etc.)
sockets/        Socket.IO connection handler + compiler PTY bridge
queues/         BullMQ connections (submission, compiler)
workers/        BullMQ job processors (submission, compiler)
schedulers/     Contest scheduler, lab scheduler
lib/            prisma client, logger, cache, circuitBreaker, ensureAdditiveSchema
validators/     Zod schemas (auth, compiler, problem, submission)
utils/          date normalization, formatters, swagger
```

### 1.3 Frontend layers (`client/src/`)

```
components/     UI (auth, discussions, feedback, skeletons, tables, shadcn ui)
features/       Role-based feature modules (admin, faculty, shared, student + compiler)
hooks/          useAssessmentGuard, useCompilerStatus, auth store, theme store
layouts/        AppShell (sidebar, breadcrumbs, notifications)
pages/          Route page components (admin, faculty, student, auth, contests, discussions, leaderboard, etc.)
services/       Axios API client, Socket.IO helper
stores/         Zustand auth & UI state
utils/          Helpers
```

### 1.4 Active execution path

- Backend: `server/src/index.ts` → `createApp()` (Express + Socket.IO + HTTP server)
- Execution providers: `server/src/services/compiler/` — `e2b.provider.ts` (E2B interactive PTY), `judge0.provider.ts`, `docker.provider.ts`, `execution-router.ts` (provider selection)
- Interactive flow: `POST /api/compiler/interactive/start` → E2B sandbox PTY → Socket.IO `compiler:output`/`compiler:exit` → `compiler:stdin`
- Policy: `server/src/services/assessmentPolicy.service.ts` — single source for assessment policy & violations

### 1.5 Database (Prisma)

Schema: `server/prisma/schema.prisma`
Provider: PostgreSQL
Key models: `User`, `StudentProfile`, `FacultyProfile`, `StudentMaster`, `FacultyMaster`, `LabAllocation`, `LabSchedule`, `LabParticipant`, `Question`, `Problem`, `TestCase`, `Submission`, `Violation`, `Suspension`, `FeedbackForm`, `FeedbackResponse`, `LaboratoryRecord`, `CodingProfile`, `Contest`, `ContestRegistration`, `ContestProblem`, `PlatformSettings`, `AuditLog`, `CodeDraft`, plus legacy/community models (battles, ratings, discussions, placements, etc.)

Migrations (5): `20241214000000`, `20241214000001`, `20241215000002`, `20241215000003`, `20261215000001_laboratory_record`
Additive DDL on boot: `ensureAdditiveSchema.ts` (adds LabSessionStatus enum values, FeedbackResponse columns, CodingProfile/LeetCodeSyncHistory tables)

---

## 2. Duplicate / Redundant Code Identified

| Item | Location | Status |
|------|----------|--------|
| Root-level duplicate `client/`, `server/`, `compiler-engine/`, `node_modules/`, `uploads/` | Project root (outside canonical repo) | **REMOVED** (moved to backup in prior session) |
| Parallel `Problem` and `Question` models | `server/prisma/schema.prisma` | Both used inconsistently; Run used only `Problem`, Submit used both → "Problem Not Found" bug |
| Duplicate violation routes | `server/src/routes/admin.ts` (`/api/admin/violations`) and `server/src/routes/faculty.ts` (`/api/faculty/violations`) | Intentional role-scoped, but response shapes duplicated |
| Duplicate anti-cheating policy reads | `getAssessmentThresholds()` + `getHodAntiCheatingPolicy()` in `assessmentPolicy.service.ts` | Both read `PlatformSettings`; consolidated partially |
| Duplicate compiler providers | `e2b.provider.ts`, `judge0.provider.ts`, `docker.provider.ts` | Intentional provider routing, but `docker.provider` references Cloudflare/localhost tunnels that must not be reintroduced |
| CYNEX / CodeArena branding | `README.md`, root `package.json`, client UI text | Inconsistent with RGMCSE Compiler branding requirement |

---

## 3. Bugs Identified

See `BUG_TRACKER.md` for full list. Summary of critical bugs:

| # | Bug | Severity | Module | Root cause |
|---|-----|----------|--------|------------|
| B-01 | "Problem Not Found" on Run for Question-only records | Critical | Compiler | `runCodeHandler` only queried `prisma.problem` |
| B-02 | Forced fullscreen / auto-maximized workspace | Critical | Client (`CompilerWorkspacePage.tsx`) | `fullscreen` state + Expand/Restore button |
| B-03 | Anti-cheating policy mismatch (Admin 3 vs Student 1) | Critical | Policy | Hardcoded frontend defaults `min=2, max=5`; backend clamped 1–5 not locked |
| B-04 | Batch input modal required before Run in interactive mode | High | Client | `batchStdin` modal blocks Run when `interactiveSupported` false |
| B-05 | Incorrect exit code 0 after failed execution | High | Server | Provider fallback masks real exit codes |
| B-06 | Practice events misclassified as Lab | High | Reports | `subjectCode` fallback logic in AdminViolations |
| B-07 | Duplicate `undefined` node_modules junctions | High | Filesystem | Windows junctions at project root |
| B-08 | No E2B_API_KEY → interactive compiler returns 503 | High | Server/Client | `E2B_API_KEY` not configured in env |
| B-09 | Stale frontend assets on Railway | Medium | Deploy | No cache-busting / asset versioning |
| B-10 | Missing indexes on frequently queried fields | Medium | Database | Some query-heavy fields lack indexes |

---

## 4. Working Functionality (to preserve)

- Auth: student DOB login, faculty login, admin login, JWT access/refresh, profile completion
- Portal: student/faculty/HOD dashboards, allocations, lab records, feedback, schedules
- Compiler: E2B interactive PTY, Judge0 batch fallback, run/submit, Socket.IO streaming, exit codes
- Anti-cheating: violation recording, review (approve/deny), 24h suspension, Socket.IO broadcast
- Reports: PDF (pdfkit), XLSX/CSV export, lab record PDFs with QR + checksum
- LeetCode: profile link/sync, leaderboard tabs, BullMQ sync jobs
- Discussions: topics, answers, comments, votes, bookmarks
- Tests: vitest health + portal tests (12 pass)

---

## 5. Missing / Incomplete Features (per master prompt)

| Feature | Status |
|---------|--------|
| AI Smart Viva | NOT implemented |
| Digital Lab Records | Partially (LaboratoryRecord model + PDF generation exists; full lifecycle DRAFT→LOCKED not complete) |
| Student-Led Contests | Partially (Contest model + routes exist; proposal flow + student-led org not complete) |
| 1v1 Coding Battles | Partially (models + socket rooms exist; matchmaking, rating, battle workspace not complete) |
| Professional report formatting | Partially (PDFKit exists; needs standardized header, page numbers, signature areas) |
| Load testing | NOT performed |
| Production deploy verification | BLOCKED (no Railway credentials) |

---

## 6. Security Observations

- JWT in cookies + Authorization header; secrets not in repo (`.env` gitignored)
- `ensureNotSuspended` middleware exists but not applied to all compiler routes consistently
- `e2b.provider.ts` stores `E2B_API_KEY` server-side only (good)
- Socket.IO authenticates every connection via JWT
- No CSRF protection (cookie-based auth — consideration needed)
- `DOB_PEPPER` used for DOB hashing
- Rate limiting via `express-rate-limit`
- Circuit breakers for compiler provider
- **Gap:** No dependency vulnerability scan configured; no CSRF tokens; DOB used as initial credential with rate limiting needed

---

## 7. Performance Observations

- Pagination (`page`/`limit`) on most list endpoints
- Selective column selects in some queries
- Prisma connection pooling
- Redis cache degradation to in-memory fallback
- BullMQ bounded concurrency
- Frontend: route-level lazy loading (`lazyWithRetry`), Monaco loaded on demand
- **Gap:** No explicit N+1 query analysis; some queries may fetch more columns than needed; no query plan analysis

---

## 8. Railway Deployment

- `railway.json`: RAILPACK builder, build `npm run db:generate && npm run build`, start `npm run start:server`
- Healthcheck: `/health` (60s timeout)
- Backend listens on `process.env.PORT || 5000`
- Frontend served from `client/dist` by backend (single-origin deploy)
- Socket.IO with optional Redis adapter
- **Gap:** No separate compiler worker service; production `E2B_API_KEY` not set

---

## 9. Test Suite

- `tests/health.test.ts` — 1 test (pass)
- `tests/portal.test.ts` — 11 tests (pass) — auth guards, API health
- `tests/db.integration.test.ts` — 1 test (1 skipped)
- Total: 12 passed, 1 skipped
- No Playwright E2E tests actually run (config exists in `e2e/`)

---
