# StudyOS / AceIt: status against the PRD (v1.0 → v1.2)

Checked 12 December 2026 against the code on `main` (commit c34f0ed and later) and the live
database on the laptop. **Done** = built and working, with the evidence named. **Partly** = built,
but something the requirement asks for is missing. **Not started** = nothing built yet.
MUST / SHOULD / COULD is the PRD's own priority.

**Update, 23 December 2026.** Done since the table below was written (each checked in the code):
- PLAN-01, ONB-04, PLAN-11, PLAN-03: study minutes per weekday and weekend day are set on the Plan page, and the planner warns when the plan needs more hours than are left.
- RAD-06, RAD-07, RAD-08, DASH-04, NOT-02, NOT-10: exam dates (application, admit card, exam, result) keep the event date apart from the publication date; Radar proposes, you confirm, correct or withdraw; reminders show how sure the date is.
- NOT-05, NOT-06, NOT-07, NOT-08: prayer times with the method shown; the Android app gives real phone notifications, also with the app closed.
- LIB-01: Notes & files takes PDFs, Word files (.docx), text and photos of pages.
- AI-09, AI-10: photo (and camera scan) and voice in the AI tutor.
- Android extras: app lock (fingerprint, face or screen lock), Share → AceIt, a home-screen widget, a daily quick question answered from the notification, focus mode and a weekly phone-use report.
- Answers: an official answer key now marks its questions verified. Damaged copies can be fixed in the app (question text and choices). 188 damaged or unanswered questions were cleaned and put back in practice (104 with the printed answer, 84 answered by Claude and labelled unverified, both undoable).
Still Partly: AI-12 (AI-written questions not reviewed), LIB-11 (background sorter consent), EXAM-10 (publication date and maintainer not always filled), EXAM-09 (one exam in use). Data: papers 2021 and 2022 and official keys for 2024 to 2026 wait for upload.

## Summary

