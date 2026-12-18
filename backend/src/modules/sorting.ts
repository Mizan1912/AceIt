/**
 * "Sort questions": the app's own way to put past questions into the right
 * syllabus topic. No script and no outside help: a button in Content → Topic
 * mapping, an automatic run after every upload or collection, and a timer
 * (on the server, or the cloud worker) that continues paused runs.
 *
 * How one question is decided (two steps, the app has the last word):
 * 1. Keywords find candidates: questions whose best keyword match is another
 *    topic than the one they sit in (or, with "only into these chapters", a
 *    topic of those chapters). Everything else is left alone, which keeps the
 *    AI use inside the free limits.
 * 2. The AI is asked one narrow question: stays in its topic (A), one of a few
 *    listed topics, or none. Your own past corrections are shown to it as
 *    examples. Its answer is checked against the syllabus.
 * 3. Only a confident answer (>= 0.85) that does not fight a hand-written
 *    keyword rule moves. Unsure answers, "none", and conflicts go to the review
 *    queue as proposals. Every move is an audited mapping; the old one is kept.
 *
 * Uses only the AI services you allowed in Setup. When the free limit runs
 * out the run pauses and continues by itself later.
 */
import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { TRIAGE_SURE, buildClassifier, runTriage } from "../acquire/triage";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { examTopics } from "../acquire/exam-topics";
import { TopicMapper, type TopicRef } from "../acquire/topics";
import type { Db } from "../db/client";
import {
  acqQuestions,
  chapters,
  questionTopicMappings,
  questions,
  sortRuns,
  taxonomyReviewQueue,
  topics,
  type SortCandidate,
  type SortDecision,
  type SortScope,
} from "../db/schema";
import { chat } from "../lib/ai";
import { HttpError, notFound, parse } from "../lib/http";
import { allowedProviders, preferencesOf } from "./ai-tutor";
import { acceptMapping, loadTaxonomy } from "./classify";
import { requireProfile } from "../lib/user";

export const MOVE_AT = 0.85;
const KEYWORD_MIN = 25;
const REVIEWER = "Sorter (in app)";
const PACE_MS = Number(process.env.STUDYOS_SORT_PACE_MS ?? 1500);
const PAUSE_MIN = 15;
const SUBJECTS_WITH_TOPICS = new Set(["physics", "chemistry", "mathematics", "english"]);

type Row = {
  id: string;
  kind: "bank" | "waiting";
  stem: string;
  options: { key: string; text: string }[];
  topicId: string;
  subjectId: string;
  chapterId: string;
};

async function questionsInScope(db: Db, examId: string, scope: SortScope): Promise<Row[]> {
  const since = scope.since ? new Date(scope.since) : null;
  const where = (subject: typeof chapters.subjectId, chapter: typeof chapters.id) =>
    and(
      scope.subjectIds?.length ? inArray(subject, scope.subjectIds) : undefined,
      scope.chapterIds?.length ? inArray(chapter, scope.chapterIds) : undefined,
    );
  const bank = await db
    .select({
      id: questions.id,
      stem: questions.stem,
      options: questions.options,
      topicId: questions.topicId,
      subjectId: chapters.subjectId,
      chapterId: chapters.id,
    })
    .from(questions)
    .innerJoin(topics, eq(topics.id, questions.topicId))
    .innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .where(
      and(
        eq(questions.examId, examId),
        eq(questions.active, true),
        where(chapters.subjectId, chapters.id),
        since
          ? inArray(
              questions.id,
              db
                .select({ id: sql<string>`${acqQuestions.questionId}` })
                .from(acqQuestions)
                .where(gte(acqQuestions.createdAt, since)),
            )
          : undefined,
      ),
    );
  const waiting = await db
    .select({
      id: acqQuestions.id,
      stem: acqQuestions.stem,
      options: acqQuestions.options,
      topicId: sql<string>`${acqQuestions.topicId}`,
      subjectId: chapters.subjectId,
      chapterId: chapters.id,
    })
    .from(acqQuestions)
    .innerJoin(topics, eq(topics.id, acqQuestions.topicId))
    .innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .where(
      and(
        eq(acqQuestions.examId, examId),
        eq(acqQuestions.state, "pending_review"),
        isNull(acqQuestions.questionId),
        where(chapters.subjectId, chapters.id),
        since ? gte(acqQuestions.createdAt, since) : undefined,
      ),
    );
  return [
    ...bank.map((q) => ({ ...q, kind: "bank" as const })),
    ...waiting.map((q) => ({ ...q, kind: "waiting" as const })),
  ];
}

