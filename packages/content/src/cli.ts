import { ContentError, DEFAULT_CONTENT_DIR, loadAll } from "./load";

try {
  const exams = loadAll(process.argv[2] ?? DEFAULT_CONTENT_DIR);
  for (const c of exams) {
    const topics = c.syllabi.reduce(
      (n, s) =>
        n +
        s.subjects.reduce((m, x) => m + x.chapters.reduce((k, ch) => k + ch.topics.length, 0), 0),
      0,
    );
    console.log(
      `${c.exam.shortName}: ${c.sources.length} sources, ${c.patterns.length} pattern versions, ` +
        `${c.syllabi.length} syllabus versions (${topics} topics), ${c.questions.length} questions. OK`,
    );
  }
} catch (e) {
  if (e instanceof ContentError) {
    console.error(e.message);
    process.exit(1);
  }
  throw e;
}
