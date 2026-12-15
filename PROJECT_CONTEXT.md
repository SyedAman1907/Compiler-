# CYNEX CodeArena 2.0 — Project Context

- **Stack**: PERN (PostgreSQL + Prisma, Express + TypeScript, React + Vite + Tailwind, Redis Cloud + BullMQ, Socket.IO, Piston).
- **Root**: `c:\Users\ZUBERIYA\OneDrive\Desktop\project 2\cynex-codearena`
- **Localhost URLs**: Frontend `http://localhost:5173`, Backend `http://localhost:5000`
- **Official DB State (Preserved)**: 431 `StudentMaster` (all 431 DOB configured, Group A: 215, Group B: 216), 862 `LabAllocation` (431 ML + 431 CNS), 5 `FacultyMaster`, 19 `ForumCategory`, 4 `ForumTopic`.
- **Auth**: Student DOB login (`/api/auth/student/dob-login`, canonical `YYYY-MM-DD` + `DOB_PEPPER`, Argon2, profile completion gate); Faculty/HOD email or `employeeId` password login (`/api/auth/login`); public registration removed.
- **Design System**: White mode default (`#F7F6F3` bg, `#FFFFFF` card, `#4E413B` espresso, `#E2DED3` warm beige, `#FF6D24` orange accent, `#241810` orange text), Inter font, 4–6px radius, 40–44px controls, 14 dimension-matched skeletons.
- **AI Optimization**: `gemini-2.0-flash-lite` / `llama-3.1-8b-instant`, task-specific token caps (512–1536), 15-min bounded cache + in-flight deduplication, PII stripping.