const textOf = (q: { stem: string; options: { text: string }[] }) =>
  `${q.stem} ${q.options.map((o) => o.text).join(" ")}`;

/** Step 1: which questions are worth asking the AI about, and which topics to offer. */
export function pickCandidates(rows: Row[], refs: TopicRef[], scope: SortScope): SortCandidate[] {
  const mapper = new TopicMapper(refs);
  const chapterOf = new Map(
    refs.map((r) => [r.id, (r as TopicRef & { chapterId?: string }).chapterId]),
  );
  const into = scope.intoChapterIds?.length ? new Set(scope.intoChapterIds) : null;
  const out: SortCandidate[] = [];
  for (const q of rows) {
    if (!SUBJECTS_WITH_TOPICS.has(q.subjectId)) continue;
    const text = textOf(q);
    const ranked = mapper.rank(text, q.subjectId, 5);
    const strongRule = mapper.ruleTopic(text, q.subjectId);
    let options: string[];
    if (into) {
      if (into.has(q.chapterId)) continue;
      const hit = ranked.some(
        (t) => into.has(chapterOf.get(t.topicId) ?? "") && t.score >= KEYWORD_MIN,
      );
      if (!hit) continue;
      // Offer every topic of those chapters in this subject (the AI picks the best one).
      options = refs
        .filter((r) => r.subjectId === q.subjectId && into.has(chapterOf.get(r.id) ?? ""))
        .map((r) => r.id)
        .slice(0, 14);
    } else {
      const unsorted = q.topicId.startsWith("unsorted-");
      const best = ranked[0];
      const disagrees = best && best.topicId !== q.topicId && best.score >= KEYWORD_MIN;
      if (!unsorted && !disagrees && !scope.since) continue;
      options = ranked
        .map((t) => t.topicId)
        .filter((id) => id !== q.topicId)
        .slice(0, 4);
      if (!options.length) continue;
    }
    out.push({ id: q.id, kind: q.kind, from: q.topicId, options, strongRule });
  }
  return out;
}

/** Queue a run. Automatic runs after an upload or collection pass `since`. */
export async function queueSort(
  db: Db,
  examId: string,
  scope: SortScope,
  opts: { dry?: boolean; trigger?: string; pump?: boolean } = {},
) {
  const refs = await topicRefs(db, examId);
  const rows = await questionsInScope(db, examId, scope);
  const pending = pickCandidates(rows, refs, scope);
  const [run] = await db
    .insert(sortRuns)
    .values({
      examId,
      scope,
      dry: !!opts.dry,
      trigger: opts.trigger ?? "you",
      state: pending.length ? "queued" : "done",
      total: pending.length,
      pending,
      message: pending.length
        ? `${rows.length} questions looked at; ${pending.length} may sit in the wrong topic.`
        : `${rows.length} questions looked at; none look misplaced.`,
    })
    .returning();
  if (pending.length && opts.pump !== false) void pumpSorts(db);
  return run!;
}

/**
 * After an upload or a collection run: check the new questions by itself.
 * STUDYOS_AUTO_SORT=0 turns it off. Never throws (the import already worked).
 */
export async function autoSort(
  db: Db,
  examId: string,
  since: Date,
  trigger: "upload" | "collection",
  opts: { pump?: boolean } = {},
) {
  if (process.env.STUDYOS_AUTO_SORT === "0") return null;
  // First the triage script files the new waiting questions (no AI), then
  // the sorter checks the topics of what joined the bank.
  await runTriage(db, examId, { dry: false }).catch(() => null);
  try {
    return await queueSort(
      db,
      examId,
      { since: since.toISOString() },
      { trigger, pump: opts.pump },
    );
  } catch {
    return null;
  }
}

async function topicRefs(db: Db, examId: string) {
  const refs = await examTopics(db, examId);
  const ch = await db.select({ id: topics.id, chapterId: topics.chapterId }).from(topics);
  const chapterOf = new Map(ch.map((t) => [t.id, t.chapterId]));
  return refs.map((r) => ({ ...r, chapterId: chapterOf.get(r.id) }));
}

