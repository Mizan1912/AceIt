/**
 * Deterministic scoring for StudyOS tests.
 *
 * Scores depend only on the marking rules of the recorded exam-pattern version,
 * the answer keys and the learner's responses, so a stored attempt can always be
 * re-scored to the same result. Marks are summed as integer hundredths to avoid
 * floating-point drift (e.g. many -0.25 penalties).
 */

export const SCORING_ENGINE_VERSION = "scoring-v1";

export interface MarkingRule {
  /** Marks added for a correct answer. */
  marksPerCorrect: number;
  /** Marks subtracted for a wrong answer (a positive number, 0 for no negative marking). */
  negativePerWrong: number;
}

export interface SectionConfig {
  id: string;
  name: string;
  marking: MarkingRule;
}

export interface ScoringConfig {
  patternVersionId: string;
  sections: SectionConfig[];
}

export interface ScorableQuestion {
  questionId: string;
  sectionId: string;
  answerKey: string;
}

/** questionId -> selected option key, or null/absent when unanswered. */
export type Responses = Record<string, string | null | undefined>;

export type QuestionOutcome = "correct" | "wrong" | "unanswered";

export interface QuestionResult {
  questionId: string;
  sectionId: string;
  selected: string | null;
  answerKey: string;
  outcome: QuestionOutcome;
  marks: number;
}

export interface Tally {
  questionCount: number;
  correct: number;
  wrong: number;
  unanswered: number;
  score: number;
  maxScore: number;
  /** correct / (correct + wrong); null when nothing was answered. */
  accuracy: number | null;
}

export interface SectionResult extends Tally {
  sectionId: string;
  name: string;
}

export interface ScoreResult extends Tally {
  engineVersion: string;
  patternVersionId: string;
  sections: SectionResult[];
  questions: QuestionResult[];
}

export class ScoringError extends Error {}

const toHundredths = (marks: number): number => {
  const h = Math.round(marks * 100);
  if (Math.abs(h - marks * 100) > 1e-6) {
    throw new ScoringError(`Marks must have at most two decimal places, got ${marks}`);
  }
  return h;
};

const fromHundredths = (h: number): number => h / 100;

function validateRule(section: SectionConfig): void {
  const { marksPerCorrect, negativePerWrong } = section.marking;
  if (!(marksPerCorrect > 0)) {
    throw new ScoringError(`Section ${section.id}: marksPerCorrect must be positive`);
  }
  if (negativePerWrong < 0) {
    throw new ScoringError(
      `Section ${section.id}: negativePerWrong must be zero or positive (it is subtracted)`,
    );
  }
  toHundredths(marksPerCorrect);
  toHundredths(negativePerWrong);
}

interface MutableTally {
  questions: number;
  correct: number;
  wrong: number;
  unanswered: number;
  scoreH: number;
  maxH: number;
}

const emptyTally = (): MutableTally => ({
  questions: 0,
  correct: 0,
  wrong: 0,
  unanswered: 0,
  scoreH: 0,
  maxH: 0,
});

const finish = (t: MutableTally): Tally => ({
  questionCount: t.questions,
  correct: t.correct,
  wrong: t.wrong,
  unanswered: t.unanswered,
  score: fromHundredths(t.scoreH),
  maxScore: fromHundredths(t.maxH),
  accuracy: t.correct + t.wrong === 0 ? null : t.correct / (t.correct + t.wrong),
});

export function scoreAttempt(
  config: ScoringConfig,
  questions: ScorableQuestion[],
  responses: Responses,
): ScoreResult {
  const sectionById = new Map<string, SectionConfig>();
  for (const s of config.sections) {
    if (sectionById.has(s.id)) throw new ScoringError(`Duplicate section id ${s.id}`);
    validateRule(s);
    sectionById.set(s.id, s);
  }

  const seen = new Set<string>();
  const sectionTallies = new Map<string, MutableTally>(
    config.sections.map((s) => [s.id, emptyTally()]),
  );
  const total = emptyTally();
  const results: QuestionResult[] = [];

  for (const q of questions) {
    if (seen.has(q.questionId)) throw new ScoringError(`Question ${q.questionId} appears twice`);
    seen.add(q.questionId);
    const section = sectionById.get(q.sectionId);
    if (!section) {
      throw new ScoringError(`Question ${q.questionId} is in unknown section ${q.sectionId}`);
    }
    const tally = sectionTallies.get(q.sectionId)!;
    const correctH = toHundredths(section.marking.marksPerCorrect);
    const wrongH = toHundredths(section.marking.negativePerWrong);

    const raw = responses[q.questionId];
    const selected = raw === undefined || raw === null || raw === "" ? null : raw;
    let outcome: QuestionOutcome;
    let marksH: number;
    if (selected === null) {
      outcome = "unanswered";
      marksH = 0;
    } else if (selected === q.answerKey) {
      outcome = "correct";
      marksH = correctH;
    } else {
      outcome = "wrong";
      marksH = -wrongH;
    }

    for (const t of [tally, total]) {
      t.questions += 1;
      t[outcome === "unanswered" ? "unanswered" : outcome] += 1;
      t.scoreH += marksH;
      t.maxH += correctH;
    }
    results.push({
      questionId: q.questionId,
      sectionId: q.sectionId,
      selected,
      answerKey: q.answerKey,
      outcome,
      marks: fromHundredths(marksH),
    });
  }

  return {
    engineVersion: SCORING_ENGINE_VERSION,
    patternVersionId: config.patternVersionId,
    ...finish(total),
    sections: config.sections.map((s) => ({
      sectionId: s.id,
      name: s.name,
      ...finish(sectionTallies.get(s.id)!),
    })),
    questions: results,
  };
}

export interface PatternSectionForPlan {
  id: string;
  name: string;
  questionCount: number;
}

export interface MockPlanSection {
  id: string;
  name: string;
  patternCount: number;
  plannedCount: number;
}

export interface MockPlan {
  /** True when every section has the full number of questions the pattern asks for. */
  isFullLength: boolean;
  totalQuestions: number;
  patternQuestions: number;
  durationMinutes: number;
  sections: MockPlanSection[];
}

/**
 * Decide how many questions each section of a mock gets, given how many usable
 * questions the bank holds per section. When the bank is short, the mock is
 * scaled down and the time limit shrinks in proportion, so the pace per
 * question matches the real exam. A scaled mock is never presented as full length.
 */
export function planMock(
  sections: PatternSectionForPlan[],
  durationMinutes: number,
  availableBySection: Record<string, number>,
  options: { maxPerSection?: number } = {},
): MockPlan {
  const planned = sections.map((s) => {
    const available = availableBySection[s.id] ?? 0;
    const cap = options.maxPerSection ?? Number.POSITIVE_INFINITY;
    return {
      id: s.id,
      name: s.name,
      patternCount: s.questionCount,
      plannedCount: Math.max(0, Math.min(s.questionCount, available, cap)),
    };
  });
  const patternQuestions = sections.reduce((n, s) => n + s.questionCount, 0);
  const totalQuestions = planned.reduce((n, s) => n + s.plannedCount, 0);
  const isFullLength = planned.every((s) => s.plannedCount === s.patternCount);
  const scaled =
    patternQuestions === 0 ? 0 : Math.ceil((durationMinutes * totalQuestions) / patternQuestions);
  return {
    isFullLength,
    totalQuestions,
    patternQuestions,
    durationMinutes: isFullLength ? durationMinutes : Math.max(totalQuestions > 0 ? 1 : 0, scaled),
    sections: planned,
  };
}
