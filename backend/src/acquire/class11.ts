/**
 * pnpm acquire class11 [--exam imu-cet] [--limit 500] [--dry]
 *
 * Careful re-sort after the Class 11 chapters were added to the syllabus.
 * Keyword matching alone moved too much (a "work function" question went to
 * "Work, energy and power"), so it only finds candidates here:
 *
 * 1. Keywords: a bank question in physics, chemistry or maths whose top
 *    matches include a Class 11 topic is a candidate.
 * 2. AI: asked one narrow question, "does it belong to its current topic (A),
 *    to one of the Class 11 topics of its subject (listed), or none?", with a
 *    confidence.
 * 3. Only a Class 11 answer with confidence >= 0.85 moves (an AI mapping, accepted with the
 *    reviewer "Class 11 re-sort"; the old mapping is kept as superseded).
 *    "B" with lower confidence, or "neither", goes to the review queue with a
 *    proposed mapping. "A" stays where it is.
 *
 * A CSV of every decision is written to backups/ for checking. --dry decides
 * and writes the CSV but changes nothing.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  acqQuestions,
  chapters,
  questionTopicMappings,
  questions,
  taxonomyReviewQueue,
  topics,
} from "../db/schema";
import { chat } from "../lib/ai";
import { allowedProviders, preferencesOf } from "../modules/ai-tutor";
import { acceptMapping, loadTaxonomy } from "../modules/classify";
import { examTopics } from "./exam-topics";
import { TopicMapper } from "./topics";

const SUBJECTS = new Set(["physics", "chemistry", "mathematics"]);
const isClass11 = (id: string) => /^(phy|chem|math)11-/.test(id);
const MOVE_AT = 0.85;

export interface Class11Result {
  checked: number;
  candidates: number;
  moved: number;
  toReview: number;
  stayed: number;
  failed: number;
  csv: string;
}

export async function resortClass11(
  db: Db,
  examId: string,
  opts: { limit?: number; dry?: boolean; log?: (m: string) => void } = {},
): Promise<Class11Result> {
  const log = opts.log ?? console.log;
  const refs = await examTopics(db, examId);
  const mapper = new TopicMapper(refs);
  const ref = new Map(refs.map((r) => [r.id, r]));
  const tax = await loadTaxonomy(db, examId);
  const node = new Map(tax.nodes.map((n) => [n.topicId, n]));
  const allowed = allowedProviders(await preferencesOf(db));

  const rows = await db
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

  const candidates = rows
    .filter((q) => SUBJECTS.has(q.subjectId) && !isClass11(q.topicId))
    .map((q) => {
      const text = `${q.stem} ${q.options.map((o) => o.text).join(" ")}`;
      const top = mapper.rank(text, q.subjectId, 3);
      const c11 = top.find((t) => isClass11(t.topicId) && t.score >= 25);
      return c11 ? { ...q, target: c11.topicId as string, kwScore: c11.score } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .slice(0, opts.limit ?? 1000);
  log(`${rows.length} questions checked, ${candidates.length} could belong to a Class 11 chapter.`);

  const class11Of = new Map<string, string[]>();
  for (const r of refs)
    if (isClass11(r.id)) class11Of.set(r.subjectId, [...(class11Of.get(r.subjectId) ?? []), r.id]);
  const describe = (id: string) => {
    const r = ref.get(id);
    return r ? `${r.chapterName} > ${r.name}: ${r.summary.slice(0, 180)}` : id;
  };
  const out: string[] = [
    "question_id,from_topic,to_topic,keyword_score,ai_choice,ai_confidence,decision",
  ];
  const res = { moved: 0, toReview: 0, stayed: 0, failed: 0 };

  for (const [i, q] of candidates.entries()) {
    // A = where it is now; 1..n = every Class 11 topic of its subject.
    const options = class11Of.get(q.subjectId) ?? [];
    const prompt =
      `Exam question (${q.subjectId}):\n${q.stem}\n` +
      (q.options.length
        ? `Options: ${q.options.map((o) => `${o.key}) ${o.text}`).join(" | ")}\n`
        : "") +
      `\nWhich syllabus topic does it test?\nA = ${describe(q.topicId)}\n` +
      options.map((id, k) => `${k + 1} = ${describe(id)}`).join("\n") +
      `\nN = none of these\n\nReply with JSON only: {"choice":"A" or a number or "N","confidence":0..1}`;
    let choice: "A" | "B" | "N" | null = null;
    let conf = 0;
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
        { tier: "large", maxTokens: 800, cache: false, allowed },
      );
      const m = /\{[\s\S]*\}/.exec(r.text);
      const j = m ? (JSON.parse(m[0]) as { choice?: string | number; confidence?: number }) : {};
      const c = String(j.choice ?? "")
        .trim()
        .toUpperCase();
      const k = Number(c);
      if (c === "A" || c === "N") choice = c;
      else if (Number.isInteger(k) && k >= 1 && k <= options.length) {
        choice = "B";
        q.target = options[k - 1]!;
      }
      conf = typeof j.confidence === "number" ? Math.max(0, Math.min(1, j.confidence)) : 0;
    } catch (e) {
      log(`  AI failed on one question: ${(e as Error).message.slice(0, 120)}`);
    }
    // Free AI plans allow a few requests a minute: keep a steady pace.
    await new Promise((r) => setTimeout(r, 1500));

    let decision: string;
    if (!choice) {
      res.failed++;
      decision = "ai-failed";
    } else if (choice === "A") {
      res.stayed++;
      decision = "stays";
    } else {
      const move = choice === "B" && conf >= MOVE_AT;
      const n = node.get(q.target);
      decision = move ? "moved" : "review";
      if (move) res.moved++;
      else res.toReview++;
      if (!opts.dry && n) {
        const [m] = await db
          .insert(questionTopicMappings)
          .values({
            questionId: q.id,
            syllabusVersionId: tax.syllabusVersionId,
            subjectId: n.subjectId,
            chapterId: n.chapterId,
            primaryTopicId: q.target,
            confidence: conf,
            band: conf >= MOVE_AT ? "high" : conf >= 0.6 ? "medium" : "low",
            rationale:
              choice === "B"
                ? "Class 11 re-sort: keywords pointed to Class 11 and the AI chose this topic"
                : "Class 11 re-sort: AI said neither the current topic nor this one fits",
            method: "ai",
            status: "proposed",
          })
          .returning({ id: questionTopicMappings.id });
        if (move) {
          await acceptMapping(
            db,
            m!.id,
            "Class 11 re-sort",
            `AI ${conf.toFixed(2)}, keywords ${q.kwScore}`,
          );
          await db
            .update(acqQuestions)
            .set({ topicId: q.target })
            .where(eq(acqQuestions.questionId, q.id));
        } else {
          await db.insert(taxonomyReviewQueue).values({
            questionId: q.id,
            mappingId: m!.id,
            reason:
              choice === "B"
                ? `Class 11 re-sort: probably ${n.topic} (AI ${conf.toFixed(2)}), please check`
                : `Class 11 re-sort: AI thinks neither ${q.topicId} nor ${q.target} fits`,
          });
        }
      }
    }
    out.push(
      [q.id, q.topicId, q.target, q.kwScore, choice ?? "", conf.toFixed(2), decision].join(","),
    );
    if ((i + 1) % 25 === 0) log(`  ${i + 1}/${candidates.length} done`);
  }

  const dir = join(process.cwd(), "..", "backups");
  mkdirSync(dir, { recursive: true });
  const csv = join(
    dir,
    `class11-resort-${opts.dry ? "dry-" : ""}${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.csv`,
  );
  writeFileSync(csv, out.join("\n"));
  return { checked: rows.length, candidates: candidates.length, ...res, csv };
}
