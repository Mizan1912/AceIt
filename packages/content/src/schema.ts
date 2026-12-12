import { z } from "zod";
import {
  PATTERN_STATUSES,
  PROVENANCE_CLASSES,
  SOURCE_KINDS,
  VERIFICATION_STATUSES,
} from "@studyos/shared";

const id = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "ids are lowercase words joined by hyphens");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dates are YYYY-MM-DD");
const verification = z.enum(VERIFICATION_STATUSES);

/** Fields every exam fact carries so the app can show where it came from. */
const provenanceFields = {
  sourceIds: z.array(id).min(1, "every fact needs at least one source"),
  verificationStatus: verification,
  lastCheckedAt: isoDate,
  notes: z.string().optional(),
};

export const sourceSchema = z.object({
  id,
  title: z.string().min(1),
  url: z.url(),
  publisher: z.string().min(1),
  kind: z.enum(SOURCE_KINDS),
  accessedAt: isoDate,
  /** The date the source itself was published, when it says (EXAM-10). */
  publishedOn: isoDate.optional(),
  /** Who keeps this entry up to date (EXAM-10). */
  maintainer: z.string().optional(),
  notes: z.string().optional(),
});
export const sourcesFileSchema = z.object({ sources: z.array(sourceSchema).min(1) });

export const examSchema = z.object({
  id,
  shortName: z.string(),
  name: z.string(),
  authority: z.object({ name: z.string(), url: z.url() }),
  description: z.string(),
  programmes: z.array(z.object({ id, name: z.string() })),
  ...provenanceFields,
});

const markingSchema = z.object({
  marksPerCorrect: z.number().positive(),
  negativePerWrong: z.number().min(0),
});

export const patternSectionSchema = z.object({
  id,
  subjectId: id,
  name: z.string(),
  questionCount: z.number().int().positive(),
  marking: markingSchema,
});

export const patternSchema = z
  .object({
    id,
    examId: id,
    year: z.number().int().min(2000).max(2100),
    status: z.enum(PATTERN_STATUSES),
    appliesTo: z.array(id).default([]),
    mode: z.string().optional(),
    language: z.string().optional(),
    durationMinutes: z.number().int().positive().optional(),
    sections: z.array(patternSectionSchema).default([]),
    ...provenanceFields,
  })
  .superRefine((p, ctx) => {
    if (p.status === "announced") {
      if (!p.durationMinutes)
        ctx.addIssue({ code: "custom", message: "announced patterns need durationMinutes" });
      if (p.sections.length === 0)
        ctx.addIssue({ code: "custom", message: "announced patterns need sections" });
    } else if (p.sections.length > 0) {
      ctx.addIssue({
        code: "custom",
        message:
          "a not_yet_announced pattern must not carry sections: never copy last year forward",
      });
    }
  });

export const eligibilityFactSchema = z.object({
  id,
  programmeIds: z.array(id).min(1),
  category: z.enum(["academic", "age", "medical", "other"]),
  statement: z.string().min(1),
  ...provenanceFields,
});
export const eligibilityFileSchema = z.object({
  examId: id,
  year: z.number().int(),
  facts: z.array(eligibilityFactSchema),
});

export const topicSchema = z.strictObject({
  id,
  name: z.string(),
  /** App-authored explanation of what this topic covers. Never shown as official text. */
  summary: z.string(),
});

export const chapterSchema = z.strictObject({
  id,
  /** Wording as it appears in the syllabus source. */
  name: z.string(),
  topics: z.array(topicSchema).min(1),
});

export const subjectSchema = z.strictObject({
  id,
  name: z.string(),
  chapters: z.array(chapterSchema).min(1),
});

export const syllabusSchema = z.object({
  id,
  examId: id,
  year: z.number().int(),
  appliesTo: z.array(id).default([]),
  subjects: z.array(subjectSchema).min(1),
  ...provenanceFields,
});

export const questionSchema = z
  .object({
    id,
    topicId: id,
    type: z.literal("mcq_single").default("mcq_single"),
    stem: z.string().min(1),
    options: z
      .array(z.object({ key: z.string().regex(/^[A-F]$/), text: z.string().min(1) }))
      .min(2)
      .max(6),
    answerKey: z.string().regex(/^[A-F]$/),
    explanation: z.string().optional(),
    difficulty: z.enum(["easy", "medium", "hard"]).optional(),
    provenance: z.object({
      class: z.enum(PROVENANCE_CLASSES),
      sourceIds: z.array(id).default([]),
      /** Exam year and session, for actual PYQs and official samples. */
      year: z.number().int().optional(),
      session: z.string().optional(),
      licence: z.string().optional(),
      author: z.string().optional(),
      notes: z.string().optional(),
    }),
    verificationStatus: verification,
  })
  .superRefine((q, ctx) => {
    const keys = q.options.map((o) => o.key);
    if (new Set(keys).size !== keys.length) {
      ctx.addIssue({ code: "custom", message: "option keys must be unique" });
    }
    if (!keys.includes(q.answerKey)) {
      ctx.addIssue({
        code: "custom",
        message: `answerKey ${q.answerKey} is not one of the options`,
      });
    }
    const cls = q.provenance.class;
    if (
      (cls === "actual_pyq" || cls === "official_sample") &&
      q.provenance.sourceIds.length === 0
    ) {
      ctx.addIssue({
        code: "custom",
        message: `${cls} questions need source evidence (sourceIds)`,
      });
    }
    if (cls === "actual_pyq" && !q.provenance.year) {
      ctx.addIssue({ code: "custom", message: "actual_pyq questions need the exam year" });
    }
  });
export const questionsFileSchema = z.object({ questions: z.array(questionSchema) });

export type Source = z.infer<typeof sourceSchema>;
export type Exam = z.infer<typeof examSchema>;
export type Pattern = z.infer<typeof patternSchema>;
export type PatternSection = z.infer<typeof patternSectionSchema>;
export type EligibilityFile = z.infer<typeof eligibilityFileSchema>;
export type EligibilityFact = z.infer<typeof eligibilityFactSchema>;
export type Syllabus = z.infer<typeof syllabusSchema>;
export type Subject = z.infer<typeof subjectSchema>;
export type Question = z.infer<typeof questionSchema>;
