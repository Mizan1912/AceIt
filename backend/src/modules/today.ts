/**
 * The "Today" plan: what to study, practise and revise today, worked out from
 * the exam date, the syllabus, the bank and how the learner has been doing.
 * Plain rules, no AI, so the same data always gives the same plan.
 */
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { requireProfile } from "../lib/user";
import { pickSyllabus } from "./exams";

/** Days are counted in Indian time, where the exam is held. */
const TZ = "Asia/Kolkata";

export interface TodayItem {
  kind: "revise" | "cards" | "weak" | "new" | "mock";
  title: string;
  detail: string;
  /** Where the button goes. */
  link: { to: string; params?: Record<string, string> };
  questions: number;
}

export interface TodayDto {
  examDate: string | null;
  /** True when no date is set and the plan assumes 1 June of the target year. */
  examDateEstimated: boolean;
  daysLeft: number | null;
  streak: number;
  practisedToday: boolean;
  answeredToday: number;
  dailyTarget: number;
  coverage: { started: number; total: number };
  items: TodayItem[];
  /** Mistakes waiting for a later revision day, and when the next one is due. */
  revision: { due: number; open: number; nextDueAt: string | null };
  /** One set covering the weak and new topics of the plan. */
  practiceSet: { topicIds: string[]; count: number } | null;
}

type Row = Record<string, unknown>;
async function rows<T = Row>(db: Db, q: ReturnType<typeof sql>): Promise<T[]> {
  const r = (await db.execute(q)) as unknown as { rows?: T[] } | T[];
  return Array.isArray(r) ? r : (r.rows ?? []);
}

const localDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ }); // YYYY-MM-DD
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);

/** Consecutive days with practice, ending today (or yesterday, if today has none yet). */
export function streakOf(days: string[], today: string): number {
  const set = new Set(days);
  const prev = (d: string) => new Date(Date.parse(d) - 86_400_000).toISOString().slice(0, 10);
  let d = set.has(today) ? today : prev(today);
  let n = 0;
  while (set.has(d)) {
    n++;
    d = prev(d);
  }
  return n;
}

/** More questions a day as the exam gets closer. */
export const dailyTargetFor = (daysLeft: number | null) =>
  daysLeft === null || daysLeft > 120 ? 30 : daysLeft > 60 ? 40 : 60;

export function todayRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/today", (): Promise<TodayDto> => buildToday(db));
  /** One question for a phone notification you answer from the shade (no answer sent). */
  app.get("/api/quick-question", async () => {
    const p = await requireProfile(db);
    const [q] = await rows<{ id: string; stem: string; options: { key: string; text: string }[] }>(
      db,
      sql`select q.id, q.stem, q.options from questions q
            where q.exam_id = ${p.examId} and q.active and q.type = 'single_choice'
              and length(q.stem) < 400
            order by (select count(*) from answer_attempts a
                        where a.question_id = q.id and a.user_id = ${p.id}), random()
            limit 1`,
    );
    return { question: q ?? null };
  });
}