/** Your own corrections, shown to the AI as worked examples (few-shot). */
async function examplesFor(db: Db, subjectId: string, refs: Map<string, TopicRef>) {
  const rows = await db
    .select({ stem: questions.stem, topicId: questionTopicMappings.primaryTopicId })
    .from(questionTopicMappings)
    .innerJoin(questions, eq(questions.id, questionTopicMappings.questionId))
    .where(
      and(
        eq(questionTopicMappings.status, "accepted"),
        eq(questionTopicMappings.reviewer, "you"),
        eq(questionTopicMappings.subjectId, subjectId),
      ),
    )
    .orderBy(desc(questionTopicMappings.decidedAt))
    .limit(3);
  return rows.map(
    (r) =>
      `"${r.stem.replace(/\s+/g, " ").slice(0, 160)}" → ${refs.get(r.topicId)?.name ?? r.topicId}`,
  );
}

type AiAnswer =
  | { kind: "ok"; choice: string | null; conf: number }
  | { kind: "limit"; why: string }
  | { kind: "error"; why: string };

async function ask(
  db: Db,
  q: Row,
  c: SortCandidate,
  refs: Map<string, TopicRef>,
  allowed: string[],
): Promise<AiAnswer> {
  const describe = (id: string) => {
    const r = refs.get(id);
    return r
      ? `${r.chapterName} > ${r.name}${r.summary ? `: ${r.summary.slice(0, 160)}` : ""}`
      : id;
  };
  const examples = await examplesFor(db, q.subjectId, refs);
  const prompt =
    (examples.length
      ? `How the student sorted similar questions:\n${examples.join("\n")}\n\n`
      : "") +
    `Exam question (${q.subjectId}):\n${q.stem}\n` +
    (q.options.length
      ? `Options: ${q.options.map((o) => `${o.key}) ${o.text}`).join(" | ")}\n`
      : "") +
    `\nWhich syllabus topic does it test?\nA = ${describe(c.from)} (where it is now)\n` +
    c.options.map((id, k) => `${k + 1} = ${describe(id)}`).join("\n") +
    `\nN = none of these\n\nReply with JSON only: {"choice":"A" or a number or "N","confidence":0..1}`;
  try {
    const r = await chat(
      [
        {
          role: "system",
          content:
            "You place exam questions in a syllabus. Judge by what the question actually tests, not by shared words. Reply with one JSON object only.",
        },
        { role: "user", content: prompt },
      ],
      { tier: "large", maxTokens: 800, cache: true, allowed },
    );
    const m = /\{[\s\S]*\}/.exec(r.text);
    const j = m ? (JSON.parse(m[0]) as { choice?: string | number; confidence?: number }) : {};
    const s = String(j.choice ?? "")
      .trim()
      .toUpperCase();
    const k = Number(s);
    const conf = typeof j.confidence === "number" ? Math.max(0, Math.min(1, j.confidence)) : 0;
    // Validation: only A, N or one of the listed (syllabus) topics is accepted.
    if (s === "A") return { kind: "ok", choice: c.from, conf };
    if (s === "N") return { kind: "ok", choice: null, conf };
    if (Number.isInteger(k) && k >= 1 && k <= c.options.length)
      return { kind: "ok", choice: c.options[k - 1]!, conf };
    return { kind: "error", why: "the AI reply was not one of the choices" };
  } catch (e) {
    const err = e as Error & { code?: string };
    if (err.code === "ai_off" || allowed.length === 0)
      return { kind: "limit", why: "No AI service is allowed in Setup → AI providers." };
    if (/every ai provider you allowed is at its free limit|429|quota exceeded/i.test(err.message))
      return { kind: "limit", why: "The free AI limit is used up for now." };
    return { kind: "error", why: err.message.slice(0, 160) };
  }
}

/** Step 3: what to do with the AI's answer. */
export function decide(
  c: SortCandidate,
  choice: string | null,
  conf: number,
): { decision: SortDecision["decision"]; to: string | null; note?: string } {
  if (choice === c.from) return { decision: "stay", to: c.from };
  if (choice === null)
    return { decision: "review", to: null, note: "AI: none of the offered topics fits" };
  if (c.strongRule && c.strongRule !== choice && c.strongRule === c.from)
    return { decision: "review", to: choice, note: "AI disagrees with a keyword rule" };
  if (conf >= MOVE_AT) return { decision: "move", to: choice };
  return { decision: "review", to: choice, note: `AI not sure (${conf.toFixed(2)})` };
}

