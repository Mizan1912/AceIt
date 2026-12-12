# How StudyOS works today (12 Dec 2026)

## 1. The simple picture

StudyOS is your exam command centre. It has two engines and one loop.

**Engine 1: Exam knowledge (works with zero uploads).**
StudyOS already knows IMU-CET: the syllabus (subject → chapter → topic), the
paper pattern by year, eligibility, official sources, and a question bank. Every
fact says where it came from and whether it is verified.

**Engine 2: Content finder.**
It searches the internet for IMU-CET papers, questions and notices, downloads
them politely, reads them (OCR for scans included), pulls out questions, spots
duplicates, matches each one to a syllabus topic and puts it in a review queue.
Approved questions join the bank. Exam Radar re-checks the official IMU pages
every 12 hours and tells you about new notices, dates and papers.

**The study loop (what you do every day):**

```
Today plan ─► Practise / Mock test ─► Results ─► Mistakes notebook
    ▲                                                   │
    │            Flashcards, notes, AI tutor ◄──────────┤
    │                                                   ▼
 Plan (weeks to exam) ◄── Progress + "what to focus on next" ◄── spaced revision (1-3-7 days)
```

1. **Today** tells you what to do: revise due mistakes, recall due flashcards,
   fix weak topics, start new ones, with a daily question target from your exam
   date (1 June 2027).
2. You **practise** a topic or take a **mock** (timed, real sections, negative
   marking from the pattern, autosave, mark-for-review).
3. Wrong or guessed answers go to the **Mistakes notebook**, which brings them back
   after 1, 3 and 7 days until you get them right three times.
4. **Progress** shows accuracy by subject/chapter, weak topics, mock scores and a
   ranked "what to focus on next" list with the reason for each topic.
5. The **Plan** spreads every unfinished topic over the weeks to exam day (last
   weeks for revision and mocks). You can move or skip topics; it keeps a history.
6. Helpers around the loop: **AI tutor** (4 modes), **Ask my PDF**, **Flashcards**,
   **topic notes**, **Library** of links, **Focus timer**, **Reminders**,
   **XP and weekly quests**, **Offline practice**, **Backup/restore**.

## 2. Screens and what each is for

| Menu | What you do there | PRD |
| --- | --- | --- |
| Today | Daily plan, exam countdown, focus timer, level and quests, Exam Radar | 8.2, 8.12, 8.14, 8.16 |
| My exam | Pattern by year, eligibility, sources, "not yet announced" states | 8.3 |
| Syllabus | Subject → chapter → topic; each topic page has practice, your record, notes, confidence, saved links, AI tutor link | 8.4 |
| Plan | Week-by-week plan, move/skip topics, why each is there, change history | 8.7 |
| Question bank | All questions with source class (official sample / third-party / AI-written), filters | 8.5 |
| Mistakes | Due revision, cause labels, notes, AI explanation, make a flashcard | 8.11 |
| Flashcards | Recall one card at a time; 1/3/7/14/30-day boxes | 8.11 |
| Progress | Coverage, accuracy, weekly trend, mock scores, weak topics, topic priority | 8.6, 8.17 |
| AI tutor | Concept teacher, exam coach, practice partner, revision mentor; English/Hinglish | 8.9 |
| More → Library | Saved links (web, video, Telegram post) with notes, topic, tags | 8.15 |
| More → Ask my PDF | Upload a PDF, find the right pages, AI answer with page numbers (after consent) | 8.10 |
| More → History | Past attempts and their scoring | 8.8 |
| More → Content | Content finder: sources, runs, review queue, coverage gaps, upload papers / paste links | U1-U11 |
| More → Offline | Practise saved questions with no connection; syncs back later | 17 |
| Setup | Profile and exam date, reminders, appearance (dark/plain), backup and restore | 8.1, 8.13 |

## 3. Technical picture

```
Phone / laptop browser (React app, installable PWA)
        │  /api/...
        ▼
Vite dev server :5173  ──proxy──►  Backend API :3001 (Node, Fastify, TypeScript)
                                      │
            ┌─────────────────────────┼───────────────────────────────┐
            ▼                         ▼                               ▼
   PostgreSQL :5433 (Docker)   SearXNG search :8080 (Docker)   AI provider (internet,
   exam data + your data       used by the content finder      only when a key is set)
            ▲
            │ loaded from
   packages/content/data/imu-cet/*.yaml  (syllabus, patterns, sources, versioned by year)
```

**Repository (monorepo, pnpm + Turborepo):**
- `apps/web` – React + Vite + TanStack Router/Query + Tailwind. One page per screen in `src/pages`.
- `backend` – Fastify API. One module per feature in `src/modules` (today, attempts, mistakes,
  planner, progress, insights, radar, tutor, ai-tutor, cards, library, reminders, xp, backup, ...).
  Content finder in `src/acquire` (search → fetch → extract/OCR → parse questions → dedupe →
  classify → topic-map → review). Database schema in `src/db/schema.ts`, migrations in `drizzle/`.
- `packages/content` – the exam data as YAML files, validated and loaded into the database.
- `packages/scoring` – the scoring engine (sections, marks, negative marking), pure and tested.
- `packages/shared` – labels and types used by both sides (provenance classes, statuses).

**Data, split as the PRD asks (13.2):**
- Shared exam data: exams, pattern versions, eligibility, syllabus versions, subjects/chapters/topics,
  questions (+ separate provenance table), sources.
- Content finder data: acq_sources, acq_runs, acq_events, acq_questions (review queue), acq_changes (radar).
- Your data (all in the backup file): users (+ preferences), topic_progress, test_attempts,
  attempt_questions, answer_attempts, student_mistakes, focus_sessions, study_docs, saved_links,
  plan_overrides, plan_history, topic_notes, flashcards.
- AI usage log: provider, model, task, result, sizes, time. No prompts or replies kept.

**Rules the code follows:** scoring and plans are plain rules (no AI); every question carries a
provenance class and verification status; AI text is always tagged "AI" and never stored as an answer
key or past-year question; answer keys are never guessed; core features work with AI off.

**Quality:** 73 automated backend tests, type checks and lint on every change; each screen checked at
phone (375 px) and desktop (1280 px) width.

## 4. Honest gaps against the PRD

| Item | State |
| --- | --- |
| AI gateway | Built as PRD 11.2: Groq → OpenRouter free → Gemini with automatic fallback, free-limit tracking, small models for short tasks, a cache, a data note per provider, and a test button in Setup. Needs your keys in .env. |
| Telegram bot (TEL-02/03) | Built: link with a one-time code, forward posts/links/notes/PDFs, confirm or reject in Library. Needs your bot token in .env. |
| Android (8 platforms) | Installable web app only. No APK yet. |
| Verified past-year questions | 0 in the bank, so past-paper frequency analytics show "not enough data". 635 questions wait for review. |
| Prayer times, voice/image AI, multi-user login | Not built (PRD marks them COULD / later phase). |
