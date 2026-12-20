# RGMCSE Compiler — Academic Platform

An institutional academic coding, laboratory management, and collaborative learning platform built for Rajeev Gandhi Memorial College of Engineering & Technology (RGMCET) — Department of Computer Science & Engineering.

---

## Implemented & Verified Features

- **Role-Based Authentication & Identity Management**
  - **Student DOB Login** (`POST /api/auth/student/dob-login`): Official registration number + Date of Birth authentication backed by PostgreSQL (`StudentMaster`, `StudentCredential`, Argon2/bcrypt + server pepper), canonical `YYYY-MM-DD` normalization, and mandatory profile completion. Public student signup is disabled.
  - **Faculty Login**: Login via authorized email or official Employee ID (`EMP1001`–`EMP1005`), linked to `FacultyMaster` and assigned laboratories/sections/groups.
  - **Admin / HOD Portal & Credential Management**: Administrator login, student credential Excel import (`YYYY-MM-DD` + Excel 1900/1904 serial handling), student session revocation & account suspension, and Faculty Credentials management (one-time temporary password generation, reset, activate/suspend, session revocation, reauthentication, and audit logging).
- **Server-Authorized 3-Mode Assessment Policy (`PRACTICE`, `LAB`, `CONTEST`)**
  - Centralized `assessmentPolicy.service.ts` enforces mode rules from the backend session and active schedules.
  - **Practice Mode**: Unrestricted learning (copy/paste, tab switching, AI Assistant, discussions, no violation tracking).
  - **Lab & Contest Modes**: AI Assistant and solution discussions disabled at backend (`403`) and UI levels, registration number watermark, session timer, clipboard/visibility monitoring, 3-second violation deduplication, and 3-strike policy (warning → final warning → session suspension with authorized reactivation).
- **Redesigned Compiler & Independent Docker Execution Engine**
  - Full-width standalone practice compiler (Monaco Editor, language selector, font size control, live compiler health badge with retry, collapsible AI Assistant panel), split-screen problem workspace, and focused restricted lab/contest workspace.
  - Independent **Docker Compiler Execution Engine** (`compiler-engine/` on port `4000`, Express + TypeScript + `dockerode`) using 6 hardened, non-root (`UID 10001`), network-isolated (`NetworkMode: "none"`), read-only rootfs (`ReadonlyRootfs: true`) runtime images:
    - `cynex-compiler-c` (`alpine:3.21` + `gcc musl-dev`, `252MB`)
    - `cynex-compiler-cpp` (`alpine:3.21` + `g++ musl-dev`, `340MB`)
    - `cynex-compiler-java` (`eclipse-temurin:21-jdk-jammy`, `675MB`)
    - `cynex-compiler-python` (`python:3.12-slim-bookworm`, `185MB`)
    - `cynex-compiler-javascript` (`node:22-alpine`, `239MB`)
    - `cynex-compiler-ml` (`python:3.12-slim-bookworm` + NumPy, Pandas, Scikit-learn, Matplotlib `Agg`, Seaborn, SciPy, Joblib, OpenPyXL + PNG graph extraction, `822MB`)
  - Bounded concurrency (`COMPILER_MAX_CONCURRENT_CONTAINERS=2`), `COMPILER_EXECUTION_ENABLED` kill switch (returns HTTP `503` when disabled), BullMQ + Redis queue integration, and guaranteed container cleanup.
- **HOD Compiler Infrastructure Monitor (`/admin/compiler-monitoring`)**
  - Live Docker Engine status, available runtime images, active containers, Redis BullMQ queue counts, execution metrics, and admin pause/resume kill switch.
- **AI Coding Assistant (`POST /api/ai/explain`)**
  - Powered by Gemini (`gemini-3.5-flash-lite` / `gemini-3.8-flash`) with Groq fallback, PII stripping, 15-minute response caching, and request deduplication.
- **Discussion Forum & Community Leaderboard**
  - Real-time/filtered discussions (`Latest`, `Top`, `Unanswered`, `Trending`, `Faculty Verified`) with race-safe `AbortController` filtering, verified author identities (name, registration number/faculty role, timestamp), upvotes, accepted answers, bookmarks, and community points.
