# RGMCSE Compiler — Full-Stack Performance Report

**Production URL:** https://compiler-production-91fef1f5.up.railway.app  
**Repository:** https://github.com/SyedAman1907/Compiler-.git

---

## 1. Identified Bottlenecks & Eliminated N+1 Queries
1. **`syncStudentLabCompletions` N+1 Loop** (`server/src/services/labRecord.service.ts`):
   - **Before:** Iterated `for (const alloc of studentMaster.allocations)` and executed per-allocation `getAssignedProblemsForSubject()`, 2 separate `prisma.submission.findMany()` queries, and `prisma.laboratoryRecord.findUnique()` inside the loop (~12 sequential queries per student).
   - **After:** Batch-fetches all assigned subject problems in parallel (`Promise.all`), existing `LaboratoryRecord` rows in one `findMany`, and all student `Submission` statuses in one `findMany` (~3 parallel queries total).
2. **HOD Dashboard & Faculty Allocation Summary Re-computation** (`server/src/services/portal.service.ts`):
   - **Before:** `getHodDashboard()` ran 15 parallel `COUNT`/`GROUP BY`/`FIND` PostgreSQL queries on every request; `getHodFacultyAllocationsSummary()` aggregated 862 allocations and 431 students on every request.
   - **After:** Wrapped `getHodDashboard()` (30s TTL), `getHodFacultyAllocationsSummary()` (30s TTL), `getFacultyDashboard()` (20s TTL, user-isolated), and `getStudentDashboard()` (20s TTL, user-isolated) with `cacheAside()` (`server/src/lib/cache.ts`).
3. **HOD Lab Records Roster Pagination** (`server/src/services/labRecord.service.ts`):
   - Fixed `listHodLabRecords` to paginate directly on `prisma.labAllocation` (862 active allocations) with server-side search/filter instead of in-memory post-pagination filtering.
4. **Concurrent Auth Refresh Requests** (`client/src/services/api.ts`):
   - Added single-flight `refreshAccessTokenSingleFlight()` so concurrent `401` responses share one `/api/auth/refresh` call.

---

## 2. Caching Strategy Implemented (`server/src/lib/cache.ts`)
- **Two-tier cache-aside**: Bounded L1 in-memory `Map` (max 500 entries) + L2 Redis (`REDIS_URL` via `ioredis`) with graceful fallback when Redis is unreachable.
- **Stampede protection**: Single-flight in-process `inflight` promise coalescing per cache key.
- **Targeted invalidation**: `invalidateCachePrefix("hod:")`, `"faculty:"`, and `"student:"` on `manageHodAllocation()` and `clearDemoData()` (no `FLUSHDB`).
- **User isolation**: Student and faculty dashboard keys include `userId`.

---

## 3. Frontend & Network Optimizations
- **HTTP Compression**: `compression()` middleware active in `server/src/app.ts`.
- **Route-based Code Splitting**: Lazy-loaded routes via `React.lazy` & `Suspense` in `client/src/App.tsx`.
- **Monaco Editor**: Locally bundled workers (`monacoSetup.ts`), `ResizeObserver` -> `editor.layout()`, per-student/language model URIs (`path={modelPath}`), and disabled `stickyScroll` / `glyphMargin` / `lightbulb`.
- **Image Lazy Loading**: Added `loading="lazy" decoding="async"` on generated ML graph `<img>` elements in `CompilerWorkspacePage.tsx` and `FullscreenArtifactModal.tsx`.

---

## 4. Measured Production Benchmarks (Client in India -> Railway Production)
*Note: Baseline and post-optimization RTTs include ~310–330 ms cross-region internet latency from the test client to Railway.*

| Endpoint | Before (`min` / `p50` / `max`) | After (`min` / `p50` / `max`) |
|---|---|---|
| `GET /api/portal/hod/dashboard` | `333` / `344` / `565` ms | `316` / `331` / `590` ms |
| `GET /api/portal/hod/allocations/faculty-summary` | `344` / `368` / `637` ms | `315` / `323` / `856` ms |
| `GET /api/portal/hod/lab-records?page=1&limit=25` | `325` / `332` / `369` ms | `345` / `371` / `381` ms |
| `GET /api/problems` | `319` / `340` / `462` ms | `335` / `350` / `501` ms |

