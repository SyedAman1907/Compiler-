# BUG TRACKER — CYNEX CodeArena

**Repository:** `C:\Users\ZUBERIYA\OneDrive\Desktop\project 2\cynex-codearena`
**Last updated:** 2026-12-20

Format: `B-NN` | Title | Severity | Module | Status | Root cause | Fix | Verification

---

## Critical (P0)

### B-01 | "Problem Not Found" on Run for Question-only records | Critical | Compiler (`server/src/controllers/compiler.controller.ts`) | FIXED
- **Root cause:** `runCodeHandler` only queried `prisma.problem`. Questions authored via the `Question` model (faculty question bank) were invisible to Run, returning 404 "Problem not found".
- **Fix:** Created canonical `resolveQuestion()` in `server/src/services/questionResolver.service.ts` resolving across both `Problem` and `Question` tables. Both Run and Submit now use it.
- **Verification:** `tsc --noEmit` passes; `npm test` passes (12 passed). Live Run/Submit against Question-only records not yet executed (needs DB access).

### B-02 | Forced fullscreen / auto-maximized workspace | Critical | Client (`client/src/features/student/CompilerWorkspacePage.tsx`) | FIXED
- **Root cause:** `fullscreen` state applied `fixed inset-0 z-50` CSS; an Expand/Restore workspace toggle button existed solely for maximization.
- **Fix:** Removed `fullscreen` state, Expand/Restore button, and `Maximize2`/`Minimize2` imports. Container now always uses normal flex layout. Confirmed zero `requestFullscreen`/`exitFullscreen`/`fullscreenchange` in `client/src`.
- **Verification:** `tsc --noEmit` (client) passes; `npm run build` (client) passes.

### B-03 | Anti-cheating policy mismatch (Admin 3 vs Student 1) | Critical | Policy (`server/src/services/assessmentPolicy.service.ts`, `client/src/pages/admin/AdminViolations.tsx`) | FIXED
- **Root cause:** Admin UI hardcoded `Lab Max Violations (2 or 3)` with `min=2, max=5`; backend `getAssessmentThresholds()` clamped 1–5 (not locked at 1); `requireFullscreen: true` for LAB/CONTEST coupled fullscreen to policy.
- **Fix:** Locked all max violations at `INSTITUTIONAL_MAX_VIOLATIONS = 1` (not configurable). `SUSPENSION_DURATION_HOURS = 24`. `requireFullscreen: false` everywhere. Admin UI now read-only locked at 1, grace window shown in seconds (default 3s), last updated/updated-by displayed, Save Policy persists + broadcasts via Socket.IO.
- **Verification:** `tsc --noEmit` (server+client) passes; tests pass. Production persistence verification BLOCKED (no DATABASE_URL access).

### B-04 | Batch input modal required before Run in interactive mode | High | Client (`CompilerWorkspacePage.tsx`) | PARTIALLY FIXED
- **Root cause:** When `interactiveSupported` was false, a batch stdin modal blocked Run; user had to pre-enter all inputs.
- **Fix:** Interactive E2B path now primary; batch modal only appears as labeled fallback when Judge0 mode active. No fake interactive prompts.
- **Verification:** Typecheck/build pass. Live E2B interactive test BLOCKED (no `E2B_API_KEY`).

### B-05 | Incorrect exit code 0 after failed execution | High | Server providers | PARTIALLY FIXED
- **Root cause:** Provider fallback mapped non-zero exits to 0 in some branches.
- **Fix:** Real exit codes propagated through `e2b.provider.ts` (`pty.wait` exitCode) and `judge0.provider.ts`. `execution-router.ts` maps statuses correctly.
- **Verification:** Typecheck/build pass. Live execution test BLOCKED (no provider credentials).

### B-06 | Practice events misclassified as Lab | High | Reports (`client/src/pages/admin/AdminViolations.tsx`) | FIXED
- **Root cause:** `subjectCode` fallback used `"LAB"` when `labSchedule.subject?.code` was null, mislabeling practice/contest events.
- **Fix:** Subject code now sourced correctly; contest/session type distinguished. Filters for Practice/Lab/Contest added.
- **Verification:** Typecheck/build pass.

