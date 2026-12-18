/**
 * Triage: clears the review queue by script, the way a careful person would,
 * and leaves you only the questions that truly need a human.
 *
 * For each waiting question, in this order:
 * 1. Duplicate: the same question is already in your bank (or waiting twice).
 *    → marked duplicate.
 * 2. Junk: not a question at all (page headers, instructions, empty text,
 *    fewer than two choices). → rejected.
 * 3. Damaged copy: maths or symbols lost, an option missing or empty, OCR
 *    noise, an underline or blank the copy does not show. → on hold (out of
 *    practice and out of your queue until a cleaner copy or a fix).
 * 4. No answer known. → kept under "Answer needed", with its topic set; it
 *    joins practice as soon as an answer key arrives.
 * 5. Answer known and the sorter is sure of the topic. → added to the bank,
 *    labelled unverified (the source label stays).
 * 6. Otherwise (topic unsure, or sources disagree on the answer). → stays for
 *    you (or the AI backup).
 *
 * Every decision is written to triage_log with its reason and can be undone.
 */
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client";
import {
  acqQuestions,
  chapters,
  questionTopicMappings,
  questions,
  topics,
  triageLog,
} from "../db/schema";
import { fingerprint, jaccard, normalise, shingles } from "./dedupe";
import { ensureUnsortedTopic, examTopics } from "./exam-topics";
import { LocalClassifier, type Labelled } from "./local-classifier";
import { NEEDS_CHECK } from "./parse-questions";
import { approveCandidate } from "./pipeline";
import { UNSORTED_PREFIX } from "./topics";

/** Topic confidence needed to file a question without a person. */
export const TRIAGE_SURE = 0.7;

const DAMAGE_EXTRA = [
  /^An option is empty/,
  /^Only \d options were found/,
  /is not one of the options/,
];

const JUNK_TEXT =
  /\b(roll\s*no|roll number|omr|answer sheet|instructions? (to|for) (the )?candidates?|time allowed|maximum marks|do not write|space for rough work|rough work|signature of|invigilator|question booklet|booklet (no|code|series)|page \d+ of \d+|turn over|p\.?t\.?o)\b/i;

export interface TriageItem {
  candidateId: string;
  rule: "duplicate" | "junk" | "damaged" | "no_answer" | "sorted" | "unsure";
  toState: string;
  toTopicId: string | null;
  reason: string;
  confidence: number | null;
  duplicateOf?: string | null;
}

/** Is this text a real question? Returns why not, or null when it is fine. */
/**
 * Only clear non-questions are rejected: instructions, page headers, text with
 * no words and no choices. Anything that might be a real question with lost
 * parts is held as damaged instead, so nothing real is thrown away.
 */
export function junkReason(stem: string, options: { text: string }[]): string | null {
  const s = stem.trim();
  const words = normalise(s)
    .split(" ")
    .filter((w) => w.length > 1);
  const filled = options.filter((o) => normalise(o.text).length > 0).length;
  if (JUNK_TEXT.test(s) && !/\?/.test(s) && s.length < 400)
    return "It looks like exam instructions or a page header, not a question.";
  if (words.length < 2 && filled < 2) return "There is no question text and no answer choices.";
  return null;
}

/** Real question, but parts are lost: too few choices, choices that became identical, a stub of text. */
export function brokenReason(stem: string, options: { text: string }[]): string | null {
  const filled = options.filter((o) => normalise(o.text).length > 0).length;
  if (filled < 2) return "The answer choices were lost in this copy.";
  const texts = options.map((o) => normalise(o.text)).filter(Boolean);
  if (texts.length >= 2 && new Set(texts).size < texts.length)
    return "Two or more answer choices read the same (symbols lost).";
  const n = normalise(stem);
  // A single word is fine for vocabulary questions ("Pessimist") with real choices.
  const vocab = /^[a-z]{4,}$/.test(n) && options.every((o) => o.text.trim().length >= 3);
  if (n.length < 12 && !vocab) return "The question text is cut down to a few characters.";
  return null;
}

export function damageReason(warnings: string[], options: { text: string }[]): string | null {
  const need = NEEDS_CHECK();
  const w = warnings.find((x) => need.includes(x) || DAMAGE_EXTRA.some((re) => re.test(x)));
  if (w) return w;
  if (options.length < 4) return `Only ${options.length} options were found.`;
  if (options.some((o) => !o.text.trim())) return "An option is empty; check the extraction.";
  return null;
}

