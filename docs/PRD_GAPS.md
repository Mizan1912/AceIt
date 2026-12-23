# What is still missing against the PRD

Checked 13 December 2026, after commit 2e67e49. **Missing** means nothing is built yet. **Partly** means it is built but something the PRD asks for is not.
**Update, 13 December 2026 (evening):** every row below that needed nothing from Mizan is now built; see docs/PRD_STATUS.md for each ID. Still open: the Android build (waits for his yes), Telegram /start, the missing answer keys and older papers, and EXAM-09 (needs a second exam).

**Update, 23 December 2026:** rows 1, 3, 5, 6, 8 to 13, 20, 21, 27, 28 and 31 are done (see the update at the top of docs/PRD_STATUS.md). Still open: 2 (AI-12 review), 4 (LIB-11), 7 (EXAM-10), 30 (a second exam), and the data gaps below: papers 2021 and 2022, official keys 2024 to 2026, and about 390 damaged copies plus 69 questions with no answer that need the original paper.

Items are in PRD priority order: MUST first, then SHOULD, then COULD.
"Needs from Mizan" says whether I can build it alone.

| # | Feature | PRD ID | Priority | Status | What is missing | Needs from Mizan |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Daily study time in the plan | PLAN-01, ONB-04 | MUST | Partly | The app never asks how many hours a day you can study | Nothing (you type it in Setup) |
| 2 | Review of AI-written questions | AI-12 | MUST | Partly | 72 AI questions have answer keys nobody has checked | Nothing (a review screen) |
| 3 | Library: photos and Word files | LIB-01 | MUST | Partly | My Library takes only PDFs and links | Nothing |
| 4 | AI consent for every use | LIB-11 | MUST | Partly | The background topic sorter does not ask separately | Nothing |
| 5 | Exam Radar dates | RAD-08 | MUST | Partly | Event date and publication date are not told apart | Nothing |
| 6 | Confidence on exam reminders | NOT-10 | MUST | Partly | Exam-day reminders do not say how sure the date is | Nothing |
| 7 | Exam data details | EXAM-10 | MUST | Partly | Publication date and maintainer are not always filled | Nothing |
| 8 | Prayer (namaz) times | NOT-05 | COULD (asked by you) | Missing | No prayer times at all | Your city and calculation method, chosen in Setup |
| 9 | Show how prayer times are calculated; keep study reminders out of prayer windows | NOT-07, NOT-06 | SHOULD / MUST | Missing | Comes with #8: method, time zone shown; location only if you turn it on | Nothing (after #8) |
| 10 | Hours left and too-much-plan warning | PLAN-11, PLAN-03 | SHOULD | Missing | No "hours left vs hours needed" or warning that the plan won't fit | Nothing (after #1) |
| 11 | Time split per day | PLAN-06 | SHOULD | Partly | The plan gives weeks, not minutes per subject per day | Nothing |
| 12 | Application and admit-card milestones | DASH-04, NOT-02 | SHOULD | Partly | No list of deadlines (form, admit card, result) | Nothing |
| 13 | Radar: approve before alert; corrected/withdrawn | RAD-06, RAD-07 | SHOULD | Partly | No approval step; no withdrawn or corrected state | Nothing |
| 14 | Questions with figures | QST-05 | SHOULD | Partly | Figure questions are held back, not shown with the image | Nothing |
| 15 | Pattern changes year to year | EXAM-06 | SHOULD | Partly | No automatic "what changed" view | Nothing |
| 16 | Tags on PDFs | LIB-04 | SHOULD | Partly | PDFs can't take topics or tags | Nothing |
| 17 | Smaller PDF chunks | LIB-06 | SHOULD | Partly | Search works by whole page | Nothing |
| 18 | Focus session summary | FOC-04 | SHOULD | Partly | No summary after a focus block | Nothing |
| 19 | Weekly focus chart | FOC-05, PROG-04 | SHOULD | Partly | Study time is not charted by week | Nothing |
| 20 | Phone push notifications | NOT-08 | SHOULD | Partly | Browser notifications only | Your yes for the Android build |
| 21 | Skill tree | GAME-07 | SHOULD | Missing | No skill tree | Nothing |
| 22 | Custom topics | SYL-08 | COULD | Partly | Notes yes, your own topics no | Nothing |
| 23 | Boss tests | GAME-04 | COULD | Missing | No chapter "boss" test | Nothing |
| 24 | Achievements | GAME-08 | COULD | Missing | No badges or unlockable looks | Nothing |
| 25 | Fullscreen exam mode | TEST-11 | COULD | Missing | Mocks don't go fullscreen | Nothing |
| 26 | Second planning strategy | PLAN-10 | COULD | Missing | Only one way of planning | Nothing |
| 27 | Image input to the tutor | AI-09 | COULD | Missing | You can't send a photo of a question | Nothing (needs a provider that reads images: Gemini can) |
| 28 | Voice | AI-10 | COULD | Missing | No speaking or listening | Nothing (browser speech) |
| 29 | Current affairs feed | RAD-09 | COULD | Missing | No GK/current-affairs feed | Nothing |
| 30 | More than one exam | EXAM-09 | COULD | Missing | Only IMU-CET is in real use; no overlap view | A second exam you want, if any |
| 31 | Android app | (Phase 2) | — | Missing | Code is ready; the cloud build has not been run | Your "yes, cloud Android build" |
| 32 | Telegram linked to you | TEL | — | Partly | The bot runs but is not linked to your account | You send /start to @AceMizBot |
| 33 | Search confidence | U10 #16 | — | Partly | Results don't show a confidence score | Nothing |
| 34 | Prerequisites on the simple screen | V1.2-11 #10 | — | Partly | Shown on Progress only | Nothing |

## Data gaps (not code)

| What | Now | Needs from Mizan |
| --- | --- | --- |
| Answer keys, 2024 and 2025 | 2025: 62 of 183 answered; 2024: 1 of 128 | Upload or paste the keys under Past papers → Answers |
| Papers for 2020, 2021, 2022 | Missing | Upload the PDFs if you have them |
| Review queue | About 1,260 questions waiting (unreadable maths, OCR doubts) | Nothing (I'll improve the readers); fixing by hand is optional |
| AI providers allowed | None allowed in the app yet | One tap per provider in Setup → AI providers |

Already done since the last check: anime companion (GAME-01), answers workflow, the Past papers page, AI usage, and past-paper-only Exam intelligence.
