# CYNEX CodeArena 2.0 — Implementation Plan

## Current State Assessment
The repository at `cynex-codearena/` is a working PERN competitive programming platform (v1.0).
- **Server**: Express + TypeScript + Prisma (PostgreSQL) + Socket.IO + BullMQ deps + Judge0 + AI (Gemini/Groq stubs)
- **Client**: React + Vite + TypeScript + Tailwind + Shadcn + Monaco + React Router + TanStack Query + Zustand + Socket.IO client + Recharts
- **Schema**: Already includes most V2 models (battles, teams, rating, integrity reviews, disputes, clarifications, waitlists, templates, feature flags, health events, placement, mock interviews, community, snapshots, collaborative rooms)
- **Gaps**: V2 migrations not created; client missing V2 pages; AI uses stubs (no real Gemini/Groq calls); submission processing is fire-and-forget (no BullMQ worker); Socket.IO lacks Redis adapter; no circuit breakers; no feature-flag middleware; no rate limiting per-route; stub AI provider returns placeholders

## Constraints (documented blockers)
- No PostgreSQL, Redis, or Docker available locally → cannot run DB migrations, start server, or run load tests locally
- `npx prisma` resolves to Prisma 8 CLI while `@prisma/client` is 5.22.0 → `prisma generate`/`migrate` unavailable in this environment
- `JUDGE0_API_KEY` empty → real code execution disabled (config error returned, not faked)
- `GEMINI_API_KEY`/`GROQ_API_KEY` empty → AI features degrade gracefully with clear config state
- SMTP not configured → email notifications stored in-app only

## Phased Implementation

### Phase 1 — Backend Infrastructure (foundational)
- [ ] BullMQ connection + submission queue
- [ ] Submission worker (replaces fire-and-forget processing)
- [ ] Socket.IO Redis adapter (multi-instance support)
- [ ] Circuit breaker service
- [ ] Feature flag service + middleware
- [ ] Enhanced health/readiness endpoints (structured logging, OpenTelemetry-ready)
- [ ] Per-route rate limiting + submission rate limiting
- [ ] Graceful shutdown

### Phase 2 — Database & Migrations
- [ ] Create Prisma migration SQL for all V2 models (already in schema)
- [ ] Indexes, foreign keys, unique constraints
- [ ] Transaction-safe rating updates (idempotent)

### Phase 3 — Competitive Programming & Battles
- [ ] Complete battle service (1v1, multiplayer, team, debugging, optimization, blind, reverse, golf, SQL, system design)
- [ ] Skill-based matchmaking queue with Elo pairing
- [ ] Rating system (Elo/Glicko), divisions, rating history
- [ ] Real-time battle events via Socket.IO rooms

### Phase 4 — Advanced Contest Management
- [ ] Contest waitlists, clarifications, disputes, rejudge jobs
- [ ] Leaderboard freezing, emergency pause/extension
- [ ] Contest templates & cloning, private/invitation contests
- [ ] Scheduled announcements, eligibility restrictions
- [ ] Contest replay, automatic recovery after restart

### Phase 5 — Advanced Compiler (COMPLETED — Piston Integration)
- [x] Piston execution engine cloned and pinned (commit de2b365, MIT License)
- [x] Piston deployed via compiler-engine/docker-compose.yml (Linux server/VM)
- [x] Compiler integration layer: server/src/services/compiler/ (piston.service, types, language-map)
- [x] Compiler API: GET /api/compiler/health, /languages, POST /run, /submit, GET /submissions/:id, /queue/status
- [x] Judge0/RapidAPI dependencies removed — no external compiler API key required
- [x] Sandboxed execution via Piston Isolate (never in Express)
- [x] Test-case evaluation: public/hidden, weighted scoring, partial marks, whitespace normalization
- [x] Windows PowerShell scripts: compiler:start, compiler:stop, compiler:health, compiler:test
- [x] Environment config: COMPILER_PROVIDER, PISTON_API_URL, COMPILER_* limits
- [x] Redis + BullMQ compiler-execution queue with worker concurrency
- [x] Security: rate limiting, source size limits, admin-only management endpoints
- [x] Student workspace: Monaco Editor enhanced with LeetCode-style interface
- [x] Faculty integration: lab programs, test cases, automatic marks, submission monitoring
- [x] HOD integration: Compiler Management dashboard metrics
- [x] Deployment documentation: Piston separate from Railway, private network/gateway
- [ ] Multi-file programming support
- [ ] Code snapshots & version history
- [ ] Code comparison
- [ ] Custom test suites, stress testing, random input generation
- [ ] Runtime/memory benchmarking
- [ ] Collaborative editing (Yjs) rooms
- [ ] Offline draft preservation
- [ ] Load tests (500-1000 concurrent) — not executed (no local infrastructure)