const optionSet = (o: { text: string }[]) =>
  new Set(o.map((x) => normalise(x.text)).filter(Boolean));
const overlap = (a: Set<string>, b: Set<string>) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / Math.min(a.size, b.size);
};

interface Comparable {
  id: string;
  fp: string;
  sh: Set<string>;
  opts: Set<string>;
  len: number;
}
const comparable = (id: string, stem: string, options: { text: string }[]): Comparable => ({
  id,
  fp: fingerprint(stem, options),
  sh: shingles(stem),
  opts: optionSet(options),
  len: normalise(stem).length,
});
/** Same question? Same fingerprint, or nearly the same words and the same choices. */
function sameQuestion(a: Comparable, b: Comparable) {
  if (a.fp === b.fp) return true;
  if (Math.min(a.len, b.len) / Math.max(a.len, b.len) < 0.7) return false;
  const j = jaccard(a.sh, b.sh);
  return j >= 0.85 && (overlap(a.opts, b.opts) >= 0.75 || (!a.opts.size && !b.opts.size));
}

/** Build the local sorter from the questions already in the bank. */
export async function buildClassifier(db: Db, examId: string) {
  const refs = await examTopics(db, examId);
  const bank = await db
    .select({
      id: questions.id,
      stem: questions.stem,
      options: questions.options,
      topicId: questions.topicId,
      subjectId: chapters.subjectId,
    })
    .from(questions)
    .innerJoin(topics, eq(topics.id, questions.topicId))
    .innerJoin(chapters, eq(chapters.id, topics.chapterId))
    .where(and(eq(questions.examId, examId), eq(questions.active, true)));
  const labelled: Labelled[] = bank
    .filter((b) => !b.topicId.startsWith(UNSORTED_PREFIX))
    .map((b) => ({
      id: b.id,
      text: `${b.stem} ${(b.options as { text: string }[]).map((o) => o.text).join(" ")}`,
      topicId: b.topicId,
      subjectId: b.subjectId,
    }));
  return { classifier: new LocalClassifier(refs, labelled), labelled, bank, refs };
}

/**
 * How often the sorter agrees with decisions already made by a person, the
 * seed files or an accepted AI check (each question left out of the sorter
 * while it is tested on).
 */
export async function sorterAccuracy(db: Db, examId: string) {
  const { classifier, labelled, bank } = await buildClassifier(db, examId);
  const trusted = await db
    .select({ questionId: questionTopicMappings.questionId })
    .from(questionTopicMappings)
    .where(
      and(
        eq(questionTopicMappings.status, "accepted"),
        inArray(questionTopicMappings.method, ["seed", "reviewer", "ai"]),
      ),
    );
  const ids = new Set(trusted.map((t) => t.questionId));
  const opts = new Map(
    bank.map((b) => [b.id, (b.options as { text: string }[]).map((o) => o.text)]),
  );
  const chapterOf = new Map((await db.select().from(topics)).map((t) => [t.id, t.chapterId]));
  let n = 0;
  let right = 0;
  let sure = 0;
  let sureRight = 0;
  let sureChapter = 0;
  for (const l of labelled) {
    if (!ids.has(l.id)) continue;
    const v = classifier.classify(l.text, l.subjectId, { skipId: l.id, options: opts.get(l.id) });
    n++;
    if (v.topicId === l.topicId) right++;
    if (v.confidence >= TRIAGE_SURE) {
      sure++;
      if (v.topicId === l.topicId) sureRight++;
      if (v.topicId && chapterOf.get(v.topicId) === chapterOf.get(l.topicId)) sureChapter++;
    }
  }
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  return {
    tested: n,
    overall: pct(right, n),
    sureShare: pct(sure, n),
    sureTopic: pct(sureRight, sure),
    sureChapter: pct(sureChapter, sure),
  };
}

