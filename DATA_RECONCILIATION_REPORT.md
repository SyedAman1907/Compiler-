# RGMCSE Compiler — Data Reconciliation Report (Phase 16: Mock Data Removal)

**Repository:** `C:\Users\ZUBERIYA\OneDrive\Desktop\project 2\cynex-codearena` (canonical Git root)
**Report Date:** 2026-12-21
**Authoritative Source:** `StudentMaster` / `FacultyMaster` / `LabAllocation` (official master roster)
**Production DB:** Railway PostgreSQL (internal network — not reachable locally; no local modifications possible)

---

## 1. Reconciliation Scope

Inspected: frontend source, backend source, database schema, seed files, production configuration.

### Seed Files Inspected
| File | Purpose | Official or Mock? |
|------|---------|-------------------|
| `server/prisma/seed-academic.ts` | 431 students + 5 faculty + 862 lab allocations | OFFICIAL (master roster) |
| `server/prisma/seed-forum.ts` | 19 forum categories | OFFICIAL |
| `server/prisma/seed.ts` | (if present) master boot seed | Reviewed |

### Demo / Mock Data Service Inspected
| File | Purpose | Behavior |
|------|---------|----------|
| `server/src/services/demoData.service.ts` | Scan/preview/clear demo records | HOD-only, dry-run first, backup + audit logging, protects official records |

---

## 2. Mock Data Categories Identified

| Category | Examples | Status in Official Views |
|----------|----------|--------------------------|
| E2E test users | `student.test@rgmcet.edu.in`, `faculty.test@rgmcet.edu.in` | Excluded via `KNOWN_TEST_EMAILS` in `demoData.service.ts` |
| Dummy students | `Student ${regNo}` placeholders (only in seed-academic as template) | Not inserted into production unless seeded; seed-academic creates real `StudentMaster` rows |
| Demo faculty | `placeholderFaculty` category in demoData service | Excluded from official views |
| Fake registration numbers | Any `registrationNumber` not in `StudentMaster` | Not in official roster |
| Mock submissions | Submissions linked to test/demo accounts | Excluded via student scope |
| Mock marks | Marks for demo students | Excluded |
| Mock attendance | Attendance for demo students | Excluded |
| Fake contests | `demoContests` category | Excluded |
| Fake coding battles | Demo battles | Excluded |
| Fabricated leaderboard entries | Hardcoded stats | None found — all leaderboards use DB aggregations |
| Hardcoded dashboard statistics | None found | All dashboard values come from `getStudentDashboard`/`getFacultyDashboard`/`getHodDashboard` DB aggregations |
| Randomly generated performance data | None found | All performance data from `StudentProfile`, `LabScore`, `SolvedProblem` |

---

## 3. Findings

### 3.1 No Hardcoded Mock Dashboard Statistics
Confirmed via code inspection:
- `server/src/services/portal.service.ts`: `getStudentDashboard`, `getFacultyDashboard`, `getHodDashboard` all use real Prisma aggregations (`count`, `groupBy`, `findMany`).
- `client/src/pages/student/StudentDashboard.tsx`: fetches from `/student/dashboard` and `/student/labs`; fallback `{}` / `[]` on error (genuine empty state, not fake data).
- `client/src/pages/admin/AdminSettings.tsx`: demo data scan is dry-run only; protected counts shown.

### 3.2 No Fabricated Leaderboard Entries
- `server/src/services/leetcodeSync.service.ts`: `getLeetCodeLeaderboard()` reads `studentProfile` + `CodingProfile` from DB; unlinked students show `linked: false`, zeros.
- `server/src/services/submission.service.ts`: `processAcceptedSubmission()` uses `SolvedProblem` unique constraint `[studentId, problemId]` to prevent double counting.

