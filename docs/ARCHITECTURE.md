# StudyOS architecture (as built, 12 Dec 2026)

A plain map of what exists: processes, packages, modules, tables, routes, pages,
jobs and data flows. For the product view see `docs/how-studyos-works.md`.

## 1. Processes

```
Browser (phone or laptop, installable PWA)
   │  http://<laptop>:5173
   ▼
Vite dev server :5173 (apps/web) ── /api proxy ──► Fastify API :3001 (backend, 127.0.0.1)
                                                      │
          ┌──────────────────────┬───────────────────┼─────────────────────┬──────────────────────┐
          ▼                      ▼                   ▼                     ▼                      ▼
 PostgreSQL :5433         SearXNG :8080        AI gateway (lib/ai.ts)  Telegram Bot API      Official exam sites
 (Docker, 127.0.0.1)      (Docker; search for  Groq → OpenRouter →     (long polling from    (Exam Radar and the
 db studyos (+_test)      the content finder)  Gemini, keys in .env    modules/telegram.ts)  content finder)
```

- `pnpm dev` (Turborepo) runs the web dev server and the API (`tsx watch`).
- `docker compose up -d` runs Postgres and SearXNG; both bind to 127.0.0.1 only.
- Started inside the API process (`backend/src/server.ts`):
  - Exam Radar every `STUDYOS_RADAR_HOURS` (default 12); off with 0.
  - Scheduled crawl every `STUDYOS_CRAWL_HOURS` (default off).
  - Telegram bot polling when `TELEGRAM_BOT_TOKEN` is set.

## 2. Repository

| Path | What |
| --- | --- |
| `apps/web` | React 19 + Vite + TanStack Router/Query + Tailwind 4. Pages in `src/pages`, shared pieces in `src/components`, API client and types in `src/lib/api.ts`, service worker `public/sw.js`. |
| `backend` | Fastify 5 API. `src/app.ts` registers modules; `src/server.ts` starts it and the jobs. |
| `backend/src/modules` | One file per feature (routes + logic), listed in section 4. |
| `backend/src/acquire` | Content finder pipeline (section 6). `cli.ts` runs it from the command line. |
| `backend/src/lib` | `ai.ts` AI gateway, `http.ts` errors/parsing, `user.ts` current profile, `dto.ts` shapes. |
| `backend/src/db` | `schema.ts` (Drizzle), client; migrations in `backend/drizzle/` (0000–0010). |
| `packages/content` | Exam data as YAML (`data/imu-cet/`): syllabus, pattern versions, eligibility, sources. Validated and loaded with `pnpm db:seed`. |
| `packages/scoring` | Pure scoring engine: sections, marks, negative marking, mock plans. |
| `packages/shared` | Labels and types shared by API and web: provenance classes, statuses, attempt kinds. |
| `docs/` | This file, product explanation, decisions. |

## 3. Database tables

**Shared exam knowledge** (seeded from YAML, versioned):
`exams`, `exam_pattern_versions`, `eligibility_facts`, `syllabus_versions`, `subjects`, `chapters`,
`topics`, `syllabus_entries` (orders topics within a syllabus version), `sources`, `questions`,
`question_provenance` (source, class, verification of every question).

**Content finder**:
- `acq_sources`: sites and documents found.
- `acq_runs`, `acq_events`: each run and its log.
- `acq_questions`: the review queue of extracted questions.
- `acq_changes`: Exam Radar changes on official pages.

**Learner data** (all included in Backup/Restore):
- `users`: the profile. `preferences` jsonb holds AI language and per-provider consent, reminders and notifications.
- Topics and practice: `topic_progress`, `test_attempts`, `attempt_questions` (frozen copy of each question as served), `answer_attempts`.
- Revision and planning: `student_mistakes`, `focus_sessions`, `plan_overrides`, `plan_history`.
- Own material: `study_docs` (PDF text), `saved_links`, `topic_notes`, `flashcards`.
- Telegram: `telegram_links` (the one linked chat), `telegram_items` (forwards waiting for confirmation).

**Operations**: `ai_usage` (provider, model, task, status, sizes, time; never prompt or reply text).

## 4. API modules and routes

