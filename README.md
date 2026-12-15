# CYNEX CodeArena

**Code. Compete. Lead. Excel.**

CYNEX CodeArena is a complete, production-ready competitive programming and student-led coding contest platform inspired by LeetCode, HackerRank, and Codeforces. Built with the PERN stack (PostgreSQL, Express, React, Node.js), it enables college students to practise coding, participate in contests, compete on real-time leaderboards, and independently organize contests after administrative approval.

**Organization:** CYNEX — Computer Science Youth Network for Excellence

## Features

- **Authentication:** Student registration with college credentials, email verification, forgot/reset password, JWT access + refresh token rotation, Argon2 password hashing, account suspension, rate limiting.
- **Roles:** Super Admin, Admin, Faculty, Contest Lead (contest-specific), Student — with strict server-side RBAC and object-level authorization.
- **Contest Lifecycle:** DRAFT → PENDING_APPROVAL → APPROVED → REGISTRATION_OPEN → UPCOMING → LIVE → COMPLETED → RESULTS_PUBLISHED, plus REJECTED/CANCELLED. Persistent scheduler with server startup recovery.
- **Multi-step Contest Creation Wizard:** Basic info, schedule, problems, rules, preview & approval.
- **Online Compiler (Piston):** Monaco Editor-based LeetCode-style compiler supporting C, C++, Java, Python, JavaScript, TypeScript, Go, Rust, C#, SQL. Secure asynchronous execution via **self-hosted Piston** in an Isolate sandbox — never executed in the Express backend. No external compiler API key required.
- **Problem Management:** Full CRUD, tags, test cases (public/hidden), starter code, reference solution, editorial.
- **Practice Arena:** Topic/difficulty filters, search, solved/unsolved filters, bookmarks, streaks, leaderboards.
- **Real-time Leaderboard:** Socket.IO live leaderboards (individual, section, year, club, weekly, monthly, semester).
- **Anti-cheating:** Tab-switch, window focus, fullscreen monitoring, integrity events, admin review dashboard (no webcam surveillance).
- **Student Leadership:** Apply to organize contests, leadership dashboard with points separate from competitive XP.
- **Gamification:** XP, streaks, badges, levels, achievements (idempotent awards).
- **Certificates:** PDF generation with CYNEX branding, unique certificate ID, QR verification, public verification page.
- **Admin Dashboard:** Stats, pending approvals, user/club/contest/problem/submission/certificate management, audit logs, settings.
- **Compiler Management (HOD):** Compiler online/offline status, installed languages, execution metrics, queue depth, worker status, lab-wise usage.
- **AI (Optional):** Gemini/Groq-powered problem generator, code reviewer, performance coach. Graceful degradation when keys unavailable.
- **Security:** Helmet, CORS, rate limiting, SQL injection prevention (Prisma), XSS protection, secure cookies, audit logging, isolated code execution.
- **Deployment:** Docker, Docker Compose, Railway-ready backend/frontend/PostgreSQL/Redis. Piston deployed separately on dedicated Linux.

## Tech Stack

**Frontend:** React.js, Vite, TypeScript, Tailwind CSS, Shadcn UI, Monaco Editor, React Router, TanStack Query, Zustand, Socket.IO Client, Recharts, Lucide React, Framer Motion.

**Backend:** Node.js, Express.js, TypeScript, REST APIs, Socket.IO, Zod, JWT, Swagger, BullMQ, Redis, Axios.