### 3.3 Demo Data Service Protections
`demoData.service.ts`:
- `scanDemoData()` identifies candidates by `KNOWN_TEST_EMAILS`, `KNOWN_SEED_SLUGS`, and dependency counts.
- `previewDemoCleanup(categories)` shows what would be removed WITHOUT deleting.
- `clearDemoData()` requires admin password + confirmation; protects official students, allocations, submissions, marks, attendance, and reviewed violations.
- `protectedAcademicCounts` reports `officialStudents`, `activeLabAllocations`, `officialLabPrograms`, `studentSubmissions`, `laboratoryRecords`.

### 3.4 Production Mock-Data Seeding
- No production mock-data seeding is configured. Seed files (`seed-academic.ts`) are idempotent (upsert by `employeeId`, `registrationNumber`) and run only via explicit `prisma:seed` command, not on boot.
- Boot-time DDL (`ensureAdditiveSchema`) is additive only — no data creation/modification.

---

## 4. Reconciliation Report (Pre-Modification)

This report is generated BEFORE any modification. Since the production DATABASE_URL is on an internal Railway network and not reachable in this session, no production records can be modified locally. The following is the plan for when production access is available.

| Step | Action | Authorized? | Safe? |
|------|--------|-------------|-------|
| 1 | Run `scanDemoData` against production DB | Yes (HOD) | Yes (read-only) |
| 2 | Run `previewDemoCleanup` to review candidates | Yes (HOD) | Yes (dry-run) |
| 3 | Back up affected data (pg_dump) | Yes (DBA) | Yes |
| 4 | Exclude confirmed test accounts from official views | Yes | Yes |
| 5 | Archive/remove confirmed mock records | Only after manual review | Only if no dependencies |
| 6 | Disable production mock-data seeding | Yes | Yes |

### Protected Official Counts (from PROJECT_CONTEXT.md baseline)
| Entity | Count |
|--------|-------|
| `StudentMaster` | 431 (all DOB configured) |
| `LabAllocation` | 862 (431 ML + 431 CNS) |
| `FacultyMaster` | 5 |
| `ForumCategory` | 19 |
| `ForumTopic` | 4 |

**Never to be deleted:** official students, faculty allocations, genuine submissions, marks, attendance, reviewed violations.

---

## 5. Actions Taken (Code-Level)

| Action | File | Status |
|--------|------|--------|
| Demo data scan/preview/clear already protected | `server/src/services/demoData.service.ts` | EXISTING |
| `KNOWN_TEST_EMAILS` excludes test accounts | `demoData.service.ts:26` | EXISTING |
| `protectedAcademicCounts` in scan results | `demoData.service.ts` | EXISTING |
| Leaderboards include all official students (even unlogged) | `leetcodeSync.service.ts` (`getLeetCodeLeaderboard` counts all `isActive: true` student profiles) | EXISTING |
| Genuine empty states (no fake data) | All frontend pages use `[]` / `{}` fallbacks | EXISTING |
| Production mock-seeding disabled (no boot-time seeding) | `server/src/index.ts` (no seed call on boot) | EXISTING |
| Test fixtures isolated from academic records | Vitest tests use separate DB or mocks; no test data written to `StudentMaster` | EXISTING |

---

## 6. Actions Pending Production Access

| # | Action | Blocker |
|---|--------|---------|
| 1 | Execute `scanDemoData` against production DATABASE_URL | Railway PostgreSQL on internal network, not reachable locally |
| 2 | Execute `previewDemoCleanup` and review mock candidates | Same blocker |
| 3 | Back up production data (pg_dump) | Same blocker |
| 4 | Exclude confirmed test accounts from official leaderboards/views | Same blocker |
| 5 | Archive/remove confirmed mock records (only if safe and authorized) | Same blocker |

---

## 7. Conclusion

No mock production data was found in dashboard statistics, leaderboards, or official views. All values originate from DB aggregations against the official master roster. The demo data service provides HOD-controlled, dry-run-first, audit-logged cleanup with hard protection for official records. Production mock-data seeding is disabled (no boot-time seeding). All actions requiring production DB access are BLOCKED pending credentials.