- **Laboratory Completion Tracking & Automatic Lab Record PDFs**
  - Student-wise and laboratory-wise completion tracking (`LaboratoryRecord` Prisma model).
  - Asynchronous A4 portrait PDF generation via BullMQ + `pdfkit` + `qrcode` + SHA-256 document checksum + diagonal registration number watermark on every page, with Student preview/download, Faculty approval/bulk ZIP download, and HOD analytics dashboard.

## Pending / Environment-Dependent Items

- **Local Windows Docker Desktop**: Requires Administrator/UAC elevation to install Docker Desktop on Windows if not yet installed; once installed, run `npm run docker:build && npm run docker:start && npm run compiler:test`.
- **Production Compiler Execution Host**: Railway standard services do not expose a Docker daemon for child containers. Deploy `compiler-engine` on a Docker-capable Linux VPS by building directly from source (`scripts/install-docker-linux.sh` + `docker compose -f docker-compose.production.yml up -d --build`) with no external registry or third-party compiler API required, then point `COMPILER_ENGINE_URL` on Railway to that HTTPS host with `COMPILER_ENGINE_API_KEY`. (Optional GHCR publishing is available via the manual `publish-ghcr.yml` workflow.)

---

## Technology Stack

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, TanStack Query, Zustand, React Hook Form, Zod, Monaco Editor, Recharts
- **Backend**: Node.js, Express.js, TypeScript, Prisma ORM, PostgreSQL, Redis Cloud, BullMQ, Socket.IO, JWT, PDFKit, QRCode
- **Code Execution**: Railway Sandboxes (`railway` SDK) / Self-hosted Piston
- **AI**: Google Gemini API & Groq API

---

## Architecture Overview

```text
Student → Railway Frontend → Railway Backend → Cloudflare Tunnel (or localhost.run SSH Fallback) → Local Docker Compiler → Execution Result
```

```text
cynex-codearena/
├── client/                  # React + Vite + TypeScript frontend
│   └── src/
│       ├── components/      # Reusable UI, tables, skeletons, feedback, auth guards
│       ├── features/        # Role-based Student, Faculty, HOD & Compiler workspaces
│       ├── layouts/         # AppShell (collapsible sidebar, breadcrumbs, notifications)
│       ├── pages/           # Auth, Discussions, Profile, Shared pages
│       ├── services/        # Axios API client & Socket.IO helpers
│       └── stores/          # Zustand auth & UI state
├── server/                  # Modular Express + TypeScript backend
│   ├── prisma/              # Schema & PostgreSQL migrations
│   ├── src/
│   │   ├── config/          # Env, Redis, logger
│   │   ├── controllers/     # Auth, Portal, Compiler, Forum, AI, Contests, Problems
│   │   ├── middleware/      # JWT auth, role guards, rate limits, error handling
│   │   ├── routes/          # REST API routes
│   │   ├── services/        # Business logic, AssessmentPolicy, LabRecord PDF, AI, Compiler
│   │   ├── utils/           # Date & registration normalization
│   │   └── workers/         # BullMQ compiler & PDF workers
│   └── tests/               # Vitest API & security guard tests
├── railway.json             # Railway deployment configuration
└── .env.example             # Sanitized environment variable template
```

---

## Local Installation

### Prerequisites
- Node.js 22+
- PostgreSQL 15+
- Redis (local or Redis Cloud)

### Setup
1. **Clone & install dependencies**:
   ```bash
   git clone https://github.com/SyedAman1907/Compiler-.git
   cd Compiler-
   npm install
   npm install --prefix server
   npm install --prefix client
   ```
2. **Configure environment**:
   Copy `.env.example` to `server/.env` and fill in `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `DOB_PEPPER`, and optional `RAILWAY_TOKEN` / `GEMINI_API_KEY`.
3. **Run database migrations**:
   ```bash
   npx --prefix server prisma migrate deploy
   npx --prefix server prisma generate
   ```
4. **Start development servers**:
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:5000`
5. **Run tests & typechecks**:
   ```bash
   npm run typecheck
   npm test
   ```

---

## Railway Deployment

1. Create a Railway project with **PostgreSQL**, **Redis** (or connect Redis Cloud), **Backend/Worker**, and **Frontend** services.
2. Set all production environment variables from `.env.example` in the Railway service settings (including `RAILWAY_TOKEN`, `COMPILER_PROVIDER=railway`, `NODE_ENV=production`).
3. Ensure a persistent volume is mounted for generated laboratory record PDFs if storing files locally.
4. Build & start commands are defined in `railway.json` and `package.json` (`npm run build`, `npm run start`).
