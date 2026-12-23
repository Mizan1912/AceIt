/**
 * Answers for questions whose source printed none.
 *
 * 1. Script first: the same question already answered in your bank (or in
 *    another waiting copy) gives its answer.
 * 2. AI backup: two different AI services solve it separately. The answer is
 *    kept only when both pick the same option and it is one of the options.
 *    Otherwise the question stays under "Answer needed".
 *
 * Answers found this way are labelled as not from the paper ("ai_agreed" or
 * the matching question), the question stays unverified, and every change
 * is logged in triage_log so a run can be undone.
 */
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client";
import { acqQuestions, questions, triageLog } from "../db/schema";
import { chat, configuredProviders } from "../lib/ai";
import { allowedProviders, preferencesOf } from "../modules/ai-tutor";
import { jaccard, normalise, shingles } from "./dedupe";
import { NEEDS_CHECK } from "./parse-questions";
import { approveCandidate } from "./pipeline";

type Opt = { key: string; text: string };

export interface AiAnswer {
  key: string | null;
  why: string;
  provider: string;
  limited?: boolean;
}

/** Ask one AI service (only that one) to solve the question. */
export async function solveWith(provider: string, stem: string, options: Opt[]): Promise<AiAnswer> {
  const prompt =
    `Solve this exam question (Indian Maritime University entrance test, Class 11-12 level).\n\n` +
    `${stem}\n\n${options.map((o) => `${o.key}) ${o.text}`).join("\n")}\n\n` +
    `Work it out carefully. If the question is unreadable or no option is right, say "unsure".\n` +
    `Reply with JSON only: {"answer":"${options.map((o) => o.key).join('" or "')}" or "unsure","why":"one or two short sentences"}`;
  try {
    const r = await chat(
      [
        {
          role: "system",
          content:
            "You are a careful teacher solving multiple-choice exam questions. Check your work. Reply with one JSON object only.",
        },
        { role: "user", content: prompt },
      ],
      // No cache: each service must really answer on its own.
      { tier: "large", maxTokens: 1500, cache: false, allowed: [provider] },
    );
    const m = /\{[\s\S]*\}/.exec(r.text);
    const j = m ? (JSON.parse(m[0]) as { answer?: string; why?: string }) : {};
    const a = String(j.answer ?? "")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z]/g, "");
    const key = options.some((o) => o.key === a) ? a : null;
    return { key, why: String(j.why ?? "").slice(0, 300), provider: r.provider };
  } catch (e) {
    const msg = (e as Error).message;
    return {
      key: null,
      why: msg.slice(0, 160),
      provider,
      limited: /free limit|429|quota|ai_off|not allowed/i.test(msg),
    };
  }
}

/** Questions waiting for an answer whose text reads cleanly. */
async function waiting(db: Db, examId: string, retry: boolean) {
  const rows = await db
    .select()
    .from(acqQuestions)
    .where(
      and(
        eq(acqQuestions.examId, examId),
        eq(acqQuestions.state, "needs_answer"),
        isNull(acqQuestions.answerKey),
      ),
    );
  const need = NEEDS_CHECK();
  const tried = retry
    ? new Set<string>()
    : new Set(
        (
          await db
            .select({ id: triageLog.candidateId })
            .from(triageLog)
            .where(eq(triageLog.rule, "answer_unsure"))
        ).map((r) => r.id),
      );
  return rows.filter(
    (q) =>
      !tried.has(q.id) &&
      q.options.length >= 4 &&
      q.options.every((o) => o.text.trim()) &&
      !q.parseWarnings.some((w) => need.includes(w)),
  );
}

/** Two cloud services to ask, in order of preference. */
async function twoProviders(db: Db) {
  const allowed = new Set(allowedProviders(await preferencesOf(db)));
  return configuredProviders()
    .filter((p) => !p.local && allowed.has(p.id))
    .map((p) => p.id)
    .slice(0, 3);
}

export async function fillAnswers(
  db: Db,
  examId: string,
  opts: { limit?: number; retry?: boolean; log?: (m: string) => void } = {},
) {
  if (busy)
    return {
      runId: null,
      checked: 0,
      fromBank: 0,
      byAi: 0,
      unsure: 0,
      stoppedAtLimit: false,
      left: -1,
    };
  busy = true;
  try {
    return await fillRun(db, examId, opts);
  } finally {
    busy = false;
  }
}
let busy = false;