async function applyDecision(db: Db, examId: string, d: SortDecision) {
  if (d.decision !== "move" && d.decision !== "review") return;
  if (d.kind === "waiting") {
    // Waiting questions are reviewed in Content anyway: only clear answers move.
    if (d.decision === "move" && d.to) {
      const [t] = await db
        .select({ subjectId: chapters.subjectId })
        .from(topics)
        .innerJoin(chapters, eq(chapters.id, topics.chapterId))
        .where(eq(topics.id, d.to));
      await db
        .update(acqQuestions)
        .set({ topicId: d.to, subjectId: t?.subjectId, topicScore: Math.round(d.confidence * 100) })
        .where(and(eq(acqQuestions.id, d.id), eq(acqQuestions.topicId, d.from)));
    }
    return;
  }
  const [now] = await db
    .select({ topicId: questions.topicId })
    .from(questions)
    .where(eq(questions.id, d.id));
  if (!now || now.topicId !== d.from) return; // changed since the AI looked: leave it
  const tax = await loadTaxonomy(db, examId);
  const node = d.to ? tax.nodes.find((n) => n.topicId === d.to) : undefined;
  let mappingId: string | null = null;
  if (node) {
    const [m] = await db
      .insert(questionTopicMappings)
      .values({
        questionId: d.id,
        syllabusVersionId: tax.syllabusVersionId,
        subjectId: node.subjectId,
        chapterId: node.chapterId,
        primaryTopicId: node.topicId,
        confidence: d.confidence,
        band: d.confidence >= MOVE_AT ? "high" : d.confidence >= 0.6 ? "medium" : "low",
        rationale: `Sort questions: keywords flagged it, the AI chose this topic${d.note ? ` (${d.note})` : ""}`,
        method: "ai",
        status: "proposed",
      })
      .returning({ id: questionTopicMappings.id });
    mappingId = m!.id;
  }
  if (d.decision === "move" && mappingId) {
    await acceptMapping(db, mappingId, REVIEWER, `AI ${d.confidence.toFixed(2)}`);
    await db.update(acqQuestions).set({ topicId: d.to }).where(eq(acqQuestions.questionId, d.id));
    return;
  }
  const [open] = await db
    .select({ id: taxonomyReviewQueue.id })
    .from(taxonomyReviewQueue)
    .where(and(eq(taxonomyReviewQueue.questionId, d.id), eq(taxonomyReviewQueue.status, "open")));
  if (!open)
    await db.insert(taxonomyReviewQueue).values({
      questionId: d.id,
      mappingId,
      reason:
        `Sort questions: ${d.note ?? "please check"}${node ? `, maybe ${node.topic}` : ""}`.slice(
          0,
          500,
        ),
    });
}

let busy = false;

/**
 * Work through queued runs, and paused ones whose time has come, until
 * `minutes` run out. Safe to call from many places: a run is claimed in the
 * database first, so the server and the cloud worker never do the same one.
 */
export async function pumpSorts(db: Db, minutes = 50, log: (m: string) => void = () => {}) {
  if (busy) return;
  busy = true;
  const until = Date.now() + minutes * 60_000;
  try {
    for (;;) {
      if (Date.now() > until) return;
      const [run] = await db
        .update(sortRuns)
        .set({ state: "running", updatedAt: new Date() })
        .where(
          eq(
            sortRuns.id,
            sql`(select id from sort_runs where state = 'queued'
                  or (state = 'paused' and resume_at <= now())
                  or (state = 'running' and updated_at < now() - interval '15 minutes')
                 order by created_at limit 1 for update skip locked)`,
          ),
        )
        .returning();
      if (!run) return;
      log(`sorting run ${run.id}: ${run.pending.length} question(s) left`);
      await work(db, run, until);
    }
  } finally {
    busy = false;
  }
}