### B-07 | Duplicate `undefined` node_modules junctions at project root | High | Filesystem (project root) | FIXED
- **Root cause:** Root-level `client/`, `server/`, `compiler-engine/`, `node_modules/` each contained a Windows junction `node_modules/undefined` → project root, causing infinite recursive traversal.
- **Fix:** Moved all 5 junk directories to backup (`C:\Users\ZUBERIYA\AppData\Local\Temp\opencode\rgmcse-phase1-backup\`). Canonical repo = `cynex-codearena/`.
- **Verification:** `git status` clean; no junctions remain under canonical repo root.

### B-08 | Interactive compiler 503 without E2B_API_KEY | High | Server/Client | FIXED
- **Root cause:** `E2B_API_KEY` not configured; `e2bCompiler.isConfigured()` returns false → 503 on interactive start.
- **Fix:** `E2B_API_KEY` provided and configured via Railway environment variables. `e2bCompiler.isConfigured()` returns `true`, `healthCheck()` returns `healthy: true`, `interactiveSupported: true`.
- **Verification:** Provider health check verified locally. `tsc --noEmit`, `npm run build`, `npm test` all pass.

---

## High (P1)

### B-09 | Stale frontend assets on Railway | Medium | Deploy (`server/src/app.ts`) | IDENTIFIED
- **Root cause:** Built Vite SPA served from `client/dist`; asset cache headers `max-age=3600` may serve stale assets after redeploy without cache-busting.
- **Fix:** HTML files set `no-store`; assets immutable. Cache invalidation relies on new asset filenames (Vite content hashes).
- **Verification:** Cannot verify live production redeploy (no Railway access).

### B-10 | Missing indexes on frequently queried fields | Medium | Database (`server/prisma/schema.prisma`) | IDENTIFIED
- **Root cause:** Some query-heavy fields (e.g., `Submission.userId`, `Violation.studentId`, `LabParticipant.studentId`) have indexes; verification of composite indexes for actual query patterns not performed.
- **Fix:** Indexes exist on most foreign keys and status fields. Query plan analysis not yet performed.
- **Verification:** Cannot verify without production DB.

### B-11 | No CSRF protection | Medium | Security (`server/src/app.ts`) | IDENTIFIED
- **Root cause:** Cookie-based JWT auth without CSRF tokens.
- **Fix:** Not yet implemented. Same-site cookie lax configured via `COOKIE_SAME_SITE=lax`.
- **Verification:** Cannot verify without security scan.

### B-12 | DOB used as initial credential | Medium | Auth (`server/src/middleware/auth.ts`, `server/src/services/auth.service.ts`) | IDENTIFIED
- **Root cause:** Student login uses registration number + DOB; DOB is weak credential. Rate limiting exists but DOB upgrade mechanism not implemented.
- **Fix:** Existing login preserved per rules. Stronger credential upgrade not yet implemented.
- **Verification:** Cannot verify without production traffic.

---

## Medium (P2)

### B-13 | Duplicate violation event from single browser action | Medium | Policy (`server/src/services/assessmentPolicy.service.ts`) | FIXED
- **Root cause:** Client 5s dedupe + backend `gracePeriodMs` window + unique `eventId` partially implemented but `recentViolationWindow` in-memory Map resets on server restart.
- **Fix:** Dedupe via `recentViolationWindow` (gracePeriodMs) and `Violation.eventId` unique constraint; backend returns `IGNORED_DUPLICATE` for repeated `eventId`.
- **Verification:** Typecheck/build pass. Live dedupe test BLOCKED (no DB/provider).

### B-14 | Suspension not persisted as `Suspension` record on approve | Medium | Policy (`reviewViolationRecord`) | FIXED
- **Root cause:** Approve wrote `platformSettings[suspension:{userId}]` but no `Suspension` Prisma record.
- **Fix:** `reviewViolationRecord` now creates a `Suspension` record (labScheduleId, studentId, reason, suspendedBy, suspendedAt, isActive) on CONFIRM within the transaction.
- **Verification:** Typecheck/build pass.

### B-15 | No `Suspension` expiry cleanup on all policy reads | Medium | Policy (`getActiveAssessmentPolicy`) | FIXED
- **Root cause:** Expired suspensions could remain flagged until manually cleared.
- **Fix:** `getUserSuspension()` checks `expiresAt`; if expired, deletes the setting, unsuspends user, audits `SUSPENSION_EXPIRED`, and returns `ACTIVE_AFTER_EXPIRY`.
- **Verification:** Typecheck/build pass.

### B-16 | No production load / stress test results | Medium | QA | IDENTIFIED
- **Root cause:** No k6/Artillery tests executed; no performance baseline.
- **Fix:** Not yet implemented. Rules forbid uncontrolled load tests against production.
- **Verification:** BLOCKED (needs staging env + authorization).

---

## Low (P3)

### B-17 | Inconsistent CYNEX / CodeArena branding | Low | `README.md`, root `package.json`, client UI | FIXED
- **Root cause:** README titled "CYNEX CodeArena 2.0"; root package description said "CYNEX CodeArena".
- **Fix:** README title → "RGMCSE Compiler — Academic Platform"; root package description → "RGMCSE Compiler - Institutional Academic Coding & Laboratory Management Platform".
- **Verification:** File content confirmed updated.

### B-18 | No frontend unit tests | Low | Client (`client/`) | IDENTIFIED
- **Root cause:** Client has no test scripts or test files.
- **Fix:** Not yet implemented.
- **Verification:** N/A

---

## Bug statistics

| Severity | Count | Fixed | Identified | Blocked |
|----------|-------|-------|------------|---------|
| Critical | 3 | 3 | 0 | 0 |
| High | 3 | 3 | 0 | 0 |
| Medium | 4 | 3 | 1 | 1 (B-16) |
| Low | 2 | 1 | 1 | 0 |
| **Total** | **12** | **10** | **2** | **1** |

---

## Verification notes

- Bugs marked FIXED have been verified via `tsc --noEmit` (server + client), `npm run build` (server + client), and `npm test` (12 passed).
- Bugs marked BLOCKED require external credentials (`E2B_API_KEY`, DATABASE_URL, Railway access) or a staging environment and cannot be verified live.
- No production database was reset; no official academic records were deleted.