| Area | Done | Partly | Not started |
| --- | ---: | ---: | ---: |
| ONB onboarding (6) | 5 | 1 | 0 |
| DASH dashboard (8) | 7 | 1 | 0 |
| EXAM exam data (10) | 7 | 2 | 1 |
| SYL syllabus (9) | 8 | 1 | 0 |
| QST questions (13) | 12 | 1 | 0 |
| ANA analytics (8) | 8 | 0 | 0 |
| PLAN planner (12) | 7 | 3 | 2 |
| TEST tests (14) | 13 | 0 | 1 |
| AI tutor (15) | 12 | 1 | 2 |
| LIB library (12) | 8 | 4 | 0 |
| REV revision (9) | 9 | 0 | 0 |
| FOC focus (7) | 5 | 2 | 0 |
| NOT notifications (10) | 5 | 3 | 2 |
| RAD exam radar (10) | 6 | 3 | 1 |
| TEL Telegram (9) | 9 | 0 | 0 |
| GAME gamification (9) | 5 | 1 | 3 |
| PROG progress (8) | 7 | 1 | 0 |
| **v1.0 total (169)** | **133** | **24** | **12** |
| Main acceptance criteria 20.1 (12) | 12 | 0 | 0 |
| Content acquisition U10 (#9–18) | 9 | 1 | 0 |
| v1.2 acceptance V1.2-11 (12) | 11 | 1 | 0 |

**No MUST is Not started. Seven MUSTs are Partly:**
- PLAN-01: study time per day is not captured.
- EXAM-10: publication date and maintainer are not always filled.
- AI-12: AI answer keys are not reviewed yet.
- LIB-01: no images or Word documents in the library.
- LIB-11: consent covers the PDF tutor only.
- RAD-08: event date and publication date are not told apart.
- NOT-10: no confidence shown on exam reminders.

## Honest data gaps (these matter more than code)

| Gap | Now | Why it matters |
| --- | --- | --- |
| Verified actual past-year questions | **0 verified by an official key** (1 marked verified by you). 216 questions from papers you declared sit in the bank as "declared by you". | Exam intelligence runs on your declared papers. These are labelled as your word, not an official check. |
| Answer keys | 547 extracted questions have no answer in their source; 1,263 candidates wait in review | Questions without an answer key are never practised (QST-09). Your declared papers' questions still count in statistics. |
| Past papers covered | 2023 (1 question read), 2024, 2025, 2026 S1, 2026 S2. **2021 and 2022 missing.** | Patterns from 4 usable papers are a start, not strong evidence. |
| Syllabus topics with no questions | 33 of 140 topics | Shown in Exam intelligence → Details → gaps; a crawl can be started from there. |
| Unreadable source text | 126 maths questions unreadable, 137 OCR doubts, 62 lost underlines or blanks | They wait in review with the reason shown. The fix is a cleaner copy of the paper or a manual edit. |
| Topic mapping reviewed by a person | 0% reviewed; 35 AI suggestions waiting | Topic counts rely on keyword matching until you review them. |
| Web search API | No Brave or Google key; discovery uses seeds, sitemaps, links and the local SearXNG | Finds fewer new sites per run. |

---

## v1.0 requirements

### Onboarding (8.1)
| ID | Status | Evidence |
| --- | --- | --- |
| ONB-01 MUST | Done | Setup page creates the local profile (`/api/profile`). |
| ONB-02 MUST | Done | IMU-CET selectable; exam catalogue `/api/exams`. |
| ONB-03 MUST | Done | My exam shows the pattern and facts per year/version with a source. |
| ONB-04 SHOULD | Partly | Exam date and target are asked. Daily available study time is not captured (only a reminder time). |
| ONB-05 SHOULD | Done | Notifications are opt-in per category in Setup → Reminders. There are no location features to enable. |
| ONB-06 COULD | Done | Add another exam: `/exams/new` builds one from an official outline. |

### Dashboard (8.2)
| ID | Status | Evidence |
| --- | --- | --- |
| DASH-01 MUST | Done | Today page: daily plan and today's target. |
| DASH-02 MUST | Done | Continue studying links to the next topic or attempt. |
| DASH-03 MUST | Done | Practise, mock and focus timer on Today. |
| DASH-04 SHOULD | Partly | Exam countdown and Exam Radar notices show. Application deadlines show only when Radar finds them; there is no structured deadline list. |
| DASH-05 SHOULD | Done | Level, quests and recent accuracy shown compactly. |
| DASH-06 COULD | Done | Level and weekly quests panel (no character art). |
| DASH-07 MUST | Done | Streak and progress come only from records; empty states say "no data". |
| DASH-08 MUST | Done | Everything except the tutor works with AI off (tested). |

### Exam data (8.3)
| ID | Status | Evidence |
| --- | --- | --- |
| EXAM-01 MUST | Done | `exams` and `sources` tables from YAML; My exam lists the official links. |
| EXAM-02 MUST | Done | `exam_pattern_versions` with year, sections and marking. |
| EXAM-03 MUST | Done | `eligibility_facts` with source and year. |
| EXAM-04 MUST | Done | Each fact shows its verification state and date. |
| EXAM-05 MUST | Done | A year without an announced pattern shows "not yet announced". |
| EXAM-06 SHOULD | Done | Past papers → "How the papers changed": questions per subject per paper, with the change from the previous paper. |
| EXAM-07 SHOULD | Done | "Not yet officially announced" state. |
| EXAM-08 MUST | Done | Links to imu.edu.in sources. |
| EXAM-09 COULD | Not started | Only one exam is in real use. |
| EXAM-10 MUST | Partly | Capture and verification dates are stored. Publication date and maintainer are not always filled. |

### Syllabus (8.4)
| ID | Status | Evidence |
| --- | --- | --- |
| SYL-01 MUST | Done | Subject → chapter → topic tree (Syllabus page). |
| SYL-02 MUST | Done | `syllabus_versions` and `syllabus_entries` with effective dates. |
| SYL-03 SHOULD | Done | Prerequisite graph in the content YAML, used by the priority engine. |
| SYL-04 MUST | Done | Topic status: not started / learning / practising / revision due / mastered. |
| SYL-05 SHOULD | Done | Topic page: practice, your record, mistakes, notes, saved links. Past-paper questions per chapter on Exam intelligence. |
| SYL-06 SHOULD | Done | Confidence on the topic page (`topic_notes.confidence`). |
| SYL-07 MUST | Done | Official syllabus text marked apart from app summaries. |
| SYL-08 COULD | Done | Your own topics under any chapter (Syllabus), with notes and done ticks; kept apart from the official syllabus. |
| SYL-09 MUST | Done | Works with zero uploads. |

### Questions (8.5)
| ID | Status | Evidence |
| --- | --- | --- |
| QST-01 MUST | Done | Question text, options, answer when verified, explanation, topic, source. |
| QST-02 MUST | Done | Provenance class on every question, including the new "past paper (declared by you)". |
| QST-03 MUST | Done | Year/session, paper and source reference; occurrences table. |
| QST-04 MUST | Done | AI questions labelled "AI-written" and never counted as PYQ (test). |
| QST-05 SHOULD | Done | Attach a figure (photo, crop or paste) to a past-paper question; it shows in practice, mocks and the bank. |
| QST-06 SHOULD | Done | Question bank filters: subject, topic, source class, year, attempted. |
| QST-07 MUST | Done | Topic practice and "practise this chapter's past-paper questions". |
| QST-08 SHOULD | Done | Answer history, time per question, confidence, mistake cause. |
| QST-09 MUST | Done | No answer → "needs answer" and kept out of practice; the quality gate enforces it. |
| QST-10 MUST | Done | Source and rights metadata kept; papers are not redistributed. |
| QST-11 SHOULD | Done | Fingerprint and near-duplicate detection, duplicates merged with occurrences kept. |
| QST-12 COULD | Done | Practice sets by topic, chapter and past-paper chapter. |
| QST-13 MUST | Done | `question_provenance` and occurrences stored apart from question content. |

### Analytics (8.6)
| ID | Status | Evidence |
| --- | --- | --- |
| ANA-01 SHOULD | Done | Exam intelligence: frequency per chapter and topic (verified view; your declared papers labelled). |
| ANA-02 SHOULD | Done | Marks only when reliable; otherwise "unavailable" (fixture test). |
| ANA-03 SHOULD | Done | Year by year, with missing years shown as missing. |
| ANA-04 MUST | Done | "Past papers show what was asked before. They never predict…" on every view. |
| ANA-05 SHOULD | Done | "Study these first" combines past-paper frequency and your strength. |
| ANA-06 COULD | Done | Data label (insufficient / limited / adequate) with components. |
| ANA-07 MUST | Done | Default view excludes unverified and AI questions (tests). |
| ANA-08 SHOULD | Done | Tap a chapter to see each question with its year and paper. |

### Planner (8.7)
| ID | Status | Evidence |
| --- | --- | --- |
| PLAN-01 MUST | Done | Exam date plus weekday and weekend study minutes (Plan → Study time). |
| PLAN-02 MUST | Done | Weekly plan of topics, revision weeks and mocks; daily tasks on Today. |
| PLAN-03 SHOULD | Done | Uses coverage, prerequisites, time left and your study hours. |
| PLAN-04 SHOULD | Done | Skipped or finished topics re-spread over the remaining weeks. |
| PLAN-05 MUST | Done | Move, skip and restore topics. |
| PLAN-06 SHOULD | Done | Learning, revision and mock weeks, plus today's minutes per subject. |
| PLAN-07 SHOULD | Done | 1-3-7 mistakes and Leitner flashcards. |
| PLAN-08 MUST | Done | "Why this is here" on each plan item. |
| PLAN-09 MUST | Done | No score promises anywhere. |
| PLAN-10 COULD | Done | Two strategies: balanced, or past-paper weighted. |
| PLAN-11 SHOULD | Done | Hours needed vs hours available, with a warning when the plan does not fit. |
| PLAN-12 MUST | Done | `plan_history`, shown on the Plan page. |

### Tests (8.8)
| ID | Status | Evidence |
| --- | --- | --- |
| TEST-01 MUST | Done | Topic quiz, mixed practice, full mock. |
| TEST-02 MUST | Done | Timed mock, untimed practice. |
| TEST-03 MUST | Done | Sections and marking from the pattern version (`packages/scoring`). |
| TEST-04 MUST | Done | Negative marking only when the pattern says so (tests). |
| TEST-05 SHOULD | Done | Mark for review, question navigator, unanswered list. |
| TEST-06 MUST | Done | Autosave on every answer. |
| TEST-07 MUST | Done | Submit confirmation listing unanswered questions. |
| TEST-08 MUST | Done | Score stored with the pattern version used. |
| TEST-09 SHOULD | Done | Results with answer, explanation, topic and time. |
| TEST-10 SHOULD | Done | Wrong or guessed answers go to Mistakes. |
| TEST-11 COULD | Done | Exam-hall mode: mocks go full screen and count times you left it. |
| TEST-12 MUST | Done | Mocks are kept apart from historical papers. |
| TEST-13 MUST | Done | Offline practice pack; it syncs back later. |
| TEST-14 MUST | Done | Attempts frozen (`attempt_questions`), never rescored over. |

### AI tutor (8.9)
| ID | Status | Evidence |
| --- | --- | --- |
| AI-01 MUST | Done | Four modes on the AI tutor page. |
| AI-02 MUST | Done | Uses exam, topic and your record. |
| AI-03 SHOULD | Done | English / Hinglish preference. |
| AI-04 SHOULD | Done | Step-by-step explanations for questions and mistakes. |
| AI-05 MUST | Done | Answers tag [exam data] vs general knowledge. |
| AI-06 MUST | Done | Ask my PDF answers with page numbers. |
| AI-07 MUST | Done | Says when no source was found. |
| AI-08 SHOULD | Done | Ask about a topic, a question or a PDF. |
| AI-09 COULD | Done | Photo of a question in the tutor: read on this PC (text only) or sent to Gemini if you choose. |
| AI-10 COULD | Done | Speak your question (browser speech) and read replies aloud (on device). |
| AI-11 MUST | Done | Exam facts come from the stored data, never from the model. |
| AI-12 MUST | Partly | AI questions labelled; their answer keys stay "pending review" (72), and none have been reviewed yet. |
| AI-13 MUST | Done | Groq → OpenRouter → Gemini fallback; limit notice. |
| AI-14 MUST | Done | Keys only in the backend `.env`. |
| AI-15 MUST | Done | `ai_usage` logs provider, model and sizes, never prompt text. |

### Library (8.10)
| ID | Status | Evidence |
| --- | --- | --- |
| LIB-01 MUST | Done | PDF, Word (.docx), text and photos of pages in the personal library. |
| LIB-02 MUST | Done | Files stored locally, metadata in the database. |
| LIB-03 MUST | Done | Title, filename, type, date, hash, size. |
| LIB-04 SHOULD | Done | Tags and syllabus topics on every library file. |
| LIB-05 SHOULD | Done | Local PDF text extraction plus OCR for scanned pages. |
| LIB-06 SHOULD | Done | Pages split into parts of about 3,000 characters with page references. |
| LIB-07 MUST | Done | Original file and extracted text kept apart. |
| LIB-08 MUST | Done | Extraction failures shown; import notes explain them. |
| LIB-09 SHOULD | Done | Identical files are recognised by hash. |
| LIB-10 MUST | Done | Delete per document; full backup export; storage path explained. |
| LIB-11 MUST | Partly | Consent asked per provider before PDF text is sent; the content-finder AI classification uses public text without a separate ask. |
| LIB-12 MUST | Done | Nothing is used for training; stated in provider notes. |

### Revision (8.11)
| ID | Status | Evidence |
| --- | --- | --- |
| REV-01 to REV-09 | Done (9) | Mistakes notebook with cause labels, notes, 1-3-7 revision, retry, resolved / recurring, flashcards made from mistakes or notes with review before saving, mastery never from time alone, and due items feed Today and the priority engine. |

### Focus (8.12)
| ID | Status | Evidence |
| --- | --- | --- |
| FOC-01 MUST | Done | Configurable focus timer. |
| FOC-02 MUST | Done | Linked to a topic. |
| FOC-03 MUST | Done | Start, end, duration, completion and notes in `focus_sessions`. |
| FOC-04 SHOULD | Done | Break timer and a summary after each block (questions answered, right) with a note. |
| FOC-05 SHOULD | Done | Minutes today, in total, and a weekly chart for 8 weeks on Progress. |
| FOC-06 COULD | Done | Plain, low-distraction mode. |
| FOC-07 MUST | Done | Focus time never raises mastery. |

### Notifications (8.13)
| ID | Status | Evidence |
| --- | --- | --- |
| NOT-01 MUST | Done | Study and revision reminders. |
| NOT-02 SHOULD | Partly | Exam-day countdown; no application or admit-card milestones yet. |
| NOT-03 SHOULD | Done | Categories, time and quiet hours. |
| NOT-04 MUST | Done | Reminder ids are per day and per item, so none repeat or go stale. |
| NOT-05 COULD | Not started | No prayer times. |
| NOT-06 MUST | Done | No location is used at all. |
| NOT-07 SHOULD | Done | Prayer times by city and method; study reminders wait during prayer windows. |
| NOT-08 SHOULD | Partly | Browser notifications only; no Android push. |
| NOT-09 MUST | Done | Every category can be turned off. |
| NOT-10 MUST | Partly | Radar notices show their source; exam-day reminders do not show a confidence. |

### Exam Radar (8.14 / U6)
| ID | Status | Evidence |
| --- | --- | --- |
| RAD-01 SHOULD | Done | Official pages listed in the profile with `monitor: true`. |
| RAD-02 SHOULD | Done | Every 12 hours, robots.txt and rate limits respected. |
| RAD-03 MUST | Done | URL, last checked, change time and content hash stored. |
| RAD-04 MUST | Done | Source link and change summary on Today and Content. |
| RAD-05 MUST | Done | A change is shown as "page changed", not "official announcement". |
| RAD-06 SHOULD | Partly | Changes need you to mark them seen; no separate approval step before an alert. |
| RAD-07 SHOULD | Partly | Change history kept; no "withdrawn / corrected" states. |
| RAD-08 MUST | Partly | Detection time is stored; publication date and event date are not told apart. |
| RAD-09 COULD | Done | Current affairs page from Wikipedia's Current events portal, tagged India and Maritime, read daily. |
| RAD-10 MUST | Done | Never bypasses CAPTCHAs, logins or paywalls (blocked sites recorded as blocked). |

### Telegram and links (8.15)
| ID | Status | Evidence |
| --- | --- | --- |
| TEL-01 to TEL-09 | Done (9) | Saved links with notes, topic and tags. The private bot @AceMizBot is running, with an import inbox, accept/reject and no crawling. Its explainer says what it cannot do. Manual post links work. **The bot is not linked to your Telegram yet** (send it `/start` with the code shown under Library → From Telegram). |

### Gamification (8.16)
| ID | Status | Evidence |
| --- | --- | --- |
| GAME-01 COULD | Partly | Levels, but no anime character. |
| GAME-02 COULD | Done | XP from finished tasks, accuracy and resolved mistakes. |
| GAME-03 COULD | Done | Weekly quests. |
| GAME-04 COULD | Done | Chapter boss tests (15 questions, past papers first, 70% to beat). |
| GAME-05 MUST | Done | XP computed from records; screen opens and idle time earn nothing. |
| GAME-06 SHOULD | Done | Plain mode in Setup → Appearance. |
| GAME-07 SHOULD | Done | Skill tree page: every topic levelled from your answers, with prerequisites. |
| GAME-08 COULD | Done | 13 achievements from real study; five unlock looks for Mira. |
| GAME-09 MUST | Done | No effects in the way of navigation. |

### Progress (8.17)
| ID | Status | Evidence |
| --- | --- | --- |
| PROG-01 MUST | Done | Topics started and finished; attempts. |
| PROG-02 SHOULD | Done | Accuracy, time per question, mock scores, revision results. |
| PROG-03 SHOULD | Done | Mastery by subject, chapter and topic with the rule shown. |
| PROG-04 SHOULD | Done | Weekly study-time chart on Progress. |
| PROG-05 MUST | Done | Measured facts and estimates labelled apart. |
| PROG-06 SHOULD | Done | Weak topics and "what to focus on next"; heatmap under Exam intelligence → Details. |
| PROG-07 COULD | Done | Backup export (JSON). |
| PROG-08 MUST | Done | Small samples flagged; no false precision. |

## Main acceptance criteria (20.1)

All 12 Done:
1. Zero-upload syllabus.
2. Year and source on facts.
3. Five provenance classes (plus "declared by you").
4. AI questions never in frequency (test).
5. Topic practice → results.
6. Mock with the pattern and negative marking.
7. Mistakes revisited.
8. PDF import with page references.
9. Tutor separates sources.
10. Works with AI off.
11. Telegram forward only.
12. Backup and delete.

## Content acquisition (U1–U10)

The engine is built: search → fetch (polite, robots.txt) → extract / OCR → parse → dedupe → classify → map topics → review → bank.
- 1,957 sources are known; 453 questions were approved through the quality gate and 1,263 are waiting.
- U10 #9–18: **9 Done**. Partly: #16, because search results show the source and its state but not a confidence score per result.
- docs/SOURCES.md is the source register asked for in U11 #21.

## v1.2 acceptance (V1.2-11)

| # | Status | Evidence |
| --- | --- | --- |
| 1 | Done | Pipeline end to end with provenance (pipeline tests). |
| 2 | Done | Topic mapping review with audit history. |
| 3 | Done | Collected volume vs verified frequency kept apart in the API and UI. |
| 4 | Done | Counts with denominators, year range, covered papers, calculated time (Details). |
| 5 | Done | Missing years shown as missing (test). |
| 6 | Done | Marks only when reliable. |
| 7 | Done | Duplicates count once; occurrences can be inspected. |
| 8 | Done | Default view excludes them (tests). |
| 9 | Done | Your accuracy changes priority, not exam statistics. |
| 10 | Partly | Exam intelligence shows exam evidence and your strength. Prerequisites and data limits are in the priority list on Progress, not on the simple screen. |
| 11 | Done | Coverage gaps with "find more". |
| 12 | Done | Known-answer statistics fixture (analytics tests). |

## Top 5 gaps and recommended order

1. **Answer keys for your declared papers.** Find the official IMU answer keys for 2024, 2025 and 2026 (or type them in Content → Review), then "Verify whole paper". This unlocks practice for about 450 real past-paper questions and turns "declared" into "verified".
2. **2021 and 2022 papers.** Download them yourself from the blocked sites (AglaSem) and upload and declare them. Five or six papers make the patterns much more reliable.
3. **Clear the review queue.** Fix unreadable maths and lost underlines, review the 35 AI topic suggestions, and review the 72 AI-written questions' answers.
4. **Daily study time in the profile, with the planner using it** (ONB-04, PLAN-01/03/06/11): remaining-hours estimate and an unrealistic-plan warning.
5. **Exam Radar dates** (RAD-07/08, NOT-02): tell event dates from publication dates, add corrected/withdrawn states and application/admit-card milestones.

After that, the remaining items are COULDs:
- Android app (the cloud build waits for your yes).
- Library images and Word documents.
- Fullscreen mocks.
- Skill tree.
- Prayer times.
- Voice and image AI.