export async function buildToday(db: Db): Promise<TodayDto> {
  const p = await requireProfile(db);
  const today = localDate(new Date());
  const examDate = p.examDate ?? (p.targetYear ? `${p.targetYear}-06-01` : null);
  const daysLeft = examDate ? Math.max(0, dayDiff(examDate, today)) : null;

  const days = await rows<{ d: string }>(
    db,
    sql`select distinct to_char(updated_at at time zone ${TZ}, 'YYYY-MM-DD') as d
          from answer_attempts where user_id = ${p.id} and selected is not null`,
  );
  const [todayCount] = await rows<{ n: number }>(
    db,
    sql`select count(*)::int as n from answer_attempts
          where user_id = ${p.id} and selected is not null
            and (updated_at at time zone ${TZ})::date = ${today}::date`,
  );
  const answeredToday = todayCount?.n ?? 0;
  const dailyTarget = dailyTargetFor(daysLeft);

  const version = await pickSyllabus(db, p.examId);
  const topicRows = version
    ? await rows<{
        id: string;
        name: string;
        subject_id: string;
        subject: string;
        status: string | null;
        questions: number;
        attempted: number;
        correct: number;
        open_mistakes: number;
      }>(
        db,
        sql`select t.id, t.name, s.id as subject_id, s.name as subject, tp.status,
                (select count(*)::int from questions q where q.topic_id = t.id and q.active
                   and q.verification_status in ('unverified', 'pending_review', 'verified')) as questions,
                (select count(*)::int from answer_attempts a join questions q on q.id = a.question_id
                   where a.user_id = ${p.id} and q.topic_id = t.id and a.selected is not null) as attempted,
                (select count(*)::int from answer_attempts a
                   join attempt_questions aq on aq.attempt_id = a.attempt_id and aq.question_id = a.question_id
                   join questions q on q.id = a.question_id
                   where a.user_id = ${p.id} and q.topic_id = t.id and a.selected = aq.answer_key) as correct,
                (select count(*)::int from student_mistakes m where m.user_id = ${p.id}
                   and m.topic_id = t.id and m.status in ('open', 'recurring')) as open_mistakes
              from syllabus_entries e
              join topics t on t.id = e.topic_id
              join chapters c on c.id = t.chapter_id
              join subjects s on s.id = c.subject_id
              left join topic_progress tp on tp.topic_id = t.id and tp.user_id = ${p.id}
              where e.syllabus_version_id = ${version.id}
              order by e.subject_order, e.chapter_order, e.topic_order`,
      )
    : [];

  // "General Knowledge (not in the official syllabus list)" reads better as plain "General Knowledge" here.
  for (const t of topicRows) t.subject = t.subject.replace(/\s*\(.*\)\s*$/, "");

  const items: TodayItem[] = [];

  // 1. Revise: mistakes due today on the 1-3-7 day schedule.
  const openMistakes = topicRows.reduce((n, t) => n + t.open_mistakes, 0);
  const [due] = await rows<{ n: number; next: string | null }>(
    db,
    sql`select count(*) filter (where due_at <= now())::int as n,
                 min(due_at) filter (where due_at > now())::text as next
          from student_mistakes where user_id = ${p.id} and status in ('open', 'recurring')`,
  );
  const dueNow = due?.n ?? 0;
  if (dueNow > 0) {
    const n = Math.min(dueNow, 20);
    items.push({
      kind: "revise",
      title: `Revise ${n} mistake${n === 1 ? "" : "s"} due today`,
      detail: `Questions you got wrong come back after 1, 3 and 7 days; right three times clears them. ${openMistakes} in your notebook.`,
      link: { to: "/mistakes" },
      questions: n,
    });
  }

  // 1b. Flashcards due for recall.
  const [cards] = await rows<{ n: number }>(
    db,
    sql`select count(*)::int as n from flashcards where user_id = ${p.id} and due_at <= now()`,
  );
  if ((cards?.n ?? 0) > 0)
    items.push({
      kind: "cards",
      title: `Recall ${cards!.n} flashcard${cards!.n === 1 ? "" : "s"}`,
      detail: "Answer each one in your head before you look. Takes a few minutes.",
      link: { to: "/cards" },
      questions: 0,
    });

  // 2. Weak topics: practised enough to tell, and under 60% right.
  const weak = topicRows
    .filter((t) => t.attempted >= 3 && t.correct / t.attempted < 0.6 && t.questions > 0)
    .sort((a, b) => a.correct / a.attempted - b.correct / b.attempted)
    .slice(0, 2);
  for (const t of weak) {
    items.push({
      kind: "weak",
      title: `Practise ${t.name}`,
      detail: `${t.subject} · ${Math.round((t.correct / t.attempted) * 100)}% right so far (${t.correct}/${t.attempted}). Do 10 questions.`,
      link: { to: "/topic/$id", params: { id: t.id } },
      questions: 10,
    });
  }

  // 3. New topics: enough each day to cover the syllabus before the exam, one per subject first.
  const fresh = topicRows.filter(
    (t) => (t.status ?? "not_started") === "not_started" && t.questions > 0,
  );
  const perDay = Math.min(
    3,
    Math.max(1, Math.ceil(fresh.length / Math.max(1, (daysLeft ?? 180) - 14))),
  );
  // Add topics (one per subject first) until the day's question target is met, at most 8.
  const planned = () =>
    items.reduce((n, i) => n + i.questions, 0) + picked.reduce((n, t) => n + t.questions, 0);
  const picked: typeof fresh = [];
  const want = () => picked.length < 8 && (picked.length < perDay || planned() < dailyTarget);
  for (const t of fresh)
    if (want() && !picked.some((x) => x.subject_id === t.subject_id)) picked.push(t);
  for (const t of fresh) if (want() && !picked.includes(t)) picked.push(t);
  for (const t of picked) {
    items.push({
      kind: "new",
      title: `Start ${t.name}`,
      detail: `${t.subject} · read the topic, then practise ${Math.min(10, t.questions)} question${t.questions === 1 ? "" : "s"}.`,
      link: { to: "/topic/$id", params: { id: t.id } },
      questions: Math.min(10, t.questions),
    });
  }

  // Everything from steps 2 and 3 as one practice set, up to the day's target.
  const setTopics = [...weak, ...picked];
  const available = setTopics.reduce((n, t) => n + t.questions, 0);
  const reviseCount = items.find((i) => i.kind === "revise")?.questions ?? 0;
  const practiceSet = setTopics.length
    ? {
        topicIds: setTopics.map((t) => t.id),
        count: Math.max(1, Math.min(available, dailyTarget - reviseCount, 60)),
      }
    : null;

  // 4. A full mock once a week.
  const [lastMock] = await rows<{ at: string | null }>(
    db,
    sql`select max(submitted_at)::text as at from test_attempts
          where user_id = ${p.id} and kind = 'mock' and status = 'submitted'`,
  );
  const mockDue = !lastMock?.at || Date.now() - Date.parse(lastMock.at) > 7 * 86_400_000;
  const bankSize = topicRows.reduce((n, t) => n + t.questions, 0);
  if (mockDue && bankSize >= 50) {
    items.push({
      kind: "mock",
      title: "Take a full mock test",
      detail: lastMock?.at
        ? "Your last mock was over a week ago. Sit it in one go, like the real exam."
        : "You have not taken a mock yet. Sit it in one go, like the real exam.",
      link: { to: "/exam" },
      questions: 0,
    });
  }

  return {
    examDate,
    examDateEstimated: !p.examDate,
    daysLeft,
    streak: streakOf(
      days.map((d) => d.d),
      today,
    ),
    practisedToday: answeredToday > 0,
    answeredToday,
    dailyTarget,
    coverage: {
      started: topicRows.filter((t) => (t.status ?? "not_started") !== "not_started").length,
      total: topicRows.length,
    },
    items,
    revision: { due: dueNow, open: openMistakes, nextDueAt: due?.next ?? null },
    practiceSet,
  };
}
