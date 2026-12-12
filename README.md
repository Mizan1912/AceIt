# StudyOS (AceIt)

A local-first study app for competitive exams. The first exam is **IMU-CET**. It works with zero uploads: the exam facts, syllabus and a practice question bank ship with the app.

This repository holds **milestones 1 and 2** of the plan:

- **M1 Foundation:** monorepo, Postgres, versioned exam content with a validator, exam and syllabus screens where every fact shows its source and year.
- **M2 Study loop:** question bank with provenance labels, a deterministic scoring engine, topic practice, timed mock tests with autosave and review, a mistake notebook, attempt history and a dashboard.

Also built: the **content acquisition engine** (see below), a **Today** plan with spaced mistake revision (days 1, 3, 7), **Progress** charts and weak topics, **offline practice** (installable web app), **Exam Radar** notices on Today, and **Add an exam** (find the official site, read its syllabus PDF into an outline, create the exam). Also: a **focus timer** on Today (logs study minutes), a week-by-week **study plan** to exam day that updates as you progress, and **backup/restore** of all your data from the profile page.

**AI tutor and AI gateway (PRD 8.9, 11).** The AI tutor (4 modes), answer explanations and AI answers from your PDFs run through one gateway that uses free providers in the PRD's order: Groq, then OpenRouter free models, then Google Gemini. Put `GROQ_API_KEY`, `OPENROUTER_API_KEY` and `GEMINI_API_KEY` in `.env` (any or all) and restart. Setup → AI providers shows which are ready, resting at a free limit or waiting for you to accept their data note, and can test each one. When one hits its free limit the next one you allowed answers. When none can, the rest of StudyOS (practice, mocks, plan, PDF page search) keeps working. Everything AI writes is tagged **AI** and is never saved as an answer key or a fact.

**Your Telegram bot (PRD TEL-02/03).** Create a bot with @BotFather, put its token in `.env` as `TELEGRAM_BOT_TOKEN` and restart. Library → From Telegram shows a one-time code to link your account. Forward the bot a post, link, note or PDF and it waits there until you confirm it. The bot answers only your account and never joins or searches groups or channels.

## Run it

You need Node 22+, pnpm 10 and Docker.

```bash
cp .env.example .env
pnpm install
pnpm setup      # starts Postgres in Docker, runs migrations, loads the exam content
pnpm dev        # API on :3001, web app on http://localhost:5173
```

Other commands: `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm content:validate`, `pnpm build`. Backend tests need Postgres (`pnpm db:up`); set `TEST_DATABASE_URL` if you use a different database.

## Content engine (PRD v1.1)

StudyOS finds its own exam content on the web instead of waiting for uploads. It is exam-agnostic: each exam has a profile (`packages/content/data/<exam>/acquisition.yaml`) with the official site, seed pages, search queries and keywords.

```bash
pnpm acquire run                 # discover, fetch, read PDFs (OCR for scans), parse questions, label, de-duplicate, store
pnpm acquire add <url> [<url>]   # register pages you found yourself; the next run fetches them and follows their links
pnpm acquire import <file.pdf|url>   # a paper you downloaded yourself (use this for sign-in or bot-protected sites)
pnpm acquire radar               # check official pages for new or changed notices
pnpm acquire status              # counts, coverage gaps, recent failures
pnpm acquire profile --exam jee-main --name "JEE Main"   # draft a profile for a new exam
```

The same things are on the **Content** screen of the app (coverage, review queue, sources, Exam Radar, activity log). Exam Radar also runs by itself every 12 hours while the app is open (`STUDYOS_RADAR_HOURS`).

How it behaves:

- **Labels are never upgraded silently.** Official model papers are "Official model paper", third-party past papers are "Third-party PYQ (unverified)" or "Memory-based", and only a question seen on two or more independent sites becomes "Third-party PYQ (corroborated)". AI-written questions stay "AI-generated" and are never counted as past-year questions.
- **No invented answers.** A question with no answer in its source waits in the review queue until you set one.
- **Public pages only.** It respects robots.txt, waits between requests to one site, retries politely, and reports (does not bypass) logins, paywalls, CAPTCHAs and bot checks. Those pages show as "blocked" in the Sources tab; download the file yourself and use `pnpm acquire import`.
- **Everything is logged.** Each fetch, parse and failure is recorded with its reason, so "nothing found" always comes with what was tried. Snapshots of fetched files are kept in `storage/` (git-ignored, private).
- **Web search** needs a free key in `.env` (Brave Search or Google Programmable Search, or your own SearXNG). Search engines forbid scraping their result pages, so the engine does not.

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
