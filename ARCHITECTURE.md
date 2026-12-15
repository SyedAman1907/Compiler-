# CYNEX CodeArena 2.0 — Architecture Documentation

## 1. Overview
CYNEX CodeArena 2.0 is a modular monolith PERN-stack academic coding, laboratory assessment, and collaborative learning platform built for institutional college usage (RGMCET — Department of CSE).

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, TanStack Query, Zustand, React Hook Form + Zod, Monaco Editor, Recharts, Socket.IO Client.
- **Backend**: Node.js, Express.js, TypeScript, PostgreSQL + Prisma ORM, Redis Cloud + BullMQ, Socket.IO, Argon2id + JWT, ExcelJS, PDFKit.
- **Code Execution**: Self-hosted Piston engine (`PISTON_API_URL`, isolated sandbox; degrades gracefully with HTTP 503 and UI offline banner when unavailable).

## 2. Frontend Architecture (`client/src/`)
- `app/` & `App.tsx`: Single root `createBrowserRouter` with `React.lazy` route-based code splitting and `ProtectedRoute` role + profile-completion guards.
- `layouts/AppShell.tsx`: Flex-based responsive application shell (collapsible desktop sidebar, mobile slide-over drawer, dynamic breadcrumbs, notification bell, theme toggle, user menu, `ErrorBoundary`, `Suspense` with `PageSkeleton`).
- `components/`:
  - `ui/`: Design system primitives (`Button`, `Input`, `PasswordInput`, `DateInput`, `SearchField`, `ConfirmDialog`, `StatusBadge`, `Breadcrumb`, `Alert`, `Dialog`, `Tabs`, `Select`, `Progress`, `Skeleton`, etc.).
  - `tables/DataTable.tsx`: Reusable paginated table component.
  - `skeletons/Skeletons.tsx`: 14 dimension-matched skeleton loaders (`DashboardSkeleton`, `StatisticsCardSkeleton`, `TableSkeleton`, `LaboratorySkeleton`, `ProfileSkeleton`, `DiscussionFeedSkeleton`, `DiscussionDetailsSkeleton`, `LeaderboardSkeleton`, `CompilerSkeleton`, `ChartSkeleton`, `NotificationSkeleton`, `ReportSkeleton`, `FormSkeleton`, `PageSkeleton`).
  - `feedback/States.tsx`: `EmptyState`, `ErrorState`, `PermissionDeniedState`, `ServiceUnavailableState`.
- `features/`:
  - `student/`: `StudentDashboardPage`, `StudentLabsPage`, `PracticeProblemsPage`, `CompilerWorkspacePage`, `StudentContestsPage`, `StudentAttendancePage`, `StudentPerformancePage`.
  - `faculty/`: `FacultyDashboardPage`, `FacultyStudentsPage`, `FacultyReportsPage` + lab session, question bank, submission, attendance, marks, violation, and feedback pages.
  - `admin/`: `HodDashboardPage`, `HodStudentsPage`, `HodAllocationsPage`, `HodFacultyPage`, `HodReportsPage`, `HodAuditLogsPage` + credential import, live labs, contests, settings.
  - `shared/`: `NotificationsPage`, `AcademicLeaderboardPage`, `CommunityLeaderboardPage`, `MyDiscussionsPage`, `MyBookmarksPage`.
- `stores/`: `authStore.ts` (persisted user, JWT access token, student metadata) and `themeStore.tsx` (white mode default `#F7F6F3` / dark mode `#191715`).
- `services/api.ts`: Axios instance reading `useAuthStore.getState().token`, automatic token refresh (skipping `/auth/*` endpoints so inline login errors are preserved).

## 3. Backend Architecture (`server/src/`)
- `app.ts` & `index.ts`: Express + Socket.IO server with Helmet, compression, CORS, cookie-parser, rate limiting, health endpoints (`/health`, `/ready`, `/health/details`).
- `utils/dateNormalization.ts`: Canonical `YYYY-MM-DD` DOB normalization across Excel serial dates, `DD/MM/YYYY`, `DD-MM-YYYY`, `YYYY-MM-DD`, invalid/future date rejection, and ambiguous `MM/DD/YYYY` flagging.
- `services/auth.service.ts`:
  - Student DOB authentication (`/api/auth/student/dob-login`) using Argon2 + `DOB_PEPPER` with transparent legacy hash upgrade and real `profileCompleted` status.
  - Faculty & Admin/HOD authentication (`/api/auth/login`) supporting institutional email or `FacultyMaster.employeeId`.
  - Session management (`RefreshToken` rotation + HOD session revocation) and `AuditLog` recording.
- `services/credentialImport.service.ts`: Transactional, idempotent Excel/CSV DOB credential import matching `StudentMaster` without overwriting student-entered contact details.
- `services/portal.service.ts` & `routes/portal.ts`: Role-scoped dashboard, student/faculty/HOD queries, and real Excel (`.xlsx`) + PDF (`.pdf`) report generation.
- `services/forum.service.ts` & `controllers/forum.controller.ts`: Authenticated discussion forum with categories, upvotes, bookmarks, accepted answers, faculty verification, and `CommunityPointsLedger`.

## 4. Localhost Development Commands
- `npm run dev` — Starts both backend (`http://localhost:5000`) and frontend (`http://localhost:5173`).
- `npm run typecheck` — Typechecks server and client.
- `npm run build` — Builds server (`tsc`) and client (`vite build`).
- `npm test` — Runs Vitest + Supertest suite.