| Module | Routes | Notes |
| --- | --- | --- |
| profile | `GET/PUT /api/profile`, `GET/PATCH /api/preferences`, `GET /api/exams` | Strict zod body; preferences deep-merge. |
| today | `GET /api/today` | Daily plan: due mistakes, due flashcards, weak topics, new topics, target from exam date. |
| dashboard | `GET /api/dashboard` | Home totals, in-progress attempts, last mock. |
| attempts | `POST /api/attempts/practice`, `POST /api/attempts/mock`, `GET /api/attempts`, `GET /api/attempts/:id`, `PUT /api/attempts/:id/answers/:questionId`, `POST /api/attempts/:id/submit` | Mock follows the latest pattern; autosave; scoring via `packages/scoring`. |
| bank | `GET /api/bank/questions` | Filters by subject, topic, provenance class. |
| mistakes | `GET /api/mistakes`, `PATCH /api/mistakes/:id`, `POST /api/mistakes/:id/retry` | 1-3-7 day revision; cause labels. |
| cards | `/api/topics/:id/notes`, `/api/cards` CRUD, `/api/cards/draft`, `/api/cards/:id/review`, `/api/cards/summary` | Leitner boxes 0/1/3/7/14/30 days. |
| planner | `GET /api/planner`, `POST /api/planner/move\|skip\|restore` | Rule-based weekly plan; overrides and change history. |
| progress | `GET /api/progress` | Coverage, accuracy by subject/chapter, weekly trend, weak topics. |
| insights | `GET /api/insights` | PRD 10.5 priority score with parts; verified-PYQ frequency only when sufficient. |
| focus | `GET/POST /api/focus` | Focus timer sessions. |
| reminders | `GET /api/reminders` | Due reminders for the browser to show; quiet hours. |
| xp | `GET /api/xp` | Levels and quests computed from records (no farming). |
| library | `/api/links` CRUD | Saved links with notes, topics, tags. |
| telegram | `GET /api/telegram`, `POST /api/telegram/items/:id/accept\|reject`, `POST /api/telegram/unlink` | Bot state, link code, inbox. |
| tutor | `GET /api/ai/status`, `POST /api/ai/explain`, `/api/docs` (list, upload, delete), `POST /api/docs/:id/ask` | PDF page search works without AI; AI answer needs consent. |
| ai-tutor | `GET /api/ai/modes`, `POST /api/ai/tutor`, `GET /api/ai/providers`, `POST /api/ai/providers/check`, `GET /api/ai/usage` | Grounded tutor with [exam data] tagging. |
| radar | `GET /api/radar`, `POST /api/radar/seen` | Exam Radar results. |
| acquisition | `/api/content/*` (overview, sources, run, events, candidates approve/reject, import file/link, changes, topics) | Content finder control and review queue. |
| newexam | `POST /api/exams/discover\|outline\|create` | Add another exam from an official outline. |
| offline | `GET /api/offline/pack` | Questions to practise with no connection. |
| backup | `GET /api/backup`, `POST /api/backup/restore` | JSON of all learner tables. |

Errors are `{ error: code, message }` with an HTTP status.

## 5. Web pages

| Path | Page |
| --- | --- |
| `/` | Today: plan, countdown, level and quests, focus timer, Exam Radar, totals |
| `/exam` | My exam: pattern by year, eligibility, sources |
| `/syllabus`, `/topic/$id` | Syllabus tree; topic page (summary, practice, record, notes, confidence, saved links, tutor link) |
| `/plan` | Weekly plan with move/skip and history |
| `/bank` | Question bank |
| `/attempt/$id` | Practice or mock in progress, then results |
| `/mistakes` | Mistakes notebook |
| `/cards` | Flashcards |
| `/progress` | Progress and "what to focus on next" |
| `/tutor` | AI tutor |
| `/library` | Saved links and From Telegram inbox |
| `/docs` | Ask my PDF |
| `/history` | Past attempts |
| `/content` | Content finder and review queue |
| `/offline` | Offline practice |
| `/exams/new` | Add another exam |
| `/setup` | Profile, reminders, AI providers, appearance, backup |

Theme (light/dark) and plain mode are kept in the browser (`localStorage`).

## 6. Main data flows

**Content finder** (`acquire/pipeline.ts`):
1. Search with SearXNG (`search.ts`).
2. Fetch politely: robots.txt, rate limit, cache (`http.ts`).
3. Extract text from HTML, PDF and scans with OCR (Tesseract) (`extract.ts`).
4. Parse questions and answer keys; a key is never guessed (`parse-questions.ts`).
5. Remove duplicates (`dedupe.ts`), classify provenance (`classify.ts`), map to topics (`topics.ts`, `exam-topics.ts`).
6. Put each question in `acq_questions` for review.
7. When approved, the question becomes a `questions` row plus its `question_provenance` row.

**Exam Radar** (`acquire/radar.ts`): fetch official pages, compare with the last copy, then record date, notice and paper changes in `acq_changes`. They are shown on Today.

**Practice and mocks**:
1. Pick questions (topic, or the pattern's sections).
2. Freeze copies in `attempt_questions`.
3. Answers autosave to `answer_attempts`.
4. On submit, `packages/scoring` scores the attempt, wrong or guessed answers go to `student_mistakes`, and `topic_progress` is updated.

**Planning**: syllabus order, topic progress and exam date give the weekly plan; `plan_overrides` and the history snapshots are applied on top. Today takes this week's items plus revision that is due.

**AI request** (`lib/ai.ts`):
1. The route builds a grounded prompt (exam data, topic, learner record).
2. Providers are filtered to those the learner allowed.
3. The first provider that isn't resting at a free limit gets the request; on a limit or error it moves to the next one, never retrying the same one.
4. The usage row is logged with sizes only. The reply is labelled AI.
- Short tasks use small models; identical requests are cached for 24 hours.

**Telegram** (`modules/telegram.ts`):
1. Bot polls `getUpdates`.
2. Only the linked private chat is accepted; groups are ignored.
3. A message becomes a `telegram_items` row with status pending.
4. The learner confirms in Library. A link or note becomes `saved_links`; a PDF is downloaded and becomes `study_docs`.

**Backup**: `GET /api/backup` dumps every learner table to JSON; restore replaces them in one transaction.

## 7. Configuration (`.env`, never committed)

`DATABASE_URL`, `TEST_DATABASE_URL`, `API_PORT`, `SEARXNG_URL`, `STUDYOS_RADAR_HOURS`, `STUDYOS_CRAWL_HOURS`,
`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY` (+ optional `*_MODEL`, `*_MODEL_SMALL`),
`TELEGRAM_BOT_TOKEN`. See `.env.example`.

## 8. Quality checks

- `backend`: `tsc`, `eslint`, `vitest` (76 tests against `studyos_test`; external services are stood in by local fake servers).
- `apps/web`: `tsc --noEmit`, `eslint`.
- UI checked with Playwright at 375 px and 1280 px for overflow and console errors.