async function fillRun(
  db: Db,
  examId: string,
  opts: { limit?: number; retry?: boolean; log?: (m: string) => void },
) {
  const runId = randomUUID();
  const log = opts.log ?? (() => {});
  const todo = (await waiting(db, examId, !!opts.retry)).slice(0, opts.limit ?? 1000);
  const n = { checked: 0, fromBank: 0, byAi: 0, unsure: 0, stoppedAtLimit: false };

  // 1. Script: the same question already answered somewhere.
  const answered = await db
    .select({ stem: questions.stem, options: questions.options, answerKey: questions.answerKey })
    .from(questions)
    .where(and(eq(questions.examId, examId), isNotNull(questions.answerKey)));
  const known = answered.map((a) => ({
    sh: shingles(a.stem),
    opts: (a.options as Opt[]).map((o) => normalise(o.text)),
    key: a.answerKey,
    options: a.options as Opt[],
  }));
  const providers = await twoProviders(db);
  let limited = new Set<string>();

  for (const q of todo) {
    n.checked++;
    const sh = shingles(q.stem);
    const mine = q.options.map((o) => normalise(o.text));
    let key: string | null = null;
    let evidence = "";
    let rule = "";
    let aiWhy = "";
    for (const k of known) {
      if (jaccard(sh, k.sh) < 0.85) continue;
      // Same choices (perhaps in another order): map the answer by its text.
      const text = normalise(k.options.find((o) => o.key === k.key)?.text ?? "");
      const i = text ? mine.indexOf(text) : -1;
      if (i >= 0 && k.opts.filter((t) => mine.includes(t)).length >= 3) {
        key = q.options[i]!.key;
        evidence = "same question already answered in your bank";
        rule = "answer_bank";
        break;
      }
    }

    // 2. AI backup: two different services must agree.
    if (!key) {
      const free = providers.filter((p) => !limited.has(p));
      if (free.length < 2) {
        n.stoppedAtLimit = true;
        break;
      }
      const a = await solveWith(free[0]!, q.stem, q.options);
      if (a.limited) limited.add(free[0]!);
      const b = a.key ? await solveWith(free[1]!, q.stem, q.options) : null;
      if (b?.limited) limited.add(free[1]!);
      if (a.limited || b?.limited) {
        // Try this question again with the next pair.
        n.checked--;
        todo.push(q);
        if (providers.filter((p) => !limited.has(p)).length < 2) {
          n.stoppedAtLimit = true;
          break;
        }
        continue;
      }
      if (a.key && b?.key === a.key) {
        key = a.key;
        evidence = `${a.provider} and ${b.provider} agreed. ${a.why}`;
        aiWhy = a.why;
        rule = "answer_ai";
      } else {
        n.unsure++;
        await db.insert(triageLog).values({
          runId,
          candidateId: q.id,
          fromState: q.state,
          toState: q.state,
          fromTopicId: q.topicId,
          toTopicId: q.topicId,
          rule: "answer_unsure",
          reason: a.key
            ? `The two AI services disagreed (${a.key} vs ${b?.key ?? "unsure"}).`
            : "The AI could not work out an answer.",
        });
        await new Promise((r) => setTimeout(r, 4000));
        continue;
      }
      await new Promise((r) => setTimeout(r, 4000));
    }

    const [row] = await db
      .insert(triageLog)
      .values({
        runId,
        candidateId: q.id,
        fromState: q.state,
        toState: "approved",
        fromTopicId: q.topicId,
        toTopicId: q.topicId,
        rule,
        reason: `Answer ${key}: ${evidence}`.slice(0, 500),
      })
      .returning({ id: triageLog.id });
    await db
      .update(acqQuestions)
      .set({
        answerKey: key,
        answerOrigin: rule === "answer_ai" ? "ai_agreed" : "bank_match",
        explanation:
          q.explanation ??
          (rule === "answer_ai"
            ? `Answer worked out by AI (two services agreed); not printed in the paper. ${aiWhy}`
            : null),
        answerSetAt: new Date(),
        answerEvidence:
          rule === "answer_ai"
            ? `Worked out by two AI services that agreed (not from the paper): ${evidence}`.slice(
                0,
                600,
              )
            : "Same question already answered in your bank (not from this paper).",
        parseWarnings: q.parseWarnings.filter((w) => !/no answer/i.test(w)),
      })
      .where(eq(acqQuestions.id, q.id));
    const questionId = await approveCandidate(db, q.id, { verified: false });
    await db.update(triageLog).set({ questionId }).where(eq(triageLog.id, row!.id));
    if (rule === "answer_ai") n.byAi++;
    else n.fromBank++;
    if (n.checked % 20 === 0) log(`answers: ${n.checked} checked, ${n.byAi + n.fromBank} found`);
  }
  limited = new Set();
  return { runId, ...n, left: (await waiting(db, examId, true)).length };
}

/** How often the two-AI method matches answers printed in your papers (a sample). */
export async function answerAccuracy(db: Db, examId: string, sample = 30) {
  const rows = await db
    .select({ stem: acqQuestions.stem, options: acqQuestions.options, key: acqQuestions.answerKey })
    .from(acqQuestions)
    .where(
      and(
        eq(acqQuestions.examId, examId),
        eq(acqQuestions.answerOrigin, "printed"),
        eq(acqQuestions.state, "approved"),
      ),
    )
    .orderBy(sql`random()`)
    .limit(sample);
  const providers = await twoProviders(db);
  let agreed = 0;
  let agreedRight = 0;
  let tested = 0;
  for (const r of rows) {
    if (!r.key || providers.length < 2) continue;
    const a = await solveWith(providers[0]!, r.stem, r.options);
    const b = a.key ? await solveWith(providers[1]!, r.stem, r.options) : null;
    if (a.limited || b?.limited) break;
    tested++;
    if (a.key && b?.key === a.key) {
      agreed++;
      if (a.key === r.key) agreedRight++;
    }
    await new Promise((res) => setTimeout(res, 1200));
  }
  return { tested, agreed, agreedRight };
}

/** Undo: the answer goes, the question returns to "Answer needed". */
export async function undoAnswers(db: Db, runId: string) {
  const rows = await db
    .select()
    .from(triageLog)
    .where(
      and(
        eq(triageLog.runId, runId),
        isNull(triageLog.undoneAt),
        sql`${triageLog.rule} in ('answer_ai', 'answer_bank', 'answer_claude')`,
      ),
    );
  for (const r of rows) {
    if (r.questionId)
      await db.update(questions).set({ active: false }).where(eq(questions.id, r.questionId));
    await db
      .update(acqQuestions)
      .set({
        state: (r.fromState as "needs_answer") || "needs_answer",
        answerKey: null,
        answerOrigin: null,
        answerEvidence: null,
      })
      .where(eq(acqQuestions.id, r.candidateId));
    await db.update(triageLog).set({ undoneAt: new Date() }).where(eq(triageLog.id, r.id));
  }
  return { undone: rows.length };
}
