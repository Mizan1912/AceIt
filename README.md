# StudyOS (AceIt)

A local-first study app for competitive exams. The first exam is **IMU-CET**. It works with zero uploads: the exam facts, syllabus and a practice question bank ship with the app.

This repository holds **milestones 1 and 2** of the plan:

- **M1 Foundation:** monorepo, Postgres, versioned exam content with a validator, exam and syllabus screens where every fact shows its source and year.
- **M2 Study loop:** question bank with provenance labels, a deterministic scoring engine, topic practice, timed mock tests with autosave and review, a mistake notebook, attempt history and a dashboard.

Not built yet: focus timer and planner, backup and export (M3), and everything with AI (M4 onwards). No feature needs AI or an upload.

## Run it

You need Node 22+, pnpm 10 and Docker.

```bash
cp .env.example .env
pnpm install
pnpm setup      # starts Postgres in Docker, runs migrations, loads the exam content
pnpm dev        # API on :3001, web app on http://localhost:5173
```

Other commands: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm content:validate`, `pnpm build`. Backend tests need Postgres (`pnpm db:up`); set `TEST_DATABASE_URL` if you use a different database.

## Layout

| Path               | What it is                                                                           |
| ------------------ | ------------------------------------------------------------------------------------ |
| `apps/web`         | React + Vite + Tailwind web app (responsive, so it works on a phone over your Wi-Fi) |
| `backend`          | Fastify API, Drizzle schema and migrations, seed script                              |
| `packages/content` | YAML exam content, its Zod schema, loader and validator                              |
| `packages/scoring` | Pure scoring engine and mock planner, no I/O                                         |
| `packages/shared`  | Labels and API types shared by backend and clients                                   |

## Rules the code follows

- **Exam rules are data, not prompts.** Scoring uses the marking rules of the recorded pattern version, in integer hundredths, so a stored attempt always re-scores to the same number.
- **Never copy last year forward.** A year without an announced pattern is stored as `not_yet_announced` with no sections, and mocks refuse it.
- **Provenance everywhere.** Each exam fact cites sources and carries a verification status and last-checked date. Each question carries a class (actual PYQ, official sample, third-party, AI-generated, user-created). AI-generated questions are never counted as past-year questions. Question source and licence data live in their own table.
- **Honest mocks.** The question bank is smaller than a real paper, so a mock is scaled down with a pro-rata time limit and labelled "scaled-down mock", never "full length".
- **User data is separate** from shared exam data, and every user-owned row has `user_id`.

## Content status: please read

The content under `packages/content/data/imu-cet` is a **first draft from secondary websites**. The official IMU site showed no bulletin when it was checked on 2026-12-11. Everything is marked `unverified` (or `disputed` where sources disagree) and the app shows that. The 72 practice questions were written by an AI model for this app, are labelled as such, and are `pending_review`: their answers need a human check before you rely on them. To improve content, edit the YAML, run `pnpm content:validate`, then `pnpm db:seed`.

## Decisions taken (change freely)

TypeScript monorepo (pnpm + Turborepo), React + Vite web first, Fastify modular monolith, Postgres 17 + Drizzle, no Redis or Python in the MVP, a single local profile with no password. Exam content lives in the repo so git history is the audit trail.