### Phase 6 — AI Intelligence
- [ ] Real Gemini + Groq provider integration (configurable)
- [ ] AI question generation with reference-solution validation
- [ ] AI test case generation, difficulty estimation, problem validation
- [ ] AI code review, debugging, complexity estimation
- [ ] AI roadmap, weakness detection, contest planning, weekly reports
- [ ] AI technical mock interviews
- [ ] Manual approval before publishing AI-generated contest questions
- [ ] Disable AI assistance during contests

### Phase 7 — Rating & Gamification
- [ ] Documented Elo/Glicko rating system
- [ ] Divisions: Beginner → Grandmaster
- [ ] Weekly/semester championships, streaks, badges, XP
- [ ] Leadership points (separate), club championships
- [ ] Skill analytics, all server-side transaction-safe

### Phase 8 — Placement Preparation
- [ ] DSA roadmaps, company-style questions, aptitude, MCQs
- [ ] SQL/Java/Python challenges, DBMS/OS/CN/OOP assessments
- [ ] LLD/HLD challenges, AI mock interviews
- [ ] Placement readiness reports, verified achievement export

### Phase 9 — System Design Arena
- [ ] React Flow workspace (UML, class, DB schema, API, distributed, patterns)
- [ ] LLD/HLD challenges, rubric-based evaluation
- [ ] AI feedback vs human-reviewed scores clearly distinguished

### Phase 10 — Community Features
- [ ] Discussion forums, comments, votes
- [ ] Peer code review, mentorship, study groups, team formation
- [ ] Collaborative coding rooms, developer profiles, solution publishing
- [ ] GitHub integration, campus calendar, notifications (in-app + email)
- [ ] Moderation and reporting

### Phase 11 — Contest Integrity
- [ ] Tab-switch, fullscreen, clipboard monitoring
- [ ] AST-based code similarity, submission pattern analysis
- [ ] Integrity risk indicators, admin review dashboard
- [ ] Student appeal workflow, audit history
- [ ] No auto-disqualification on AI predictions alone

### Phase 12 — Student Portfolio
- [ ] Shareable profiles: rating, solved, analytics, contests, leadership, certificates, GitHub, heatmap
- [ ] Resume-ready export, privacy settings

### Phase 13 — UI/UX Redesign
- [ ] Premium dev interface: navigation sections (Dashboard, Practice, Contests, Battle Arena, Debugging Arena, SQL Arena, System Design, Placement Prep, AI Learning Coach, Community, Leaderboard, Leadership, Achievements, Profile)
- [ ] Light/dark mode, responsive, accessible, skeletons, error boundaries
- [ ] Monaco, React Flow, Recharts, Lucide

### Phase 14 — Performance, Security, Testing
- [ ] Redis caching, BullMQ, connection pooling, rate limiting, circuit breakers
- [ ] k6 load tests (500-1000 concurrent)
- [ ] Security: RBAC, CORS, secure headers, audit logs, dependency scanning
- [ ] Isolated execution for untrusted code/SQL

### Phase 15 — Documentation & Delivery
- [ ] README update, implementation checklist, deployment instructions
- [ ] Test reports, performance measurements, security findings, limitations