/** Decide every waiting question. With dry, nothing changes; the decisions are only logged as a preview. */
export async function runTriage(db: Db, examId: string, opts: { dry: boolean }) {
  const runId = randomUUID();
  const { classifier, bank } = await buildClassifier(db, examId);
  const pending = await db
    .select()
    .from(acqQuestions)
    .where(and(eq(acqQuestions.examId, examId), eq(acqQuestions.state, "pending_review")))
    .orderBy(asc(acqQuestions.createdAt));

  // Everything already decided counts as "known" for duplicate checks.
  const known: Comparable[] = bank.map((b) =>
    comparable(b.id, b.stem, b.options as { text: string }[]),
  );
  const held = await db
    .select({ id: acqQuestions.id, stem: acqQuestions.stem, options: acqQuestions.options })
    .from(acqQuestions)
    .where(
      and(
        eq(acqQuestions.examId, examId),
        inArray(acqQuestions.state, ["needs_answer", "on_hold"]),
      ),
    );
  for (const h of held) known.push(comparable(`cand:${h.id}`, h.stem, h.options));

  // Best copy first, so the duplicate is the worse one.
  const quality = (q: (typeof pending)[number]) =>
    (q.answerKey ? 4 : 0) - q.parseWarnings.length + Math.min(3, q.corroborations);
  const ordered = [...pending].sort((a, b) => quality(b) - quality(a));
  const keptHere: Comparable[] = [];
  const items: TriageItem[] = [];

  for (const q of ordered) {
    const cmp = comparable(q.id, q.stem, q.options);
    const dupBank = known.find((k) => sameQuestion(cmp, k));
    const dupHere = dupBank ? null : keptHere.find((k) => sameQuestion(cmp, k));
    if (dupBank || dupHere) {
      items.push({
        candidateId: q.id,
        rule: "duplicate",
        toState: "duplicate",
        toTopicId: q.topicId,
        reason: dupBank
          ? "The same question is already in your bank."
          : "The same question is waiting twice; the better copy is kept.",
        confidence: null,
        duplicateOf: dupHere?.id ?? (dupBank?.id.startsWith("cand:") ? dupBank.id.slice(5) : null),
      });
      continue;
    }
    keptHere.push(cmp);

    const junk = junkReason(q.stem, q.options);
    if (junk) {
      items.push({
        candidateId: q.id,
        rule: "junk",
        toState: "rejected",
        toTopicId: q.topicId,
        reason: junk,
        confidence: null,
      });
      continue;
    }

    const text = `${q.stem} ${q.options.map((o) => o.text).join(" ")}`;
    const subject = q.subjectId ?? q.printedSubject ?? null;
    const v = classifier.classify(text, subject, { options: q.options.map((o) => o.text) });
    const sure = v.topicId && v.confidence >= TRIAGE_SURE ? v.topicId : null;
    const topicNote = sure
      ? `Topic: ${v.why || "clear match"} (${Math.round(v.confidence * 100)}% sure).`
      : "Topic unsure.";

    const damage = brokenReason(q.stem, q.options) ?? damageReason(q.parseWarnings, q.options);
    if (damage) {
      items.push({
        candidateId: q.id,
        rule: "damaged",
        toState: "on_hold",
        toTopicId: sure ?? q.topicId,
        reason: `Damaged copy: ${damage}`,
        confidence: v.confidence,
      });
      continue;
    }

    if (!q.answerKey) {
      items.push({
        candidateId: q.id,
        rule: "no_answer",
        toState: "needs_answer",
        toTopicId: sure ?? null,
        reason: `No answer in the source; waits for an answer key. ${topicNote}`,
        confidence: v.confidence,
      });
      continue;
    }

    const answers = new Set([q.answerKey, ...q.variants.map((x) => x.answerKey).filter(Boolean)]);
    if (answers.size > 1) {
      items.push({
        candidateId: q.id,
        rule: "unsure",
        toState: "pending_review",
        toTopicId: sure ?? q.topicId,
        reason: `Sources disagree on the answer (${[...answers].join(" or ")}).`,
        confidence: v.confidence,
      });
      continue;
    }
    if (!q.options.some((o) => o.key === q.answerKey)) {
      items.push({
        candidateId: q.id,
        rule: "damaged",
        toState: "on_hold",
        toTopicId: sure ?? q.topicId,
        reason: `Damaged copy: answer ${q.answerKey} is not one of the options.`,
        confidence: v.confidence,
      });
      continue;
    }
    if (sure) {
      items.push({
        candidateId: q.id,
        rule: "sorted",
        toState: "approved",
        toTopicId: sure,
        reason: `Clean question with its source answer. ${topicNote}`,
        confidence: v.confidence,
      });
    } else {
      const second = v.second ? ` or ${v.second}` : "";
      items.push({
        candidateId: q.id,
        rule: "unsure",
        toState: "pending_review",
        toTopicId: v.topicId,
        reason: v.topicId
          ? `Topic unsure: probably ${v.topicId}${second} (${Math.round(v.confidence * 100)}%).`
          : "Topic unsure: no clue words matched.",
        confidence: v.confidence,
      });
    }
  }

  // Write the log; apply unless this is a preview.
  const byId = new Map(pending.map((p) => [p.id, p]));
  // The log row is written before the change, so a run cut off midway can still be undone.
  for (const it of items) {
    const q = byId.get(it.candidateId)!;
    const act = !opts.dry && it.rule !== "unsure";
    if (act && it.toState === "needs_answer" && !it.toTopicId)
      it.toTopicId = await ensureUnsortedTopic(db, examId, q.subjectId);
    const [log] = await db
      .insert(triageLog)
      .values({
        runId,
        candidateId: q.id,
        fromState: q.state,
        toState: it.toState,
        fromTopicId: q.topicId,
        toTopicId: it.toTopicId,
        rule: it.rule,
        reason: it.reason,
        confidence: it.confidence,
        dry: opts.dry,
      })
      .returning({ id: triageLog.id });
    if (!act) continue;
    if (it.toState === "approved") {
      const questionId = await approveCandidate(db, q.id, {
        topicId: it.toTopicId ?? undefined,
        verified: false,
      });
      await db.update(triageLog).set({ questionId }).where(eq(triageLog.id, log!.id));
    } else {
      await db
        .update(acqQuestions)
        .set({
          state: it.toState as "needs_answer" | "duplicate" | "rejected" | "on_hold",
          topicId: it.toTopicId,
          ...(it.rule === "duplicate" ? { duplicateOf: it.duplicateOf ?? q.duplicateOf } : {}),
        })
        .where(eq(acqQuestions.id, q.id));
    }
  }
  return { runId, ...summarise(items.map((i) => i.rule)), dry: opts.dry };
}

