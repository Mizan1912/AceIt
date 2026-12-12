/**
 * Rebuild the question bank from every stored source with the current
 * pipeline ("retire and retake").
 *
 * Nothing is hard-deleted:
 * - the waiting/approved candidates are copied to acq_questions_retired_<stamp>
 *   before they are cleared, so every earlier decision can be looked up;
 * - bank questions collected from sources are retired (active = false), so
 *   attempts, mistakes and flashcards that point at them stay valid;
 * - uploaded files, fetched pages and PDFs, and "actual paper" declarations
 *   are kept and read again.
 * Your own review decisions are carried over to the re-read questions (an
 * answer you set, a question you rejected). Undo: restore the backup taken
 * before the rebuild (pg_restore --clean).
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { acqQuestions, questions } from "../db/schema";
import {
  approveCandidate,
  passesGate,
  qualitySweep,
  rejectCandidate,
  reparseAll,
} from "./pipeline";

export async function rebuildBank(db: Db, examId: string, log = console.log) {
  const stamp = new Date().toISOString().slice(0, 16).replace(/\D/g, "");
  const archive = `acq_questions_retired_${stamp}`;
  await db.execute(
    sql.raw(
      `create table ${archive} as select * from acq_questions where exam_id = '${examId.replace(/'/g, "")}'`,
    ),
  );
  const old = (await db.execute(sql.raw(`select * from ${archive}`))) as unknown as
    { rows: Record<string, unknown>[] } | Record<string, unknown>[];
  const oldRows = (Array.isArray(old) ? old : old.rows) as {
    source_id: string;
    question_number: string | null;
    section_heading: string | null;
    state: string;
    answer_key: string | null;
    answer_evidence: string | null;
    reviewed_at: string | null;
    stem: string;
  }[];
  const retired = await db
    .update(questions)
    .set({ active: false })
    .where(
      and(
        eq(questions.examId, examId),
        eq(questions.active, true),
        sql`${questions.id} like 'acq-%'`,
      ),
    )
    .returning({ id: questions.id });
  await db.delete(acqQuestions).where(eq(acqQuestions.examId, examId));
  log(
    `Archived ${oldRows.length} candidate(s) to ${archive}; retired ${retired.length} bank question(s).`,
  );

  const stats = await reparseAll(db, examId, log, { autoApprove: true });

  // Carry over decisions a person made on the old copies.
  const reviewed = oldRows.filter((r) => r.reviewed_at && r.question_number);
  let answers = 0;
  let rejected = 0;
  for (const r of reviewed) {
    const [now] = await db
      .select()
      .from(acqQuestions)
      .where(
        and(
          eq(acqQuestions.sourceId, r.source_id),
          eq(acqQuestions.questionNumber, r.question_number!),
          r.section_heading
            ? eq(acqQuestions.sectionHeading, r.section_heading)
            : isNull(acqQuestions.sectionHeading),
        ),
      )
      .limit(1);
    if (!now || now.state === "approved") continue;
    if (r.state === "rejected") {
      await rejectCandidate(db, now.id);
      rejected++;
    } else if (r.answer_key && !now.answerKey && now.options.some((o) => o.key === r.answer_key)) {
      await db
        .update(acqQuestions)
        .set({
          answerKey: r.answer_key,
          answerEvidence: "set by you in review (before the rebuild)",
        })
        .where(eq(acqQuestions.id, now.id));
      answers++;
      if (
        passesGate({ answerKey: r.answer_key, options: now.options, warnings: now.parseWarnings })
      )
        await approveCandidate(db, now.id, { verified: true });
    }
  }
  const sweep = await qualitySweep(db, examId);
  const counts = (await db.execute(
    sql`select state, count(*)::int as n from acq_questions where exam_id = ${examId} group by state`,
  )) as unknown as { rows: { state: string; n: number }[] } | { state: string; n: number }[];
  const byState = Object.fromEntries(
    (Array.isArray(counts) ? counts : counts.rows).map((r) => [r.state, r.n]),
  );
  const act = (await db.execute(
    sql`select count(*)::int as active from questions where exam_id = ${examId} and active and id like 'acq-%'`,
  )) as unknown as { rows: { active: number }[] } | { active: number }[];
  const active = (Array.isArray(act) ? act : act.rows)[0]?.active ?? 0;
  return {
    archive,
    retired: retired.length,
    reread: stats,
    carriedOver: { answers, rejected },
    pulledByGate: sweep.pulled,
    candidates: byState,
    bankFromSources: active,
  };
}
