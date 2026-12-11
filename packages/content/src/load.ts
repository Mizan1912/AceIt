import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import type { z } from "zod";
import {
  eligibilityFileSchema,
  examSchema,
  patternSchema,
  questionsFileSchema,
  sourcesFileSchema,
  syllabusSchema,
  type EligibilityFile,
  type Exam,
  type Pattern,
  type Question,
  type Source,
  type Syllabus,
} from "./schema";

export const DEFAULT_CONTENT_DIR = fileURLToPath(new URL("../data", import.meta.url));

export interface ExamContent {
  exam: Exam;
  sources: Source[];
  patterns: Pattern[];
  eligibility: EligibilityFile[];
  syllabi: Syllabus[];
  questions: Question[];
}

export interface ContentProblem {
  file: string;
  message: string;
}

export class ContentError extends Error {
  constructor(public problems: ContentProblem[]) {
    super(
      `Exam content has ${problems.length} problem(s):\n` +
        problems.map((p) => `  ${p.file}: ${p.message}`).join("\n"),
    );
  }
}

const yamlFiles = (dir: string): string[] => {
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith(".yaml") || f.endsWith(".yml"))
      .sort()
      .map((f) => join(dir, f));
  } catch {
    return [];
  }
};

function readYaml<T>(
  file: string,
  schema: z.ZodType<T>,
  root: string,
  problems: ContentProblem[],
): T | undefined {
  const rel = relative(root, file);
  let raw: unknown;
  try {
    raw = parse(readFileSync(file, "utf8"));
  } catch (e) {
    problems.push({ file: rel, message: `YAML parse error: ${(e as Error).message}` });
    return undefined;
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    for (const issue of result.error.issues) {
      problems.push({
        file: rel,
        message: `${issue.path.join(".") || "(root)"}: ${issue.message}`,
      });
    }
    return undefined;
  }
  return result.data;
}

/** Load and fully validate one exam's content directory. Throws ContentError on any problem. */
export function loadExam(examDir: string, root = examDir): ExamContent {
  const problems: ContentProblem[] = [];
  const exam = readYaml(join(examDir, "exam.yaml"), examSchema, root, problems);
  const sourcesFile = readYaml(join(examDir, "sources.yaml"), sourcesFileSchema, root, problems);
  const patterns = yamlFiles(join(examDir, "patterns"))
    .map((f) => readYaml(f, patternSchema, root, problems))
    .filter((x): x is Pattern => !!x);
  const eligibility = yamlFiles(join(examDir, "eligibility"))
    .map((f) => readYaml(f, eligibilityFileSchema, root, problems))
    .filter((x): x is EligibilityFile => !!x);
  const syllabi = yamlFiles(join(examDir, "syllabus"))
    .map((f) => readYaml(f, syllabusSchema, root, problems))
    .filter((x): x is Syllabus => !!x);
  const questions = yamlFiles(join(examDir, "questions")).flatMap(
    (f) => readYaml(f, questionsFileSchema, root, problems)?.questions ?? [],
  );

  if (!exam || !sourcesFile) throw new ContentError(problems);
  const sources = sourcesFile.sources;
  problems.push(...crossCheck({ exam, sources, patterns, eligibility, syllabi, questions }));
  if (problems.length > 0) throw new ContentError(problems);
  return { exam, sources, patterns, eligibility, syllabi, questions };
}

/** Load every exam under the content root (one folder per exam). */
export function loadAll(root = DEFAULT_CONTENT_DIR): ExamContent[] {
  return readdirSync(root)
    .filter((d) => statSync(join(root, d)).isDirectory())
    .sort()
    .map((d) => loadExam(join(root, d), root));
}

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const i of ids) (seen.has(i) ? dup : seen).add(i);
  return [...dup];
}

/** Rules that span files: references resolve, ids are unique, years line up. */
export function crossCheck(c: ExamContent): ContentProblem[] {
  const p: ContentProblem[] = [];
  const sourceIds = new Set(c.sources.map((s) => s.id));
  const checkSources = (file: string, ids: string[]) => {
    for (const s of ids) if (!sourceIds.has(s)) p.push({ file, message: `unknown source ${s}` });
  };
  const programmeIds = new Set(c.exam.programmes.map((x) => x.id));
  const checkProgrammes = (file: string, ids: string[]) => {
    for (const x of ids)
      if (!programmeIds.has(x)) p.push({ file, message: `unknown programme ${x}` });
  };

  for (const d of duplicates(c.sources.map((s) => s.id)))
    p.push({ file: "sources.yaml", message: `duplicate source ${d}` });
  checkSources("exam.yaml", c.exam.sourceIds);

  for (const d of duplicates(c.patterns.map((x) => x.id)))
    p.push({ file: "patterns", message: `duplicate pattern ${d}` });
  for (const pat of c.patterns) {
    const f = `patterns/${pat.id}`;
    if (pat.examId !== c.exam.id)
      p.push({ file: f, message: `examId ${pat.examId} does not match ${c.exam.id}` });
    checkSources(f, pat.sourceIds);
    checkProgrammes(f, pat.appliesTo);
    const syllabus = c.syllabi.find((s) => s.year === pat.year);
    const subjectIds = new Set(syllabus?.subjects.map((s) => s.id) ?? []);
    for (const d of duplicates(pat.sections.map((s) => s.id)))
      p.push({ file: f, message: `duplicate section ${d}` });
    for (const s of pat.sections) {
      if (!syllabus) {
        p.push({ file: f, message: `no ${pat.year} syllabus to map section ${s.id} to` });
        break;
      }
      if (!subjectIds.has(s.subjectId))
        p.push({ file: f, message: `section ${s.id} maps to unknown subject ${s.subjectId}` });
    }
  }
  const years = c.patterns.map((x) => `${x.year}:${x.appliesTo.join(",")}`);
  for (const d of duplicates(years))
    p.push({ file: "patterns", message: `two patterns for the same year and programmes (${d})` });

  for (const e of c.eligibility) {
    const f = `eligibility/${e.year}`;
    for (const fact of e.facts) {
      checkSources(f, fact.sourceIds);
      checkProgrammes(f, fact.programmeIds);
    }
  }

  const topicIds = new Set<string>();
  const allIds: string[] = [];
  for (const s of c.syllabi) {
    const f = `syllabus/${s.id}`;
    checkSources(f, s.sourceIds);
    checkProgrammes(f, s.appliesTo);
    for (const subj of s.subjects) {
      allIds.push(subj.id);
      for (const ch of subj.chapters) {
        allIds.push(ch.id);
        for (const t of ch.topics) {
          allIds.push(t.id);
          topicIds.add(t.id);
        }
      }
    }
  }
  // Subject ids repeat across syllabus years by design; chapter and topic ids must be unique per year.
  for (const s of c.syllabi) {
    const ids = s.subjects.flatMap((x) =>
      x.chapters.flatMap((ch) => [ch.id, ...ch.topics.map((t) => t.id)]),
    );
    for (const d of duplicates(ids))
      p.push({ file: `syllabus/${s.id}`, message: `duplicate id ${d}` });
  }

  for (const d of duplicates(c.questions.map((q) => q.id)))
    p.push({ file: "questions", message: `duplicate question ${d}` });
  for (const q of c.questions) {
    const f = `questions/${q.id}`;
    if (!topicIds.has(q.topicId)) p.push({ file: f, message: `unknown topic ${q.topicId}` });
    checkSources(f, q.provenance.sourceIds);
  }
  return p;
}