async function work(db: Db, run: typeof sortRuns.$inferSelect, until: number) {
  const refs = new Map((await topicRefs(db, run.examId)).map((r) => [r.id, r as TopicRef]));
  const allowed = allowedProviders(await preferencesOf(db));
  // The script decides first; the AI is asked only when the script is unsure.
  const { classifier } = await buildClassifier(db, run.examId);
  const pending = [...run.pending];
  const items = [...run.items];
  const n = { moved: run.moved, toReview: run.toReview, stayed: run.stayed, failed: run.failed };
  let errorsInRow = 0;
  const save = (extra: Partial<typeof sortRuns.$inferInsert> = {}) =>
    db
      .update(sortRuns)
      .set({ pending, items, done: items.length, ...n, updatedAt: new Date(), ...extra })
      .where(eq(sortRuns.id, run.id));

  while (pending.length) {
    if (Date.now() > until) {
      await save({
        state: "paused",
        resumeAt: new Date(),
        message: "Taking a break; continues shortly.",
      });
      return;
    }
    const c = pending[0]!;
    const q = await loadRow(db, c);
    if (!q) {
      pending.shift();
      continue;
    }
    const local = classifier.classify(
      `${q.stem} ${q.options.map((o) => o.text).join(" ")}`,
      q.subjectId,
      { only: [c.from, ...c.options], options: q.options.map((o) => o.text) },
    );
    const byScript =
      local.topicId &&
      ((local.topicId === c.from && local.confidence >= TRIAGE_SURE) ||
        (local.topicId !== c.from && local.confidence >= MOVE_AT));
    let a: AiAnswer = byScript
      ? { kind: "ok", choice: local.topicId, conf: local.confidence }
      : await ask(db, q, c, refs, allowed);
    // Free services sometimes send an empty answer: one more try before counting it.
    if (a.kind === "error" && !byScript) {
      await new Promise((r) => setTimeout(r, 3000));
      a = await ask(db, q, c, refs, allowed);
    }
    if (a.kind === "limit" || (a.kind === "error" && errorsInRow >= 2)) {
      const at = new Date(Date.now() + PAUSE_MIN * 60_000);
      await save({
        state: "paused",
        resumeAt: at,
        message: `${a.why} Paused; continues by itself after ${at.toISOString().slice(11, 16)} UTC.`,
      });
      return;
    }
    pending.shift();
    const stem = q.stem.replace(/\s+/g, " ").slice(0, 140);
    let d: SortDecision;
    if (a.kind === "error") {
      errorsInRow++;
      n.failed++;
      d = {
        id: c.id,
        kind: c.kind,
        stem,
        from: c.from,
        to: null,
        confidence: 0,
        decision: "failed",
        note: a.why,
      };
    } else {
      errorsInRow = 0;
      const r = decide(c, a.choice, a.conf);
      d = {
        id: c.id,
        kind: c.kind,
        stem,
        from: c.from,
        to: r.to,
        confidence: a.conf,
        decision: r.decision,
        note: byScript ? `Sorted by script: ${local.why}` : r.note,
      };
      if (r.decision === "move") n.moved++;
      else if (r.decision === "review") n.toReview++;
      else n.stayed++;
      if (!run.dry) await applyDecision(db, run.examId, d);
    }
    items.push(d);
    await save();
    if (!byScript) await new Promise((r) => setTimeout(r, PACE_MS));
  }
  await save({
    state: "done",
    resumeAt: null,
    message: run.dry
      ? `Preview ready: ${n.moved} would move, ${n.toReview} would go to review, ${n.stayed} stay.`
      : `Done: ${n.moved} moved, ${n.toReview} sent to review, ${n.stayed} stayed.`,
  });
}

async function loadRow(db: Db, c: SortCandidate): Promise<Row | null> {
  const [r] =
    c.kind === "bank"
      ? await db
          .select({
            id: questions.id,
            stem: questions.stem,
            options: questions.options,
            topicId: questions.topicId,
            subjectId: chapters.subjectId,
            chapterId: chapters.id,
          })
          .from(questions)
          .innerJoin(topics, eq(topics.id, questions.topicId))
          .innerJoin(chapters, eq(chapters.id, topics.chapterId))
          .where(eq(questions.id, c.id))
      : await db
          .select({
            id: acqQuestions.id,
            stem: acqQuestions.stem,
            options: acqQuestions.options,
            topicId: sql<string>`${acqQuestions.topicId}`,
            subjectId: chapters.subjectId,
            chapterId: chapters.id,
          })
          .from(acqQuestions)
          .innerJoin(topics, eq(topics.id, acqQuestions.topicId))
          .innerJoin(chapters, eq(chapters.id, topics.chapterId))
          .where(eq(acqQuestions.id, c.id));
  return r && r.topicId === c.from ? { ...r, kind: c.kind } : null;
}