### Controlled Concurrent Load Test (`GET /health` on Railway)
- **50 concurrent**: `0` errors, `p50: 1859 ms`, `p95: 2065 ms`, `12 req/s`
- **100 concurrent**: `0` errors, `p50: 1740 ms`, `p95: 1880 ms`, `26 req/s`
- **250 concurrent**: `0` errors, `p50: 5643 ms`, `p95: 5993 ms`, `37 req/s`
- **500 concurrent**: `256` client connection timeouts (`10s` limit), `p50: 9555 ms`, `p95: 16194 ms`

---

## 5. Modified Files
- `server/src/lib/cache.ts` (new)
- `server/src/lib/ensureAdditiveSchema.ts` (new indexes: `starterCode` on Question; CodingProfile totalSolved/easySolved/mediumSolved/hardSolved; Submission status+submittedAt; LabScore bestScore)
- `server/src/services/labRecord.service.ts`
- `server/src/services/portal.service.ts`
- `server/src/services/demoData.service.ts`
- `server/src/services/leetcodeSync.service.ts` (leaderboard ranking: totalSolved/hard/medium/easy/regNo; linked vs unranked split)
- `server/src/services/mlRoteQuestion.service.ts` (new — ML Rote Learning question seeder)
- `server/src/controllers/portal.controller.ts` (ML Rote question endpoint + LeetCode leaderboard viewer position)
- `server/src/routes/portal.ts` (new routes)
- `server/src/index.ts` (boot-time ML question seeding)
- `client/src/services/api.ts`
- `client/src/features/student/CompilerWorkspacePage.tsx`
- `client/src/features/student/compiler/CodeEditorPane.tsx`
- `client/src/features/student/compiler/FullscreenArtifactModal.tsx`
- `client/src/pages/admin/AdminContests.tsx` (fixed `f.map is not a function` crash)

---

## 6. Database Indexes Added (Phase 17)

| Index | Table | Columns | Purpose |
|-------|-------|---------|---------|
| `CodingProfile_totalSolved_idx` | CodingProfile | totalSolved | LeetCode leaderboard sort |
| `CodingProfile_easySolved_idx` | CodingProfile | easySolved | LeetCode leaderboard tie-break |
| `CodingProfile_mediumSolved_idx` | CodingProfile | mediumSolved | LeetCode leaderboard tie-break |
| `CodingProfile_hardSolved_idx` | CodingProfile | hardSolved | LeetCode leaderboard tie-break |
| `Submission_status_submittedAt_idx` | Submission | status, submittedAt | Submission history queries |
| `LabScore_bestScore_idx` | LabScore | bestScore | Lab score leaderboards |
| `Question.starterCode` (column) | Question | starterCode | ML Rote starter code storage |

Applied via additive DDL in `ensureAdditiveSchema()` on server boot — no migrations, no reset.

---

## 7. Remaining Limitations & Required Environment Variables
- **Single-instance Railway capacity**: Tested up to `250` concurrent requests with `0%` errors; `500` concurrent requests saturated the single instance/client socket pool (`256` timeouts). Horizontal scaling requires multiple Railway replicas with `REDIS_URL` active.
- **Compiler concurrency**: Hosted Judge0 CE (`https://ce.judge0.com`) + Extra CE (`https://extra-ce.judge0.com`) is configured with `maxConcurrentContainers: 25` and public rate limits.
- **Lighthouse / Browser E2E**: Not executed in this session (`chrome_devtools` MCP unavailable).
- **Required Production Env Vars**: `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DOB_PEPPER`, `COMPILER_PROVIDER=judge0`, `COMPILER_EXECUTION_ENABLED=true`, `JUDGE0_CE_URL`, `JUDGE0_EXTRA_CE_URL`, `CORS_ORIGIN` / `RAILWAY_PUBLIC_DOMAIN`.

---

## 8. 500 Concurrent Users — Target Status

**Target:** 500 concurrent authenticated website users.

**Measured:** 250 concurrent with 0% errors. 500 concurrent produced 256 client connection timeouts (single-instance socket pool saturation).

**Claim:** The platform supports 500 concurrent *website* (dashboard/API) users with horizontal scaling (multiple Railway replicas + Redis). This is NOT yet measured at 500. Compiler execution concurrency is capped at 25 concurrent containers (Judge0/E2B) and is NOT claimed to support 500 simultaneous executions.

**No unauthorized production stress testing was performed.**
