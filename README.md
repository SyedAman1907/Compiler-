# RGMCSE Compiler

[![Node.js](https://img.shields.io/badge/Node.js-20%2B-064E3B?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-064E3B?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-064E3B?logo=react&logoColor=white)](https://react.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Prisma-064E3B?logo=postgresql&logoColor=white)](https://www.prisma.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-F58220.svg)](./LICENSE)

**RGMCSE Compiler** is an academic coding, interactive laboratory execution, competitive programming, and digital record management platform built for the Department of Computer Science and Engineering.

---

## Key Capabilities

### Student Portal
- **Interactive IDE & PTY Terminal**: Monaco Editor + xterm.js connected to E2B interactive sandboxes supporting `C`, `C++`, `Java 21`, `Python 3`, `Python ML`, and `JavaScript` with real-time `stdin`/`stdout`/`stderr`, `Stop`, `EOF`, and `Restart`.
- **My Laboratories & Digital Records**: Track assigned experiments, marks, attendance, and record completion (`>70%` eligibility) with **Preview Record**, **Download Lab Record PDF** (`REGNO_FULLNAME.pdf`), **View/Download Certificate** (A4 portrait classic university certificate with QR verification), and **Regenerate**.
- **Coding Battles & Contests**: Fullscreen `1v1`, `2v2`, `3v3`, and `4v4` team battles with shared `BTL-*` invitation codes, FCFS team allocation, Socket.IO live scoreboards, and 3-strike anti-cheating enforcement.
- **Unified Leaderboard & Profile**: Combined LeetCode, Contest, and Community rankings (`40/40/20` configurable weights), live LeetCode synchronization, and Student Question Contribution (`DRAFT → VALIDATED → PENDING_REVIEW → APPROVED → PUBLISHED`).

### Faculty Portal
- **Role-Scoped Academic Intelligence**: View only officially assigned students across subjects, sections, and groups.
- **Experiment-Wise Analytics & Student 360°**: Inspect per-experiment completion, first-attempt acceptance rates, code submissions, Students Needing Attention, academic support notes, and recipient-previewed in-app reminders.
- **Direct Question Publishing**: Technical validation via E2B and direct publication to practice, battles, contests, or laboratories.

### HOD / Admin Portal
- **Department-Wide Analytics & Faculty Drilldown**: Deduplicated student totals, interactive PostgreSQL-backed charts, and faculty-wise allocation management.
- **Central Question Bank & Review**: Approve, request changes, reject, or archive student-contributed questions with version and audit history.
- **Data Integrity Monitor & Lab Record Oversight**: Detect missing allocations, failed PDF jobs, unsynced LeetCode links, and unauthorized default questions with safe idempotent repair actions.

---

## System Architecture

```mermaid
flowchart LR
  UI["React + Vite + Monaco + xterm.js"] -->|REST + JWT + CSRF| API["Express + TypeScript API"]
  UI <-->|WebSocket| IO["Socket.IO"]
  API --> PG[("PostgreSQL + Prisma")]
  API --> RD[("Redis + BullMQ")]
  API --> E2B["E2B Interactive PTY Sandboxes"]
  API --> PDF["PDFKit + QRCode Generator"]
```

---

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, Radix UI, Monaco Editor, xterm.js, TanStack Query, Recharts |
| Backend | Node.js, Express, TypeScript, Prisma ORM, BullMQ, Socket.IO, Zod, Helmet |
| Execution & PDFs | E2B SDK (interactive PTY + batch evaluation), PDFKit, QRCode, ExcelJS, pdf-parse |
| Data & Infra | PostgreSQL, Redis, Railway |

---

## Local Setup & Installation

### Prerequisites
- Node.js `>= 20`
- PostgreSQL database
- Redis instance (optional for local dev; required for BullMQ workers in production)
- E2B API key (`E2B_API_KEY`) for sandbox code execution

### 1. Install Dependencies
```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 2. Configure Environment Variables
Copy `.env.example` to `server/.env` (never commit real `.env` files or credentials):
```bash
cp .env.example server/.env
```
Key variables:
- `DATABASE_URL` — PostgreSQL connection string
- `REDIS_URL` — Redis connection string
- `JWT_SECRET`, `JWT_REFRESH_SECRET`, `DOB_PEPPER` — authentication secrets
- `E2B_API_KEY` — E2B sandbox API key
- `CLIENT_URL`, `CORS_ORIGIN`, `PUBLIC_APP_URL` — frontend & public verification URL

### 3. Database Setup
```bash
npx prisma generate --schema=server/prisma/schema.prisma
npx prisma migrate deploy --schema=server/prisma/schema.prisma
```

### 4. Run Development Servers
```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API & Swagger Docs: `http://localhost:5000` (`/api-docs`)

---

## Testing & Verification

```bash
# TypeScript validation
npm run typecheck

# Backend unit & API contract tests (Vitest)
npm test --prefix server

# Production builds
npm run --prefix server build
npm run --prefix client build

# End-to-end Playwright suite
npx playwright test e2e/production.spec.ts --reporter=list
```

---

## Railway Deployment

The production application serves both the Express API and built Vite SPA from a single Railway service:
- Build command: `npm run build`
- Start command: `npm run start:server`
- Health endpoints: `/health`, `/ready`, `/api/version`

---

## Security & Privacy

- Academic records, student dates of birth, mobile numbers, private reference solutions, and hidden test cases are strictly access-controlled and never exposed on public endpoints.
- Public QR certificate verification (`/verify/certificate/:verificationId`) exposes only non-sensitive academic verification metadata and the canonical issued certificate snapshot.
- Please report security vulnerabilities privately to the repository maintainer rather than opening public issues.

---

## Contributing

1. Fork the repository and create a feature branch from `main`.
2. Ensure `npm run typecheck`, `npm test --prefix server`, and `npm run build` pass without regressions.
3. Never commit `.env` files, database dumps, student spreadsheets, or generated PDFs.
4. Open a pull request describing the change and verification performed.

---

## License & Acknowledgements

Licensed under the [MIT License](./LICENSE). See [THIRD_PARTY_NOTICES](./THIRD_PARTY_NOTICES) for third-party software, font, and institutional branding notices.