export function summarise(rules: string[]) {
  const c = (r: string) => rules.filter((x) => x === r).length;
  return {
    total: rules.length,
    duplicate: c("duplicate"),
    junk: c("junk"),
    damaged: c("damaged"),
    noAnswer: c("no_answer"),
    sorted: c("sorted"),
    unsure: c("unsure"),
  };
}

/** Put every question a run moved back where it was. */
export async function undoTriage(db: Db, runId: string) {
  const rows = await db
    .select()
    .from(triageLog)
    .where(
      and(
        eq(triageLog.runId, runId),
        isNull(triageLog.undoneAt),
        eq(triageLog.dry, false),
        ne(triageLog.rule, "unsure"),
      ),
    );
  for (const r of rows) {
    await db.transaction(async (tx) => {
      if (r.questionId)
        await tx.update(questions).set({ active: false }).where(eq(questions.id, r.questionId));
      await tx
        .update(acqQuestions)
        .set({
          state: r.fromState as "pending_review",
          topicId: r.fromTopicId,
          ...(r.questionId ? { questionId: null } : {}),
        })
        .where(eq(acqQuestions.id, r.candidateId));
      await tx.update(triageLog).set({ undoneAt: new Date() }).where(eq(triageLog.id, r.id));
    });
  }
  return { undone: rows.length };
}

/** Latest runs, newest first, with counts. */
export async function triageRuns(db: Db, limit = 5) {
  return db
    .select({
      runId: triageLog.runId,
      at: sql<string>`min(${triageLog.at})`,
      dry: sql<boolean>`bool_and(${triageLog.dry})`,
      undone: sql<number>`count(${triageLog.undoneAt})::int`,
      total: sql<number>`count(*)::int`,
      duplicate: sql<number>`count(*) filter (where ${triageLog.rule} = 'duplicate')::int`,
      junk: sql<number>`count(*) filter (where ${triageLog.rule} = 'junk')::int`,
      damaged: sql<number>`count(*) filter (where ${triageLog.rule} = 'damaged')::int`,
      noAnswer: sql<number>`count(*) filter (where ${triageLog.rule} = 'no_answer')::int`,
      sorted: sql<number>`count(*) filter (where ${triageLog.rule} = 'sorted')::int`,
      unsure: sql<number>`count(*) filter (where ${triageLog.rule} = 'unsure')::int`,
    })
    .from(triageLog)
    .groupBy(triageLog.runId)
    .orderBy(sql`min(${triageLog.at}) desc`)
    .limit(limit);
}