**Compiler Engine:** Piston (https://github.com/engineer-man/piston) — MIT License. Self-hosted in Docker with Isolate sandbox.

**Database:** PostgreSQL, Prisma ORM, migrations, transactions, indexing, soft deletes.

## Project Structure

```
cynex-codearena/
├── client/                 # React + Vite frontend
│   ├── src/
│   │   ├── components/ui/   # Shadcn UI components
│   │   ├── pages/           # All pages (auth, student, organizer, admin, public)
│   │   ├── services/        # API & socket services (incl. compiler.api.ts)
│   │   ├── stores/          # Zustand stores (auth, theme)
│   │   ├── layouts/         # Sidebar, MainLayout
│   │   └── lib/utils.ts
├── server/                  # Express + TypeScript backend
│   ├── src/
│   │   ├── controllers/     # Route controllers (incl. compiler.controller.ts)
│   │   ├── services/
│   │   │   ├── compiler/    # Piston integration layer (piston.service.ts, types.ts, language-map.ts)
│   │   │   └── ...          # Business logic (auth, contest, problem, submission, leaderboard, etc.)
│   │   ├── routes/          # Express routes (incl. compiler.ts)
│   │   ├── middleware/      # auth, RBAC, error, rate limit, request logger, adminAuth
│   │   ├── validators/      # Zod schemas (incl. compiler.validator.ts)
│   │   ├── queues/          # BullMQ connections (incl. compiler-connection.ts)
│   │   ├── workers/         # Background workers (incl. compiler.worker.ts)
│   │   ├── sockets/         # Socket.IO handler
│   │   ├── schedulers/      # Persistent contest scheduler
│   │   ├── config/env.ts    # Env validation (Zod)
│   │   └── index.ts         # Entry point
│   ├── prisma/
│   │   ├── schema.prisma    # Database schema
│   │   └── seed.ts          # Development seed
├── compiler-engine/         # Piston compiler execution engine (separate deployment)
│   ├── piston/              # Piston upstream source (pinned commit de2b365, MIT License)
│   ├── docker-compose.yml   # Piston deployment (Linux server/VM only)
│   ├── scripts/             # Windows PowerShell scripts (start, stop, health, test)
│   ├── configuration/       # Piston configuration (piston-config.json)
│   └── README.md            # Compiler engine setup & deployment guide
├── docker-compose.yml       # PostgreSQL, Redis, backend, frontend (NOT Piston)
├── .env.example             # Environment template
├── .env                     # Environment values (local, not committed)
├── package.json             # Workspace root (incl. compiler:* scripts)
└── README.md
```

## Prerequisites

- Node.js >= 20
- PostgreSQL database
- Redis (for BullMQ + caching)
- **Piston execution engine** (self-hosted on Linux — see compiler-engine/)
  - Docker + Docker Compose
  - cgroup v2 enabled
  - No external API key required
- Gemini or Groq API key (optional; AI features disabled without it)

## Compiler Engine (Piston)

Piston is the official open-source code execution engine from EngineerMan, licensed under MIT. It runs in a Docker container with Isolate sandboxing and provides:

- Secure execution of untrusted student code (Linux namespaces, cgroups, chroot)
- CPU, memory, process, file, and output limits
- Network disabled inside sandbox by default
- Automatic temp file cleanup after each execution
- Supported languages: C, C++, Java, Python, JavaScript, TypeScript, Go, Rust, C#, SQL (SQLite)

**Important:** Piston must be deployed on a dedicated Linux server or VM. It is NOT compatible with Railway (privileged container/cgroup requirements). On Windows development machines without Docker Desktop or WSL2, connect to a remote self-hosted Piston server via `PISTON_API_URL`.

See `compiler-engine/README.md` for complete compiler engine setup, configuration, and deployment instructions.

## Local Development

### 1. Clone & install

```bash
cd cynex-codearena
npm install
```

### 2. Environment

```bash
cp .env.example .env
# Edit .env with your DATABASE_URL, JWT secrets, and PISTON_API_URL
```

Required variables: `DATABASE_URL`, `JWT_ACCESS_SECRET` (32+ chars), `JWT_REFRESH_SECRET` (32+ chars).

### 3. Compiler Engine (Piston)

**Option A — Remote Piston server (recommended for Windows dev without Docker):**
Set `PISTON_API_URL` in `.env` to point at your remote Piston instance:
```
PISTON_API_URL=http://piston-server:2000/api/v2
```

**Option B — Local Piston (requires Docker Desktop or WSL2 on Windows):**
```bash
npm run compiler:start      # Start Piston via Docker Compose
npm run compiler:health     # Check Piston health & installed runtimes
npm run compiler:test       # Send test executions to verify Piston
```

Install language runtimes on the Piston server after startup:
```bash
cd compiler-engine/piston/cli
npm i
node cli/index.js ppman install cpp python java go rust csharp javascript typescript
```

### 4. Database

```bash
npm run db:generate   # Prisma generate
npm run db:migrate    # Prisma migrate dev
```

### 5. Run (development)

Terminal 1 — backend:
```bash
npm run dev:server
```

Terminal 2 — frontend:
```bash
npm run dev:client
```

Backend: `http://localhost:5000`
Frontend: `http://localhost:5173`
API docs: `http://localhost:5000/api-docs`

### 6. Seed (development only)

```bash
npm run db:seed
```

Creates a super admin (`admin@cynex.org`) and a sample student. Never run in production.

### 7. Docker (backend/frontend/PostgreSQL/Redis only)

Piston is NOT included in this docker-compose — it must be deployed separately on Linux.

```bash
docker compose up -d
```

### 8. Type check & lint

```bash
npm run typecheck   # server + client
```

## Available Scripts (root)

| Script | Description |
|--------|-------------|
| `npm run dev:server` | Start backend (tsx watch) |
| `npm run dev:client` | Start frontend (Vite) |
| `npm run dev` | Start both backend and frontend concurrently |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:migrate` | Run Prisma migrations |
| `npm run db:seed` | Run development seed |
| `npm run typecheck` | TypeScript check (server + client) |
| `npm run build:server` | Build backend |
| `npm run build:client` | Build frontend |
| `npm run build` | Build both |
| `npm run start:server` | Start built backend |
| `npm run start:client` | Preview built frontend |
| `npm run test` | Run server tests (Vitest) |
| `npm run lint` | Run ESLint (server) |
| `npm run compiler:start` | Start Piston compiler engine (Windows PowerShell) |
| `npm run compiler:stop` | Stop Piston compiler engine |
| `npm run compiler:health` | Check Piston health & installed runtimes |
| `npm run compiler:test` | Send test executions to verify Piston connectivity |
| `npm run worker` | Start backend worker process |

## Compiler API Endpoints

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| GET | `/api/compiler/health` | Piston connectivity & runtime status | Public |
| GET | `/api/compiler/languages` | List enabled programming languages | Authenticated |
| POST | `/api/compiler/run` | Execute code (dry run, no persistence) | Authenticated + rate limited |
| POST | `/api/compiler/submit` | Submit for evaluation against test cases | Authenticated + rate limited |
| GET | `/api/compiler/submissions/:id` | Get submission result with test details | Authenticated (owner/admin/faculty) |
| GET | `/api/compiler/queue/status` | Queue depth, workers, metrics | Admin only |

## Security

- Student code is NEVER executed inside the Express/Node.js process.
- All execution happens in Piston's Isolate sandbox inside a Docker container.
- Network access is disabled inside the sandbox by default.
- CPU, memory, process, file, and output limits enforced via Piston API.
- Database credentials, Redis credentials, and JWT secrets are never exposed to student programs.
- Compiler management endpoints are not exposed to the public internet.
- JWT access (15m) + refresh (7d) token rotation in HttpOnly cookies.
- Argon2 password hashing.
- Helmet secure headers, strict CORS, rate limiting.
- Audit logs for admin actions (actor, action, resource, timestamp).
- Secrets never committed; validated at startup.

## Deployment

### Railway (Backend, Frontend, PostgreSQL, Redis)

Deploy `cynex-backend`, `cynex-frontend`, `postgres`, and `redis` as separate services on Railway. Set environment variables from `.env.example`. **Do not deploy Piston on Railway** — it requires privileged containers and cgroup v2 which Railway does not support.

### Piston (Separate Linux Server/VM)

Deploy Piston on a dedicated Linux host:
1. Provision Linux with Docker + Docker Compose + cgroup v2 enabled.
2. Copy `compiler-engine/` to the host.
3. Start Piston: `docker-compose -f compiler-engine/docker-compose.yml up -d`
4. Install language runtimes via Piston CLI.
5. Bind port 2000 to the private network only. Use an authenticated gateway (nginx + API key or mTLS) if external access is needed.
6. Set `PISTON_API_URL` in the CYNEX backend to point at the Piston server.

### Consolidated (single server)

Use `docker-compose.yml` to run PostgreSQL, Redis, backend, and frontend on one host. Piston runs on a separate host.

## Testing

```bash
# Server tests (Vitest + Supertest)
cd server && npm test

# Compiler connectivity test (requires Piston running)
npm run compiler:test

# Load testing with k6 (documented in tests/)
```

## Remaining Blockers

| Blocker | Status | Details |
|---------|--------|---------|
| Piston infrastructure | ⚠️ Requires Linux server | Piston must be deployed on dedicated Linux with Docker + cgroup v2. Not available on this Windows dev machine (no Docker Desktop, no WSL2). Connect to remote Piston via `PISTON_API_URL`. |
| PostgreSQL / Redis | ⚠️ Not available locally | Cannot run DB migrations, start server, or run load tests locally. |
| Prisma CLI version mismatch | ⚠️ Prisma 8 CLI vs @prisma/client 5.22.0 | `prisma generate`/`migrate` unavailable in this environment. |
| Load tests | ⚠️ Not executed | 500-1000 concurrent student load tests require running infrastructure. |
| Real execution tests | ⚠️ Not executed | Hello World tests for all languages require Piston to be running. |

## Licenses

- **CYNEX CodeArena:** MIT License
- **Piston:** MIT License (Copyright 2018-2021 Brian Seymour, Thomas Hobson, EMKC Contributors). See `compiler-engine/piston/license`.
- No paid compiler APIs or external dependencies are used. All code execution is self-hosted via Piston.
