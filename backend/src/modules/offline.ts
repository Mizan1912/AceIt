/**
 * Offline practice pack: questions with their answers, downloaded to the phone
 * so practice works with no connection. Answers given offline are sent back
 * later through the normal practice endpoints, so they count like any other.
 */
import type { FastifyInstance } from "fastify";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { parse } from "../lib/http";
import { requireProfile } from "../lib/user";

type Row = Record<string, unknown>;
async function rows<T = Row>(db: Db, q: ReturnType<typeof sql>): Promise<T[]> {
  const r = (await db.execute(q)) as unknown as { rows?: T[] } | T[];
  return Array.isArray(r) ? r : (r.rows ?? []);
}

export function offlineRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/offline/pack", async (req) => {
    const p = await requireProfile(db);
    const { count } = parse(
      z.object({ count: z.coerce.number().int().min(10).max(300).default(100) }),
      req.query,
    );
    // Due mistakes first, then topics already being practised, then the rest of the bank.
    const list = await rows<{
      id: string;
      stem: string;
      options: { key: string; text: string }[];
      answer_key: string;
      explanation: string | null;
      topic_id: string;
      topic: string;
      subject: string;
      reason: string;
    }>(
      db,
      sql`select q.id, q.stem, q.options, q.answer_key, q.explanation, q.topic_id,
            t.name as topic, regexp_replace(s.name, ' [(].*$', '') as subject,
            case when m.id is not null then 'mistake'
                 when tp.status in ('practising', 'learning', 'revision_due') then 'practising'
                 else 'mixed' end as reason
          from questions q
          join topics t on t.id = q.topic_id
          join chapters c on c.id = t.chapter_id
          join subjects s on s.id = c.subject_id
          left join student_mistakes m on m.question_id = q.id and m.user_id = ${p.id}
            and m.status in ('open', 'recurring') and m.due_at <= now() + interval '1 day'
          left join topic_progress tp on tp.topic_id = q.topic_id and tp.user_id = ${p.id}
          where q.exam_id = ${p.examId} and q.active
            and q.verification_status in ('unverified', 'pending_review', 'verified')
          order by (m.id is null), (tp.status is null or tp.status in ('not_started', 'mastered')), random()
          limit ${count}`,
    );
    return {
      downloadedAt: new Date().toISOString(),
      questions: list.map((q) => ({
        id: q.id,
        stem: q.stem,
        options: q.options,
        answerKey: q.answer_key,
        explanation: q.explanation,
        topicId: q.topic_id,
        topic: q.topic,
        subject: q.subject,
        reason: q.reason,
      })),
    };
  });
}