/** How often the AI's proposals were right, judged by your own review decisions. */
async function accuracy(db: Db) {
  const rows = (await db.execute(sql`
    select m.band, q.decision, count(*)::int as n
    from taxonomy_review_queue q join question_topic_mappings m on m.id = q.mapping_id
    where q.status = 'resolved' and q.reviewer = 'you' and m.method = 'ai'
    group by 1, 2`)) as unknown as
    | { rows?: { band: string | null; decision: string; n: number }[] }
    | { band: string | null; decision: string; n: number }[];
  const list = Array.isArray(rows) ? rows : (rows.rows ?? []);
  const bands = ["high", "medium", "low"].map((b) => {
    const mine = list.filter((r) => (r.band ?? "low") === b);
    const total = mine.reduce((s, r) => s + r.n, 0);
    const right = mine.filter((r) => r.decision === "accepted").reduce((s, r) => s + r.n, 0);
    return { band: b, checked: total, right, share: total ? right / total : null };
  });
  const checked = bands.reduce((s, b) => s + b.checked, 0);
  const right = bands.reduce((s, b) => s + b.right, 0);
  return { checked, right, share: checked ? right / checked : null, bands };
}

const scopeSchema = z
  .object({
    subjectIds: z.array(z.string().min(1)).max(10).optional(),
    chapterIds: z.array(z.string().min(1)).max(50).optional(),
    intoChapterIds: z.array(z.string().min(1)).max(80).optional(),
  })
  .strict();

export function sortingRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/intel/sort", async () => {
    const p = await requireProfile(db);
    const runs = await db
      .select({
        id: sortRuns.id,
        scope: sortRuns.scope,
        dry: sortRuns.dry,
        trigger: sortRuns.trigger,
        state: sortRuns.state,
        total: sortRuns.total,
        done: sortRuns.done,
        moved: sortRuns.moved,
        toReview: sortRuns.toReview,
        stayed: sortRuns.stayed,
        failed: sortRuns.failed,
        message: sortRuns.message,
        resumeAt: sortRuns.resumeAt,
        createdAt: sortRuns.createdAt,
        updatedAt: sortRuns.updatedAt,
      })
      .from(sortRuns)
      .where(eq(sortRuns.examId, p.examId))
      .orderBy(desc(sortRuns.createdAt))
      .limit(8);
    return { runs, accuracy: await accuracy(db), moveAt: MOVE_AT };
  });

  app.get("/api/intel/sort/:id", async (req) => {
    await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const [run] = await db.select().from(sortRuns).where(eq(sortRuns.id, id));
    if (!run) throw notFound("Sorting run");
    const { pending, ...rest } = run;
    return { ...rest, left: pending.length };
  });

  app.post("/api/intel/sort", async (req) => {
    const p = await requireProfile(db);
    const b = parse(
      z.object({ scope: scopeSchema.default({}), dry: z.boolean().default(true) }).strict(),
      req.body ?? {},
    );
    const [active] = await db
      .select({ id: sortRuns.id })
      .from(sortRuns)
      .where(
        and(
          eq(sortRuns.examId, p.examId),
          or(eq(sortRuns.state, "running"), eq(sortRuns.state, "queued")),
        ),
      );
    if (active)
      throw new HttpError(
        409,
        "sort_busy",
        "A sorting run is already going. Wait for it or stop it.",
      );
    return { run: await queueSort(db, p.examId, b.scope, { dry: b.dry, trigger: "you" }) };
  });

  /** Apply a finished preview without asking the AI again. */
  app.post("/api/intel/sort/:id/apply", async (req) => {
    await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    const [run] = await db.select().from(sortRuns).where(eq(sortRuns.id, id));
    if (!run) throw notFound("Sorting run");
    if (!run.dry || run.state !== "done")
      throw new HttpError(409, "not_a_preview", "Only a finished preview can be applied.");
    for (const d of run.items) await applyDecision(db, run.examId, d);
    await db
      .update(sortRuns)
      .set({
        state: "applied",
        updatedAt: new Date(),
        message: `Applied: ${run.moved} moved, ${run.toReview} sent to review.`,
      })
      .where(eq(sortRuns.id, id));
    return { ok: true };
  });

  app.post("/api/intel/sort/:id/stop", async (req) => {
    await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    await db
      .update(sortRuns)
      .set({ state: "failed", message: "Stopped by you.", pending: [], updatedAt: new Date() })
      .where(and(eq(sortRuns.id, id), inArray(sortRuns.state, ["queued", "paused", "running"])));
    return { ok: true };
  });

  app.post("/api/intel/sort/:id/resume", async (req) => {
    await requireProfile(db);
    const { id } = parse(z.object({ id: z.uuid() }), req.params);
    await db
      .update(sortRuns)
      .set({ state: "queued", resumeAt: null, updatedAt: new Date() })
      .where(and(eq(sortRuns.id, id), eq(sortRuns.state, "paused")));
    void pumpSorts(db);
    return { ok: true };
  });
}
