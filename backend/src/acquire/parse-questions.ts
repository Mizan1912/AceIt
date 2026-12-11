/**
 * Turn the text of a question paper (PDF or web page) into structured
 * multiple-choice questions. Pure function, no I/O, so it is easy to test and
 * to tune against new paper layouts.
 *
 * Handles the layouts seen on exam and coaching sites:
 * - "1. stem", "Q1. stem", "Q.1 stem", "Question 1: stem", "1) stem"
 * - options "(a) x", "a) x", "A. x", "(A) x", one per line or several per line
 * - inline answers "Ans: (b)", "Answer: B", "Correct answer: option c"
 * - an answer-key block at the end: "1. (b) 2. (c)", "1-b, 2-c", "1 B 2 C"
 * - subject headings ("PHYSICS", "Part B - Chemistry") that restart numbering
 *
 * It never invents an answer: if no answer is found the question keeps
 * answerKey null and is flagged for review (PRD QST-09).
 */

export interface ParsedOption {
  key: string;
  text: string;
}

export interface ParsedQuestion {
  number: string;
  page: number | null;
  section: string | null;
  stem: string;
  options: ParsedOption[];
  answerKey: string | null;
  answerEvidence: string | null;
  explanation: string | null;
  warnings: string[];
}

export interface ParseResult {
  questions: ParsedQuestion[];
  answerKeyEntries: number;
  sections: string[];
}

const Q_START =
  /^\s*(?:Q(?:uestion)?\s*\.?\s*(?:No\.?\s*)?)?(\d{1,3})\s*(?:[.):\]]|\s-\s)\s*(\S.*)?$/i;
const Q_START_STRICT = /^\s*Q(?:uestion)?\s*\.?\s*(?:No\.?\s*)?(\d{1,3})\s*[.):\]-]?\s*(\S.*)?$/i;
// "(a)" may touch the text around it (OCR often drops spaces: "1(c)7"); "a)", "A." and "[a]" need a space before.
const OPTION_MARK =
  /(?:(?<![a-z])\(([a-eA-E])\)\s*|(?:^|\s)(?:([a-eA-E])\)|([A-E])\.|\[([a-eA-E])\])\s+)/g;
const OPTION_LINE =
  /^\s*(?:\(([a-eA-E])\)|([a-eA-E])\)|([A-E])\.|\[([a-eA-E])\]|([a-e])\.)\s*(\S.*)?$/;
const ANSWER_INLINE =
  /^\s*(?:correct\s+)?(?:ans(?:wer)?|key)\s*(?:is)?\s*[:.\-–]?\s*(?:option\s*)?\(?\s*([a-eA-E])\s*\)?(?:\W|$)/i;
const EXPLANATION = /^\s*(?:sol(?:ution)?|explanation|exp|hint)\s*[:.\-–]\s*(.*)$/i;
const KEY_HEADING = /^\s*(?:answer\s*keys?|answers?|key\s*answers?|solutions?)\s*[:\-–]?\s*$/i;
const KEY_PAIR = /(\d{1,3})\s*[.):\-–=]?\s*\(?\s*([a-dA-D])\s*\)?(?=\s|,|;|$)/g;

export interface SectionMatcher {
  /** Return a canonical section name when the line is a subject heading, else null. */
  (line: string): string | null;
}

/** Build a matcher for subject headings from the exam's subject names. */
export function sectionMatcherFor(
  subjects: { id: string; name: string; aliases?: string[] }[],
): SectionMatcher {
  const entries = subjects.flatMap((s) =>
    [s.name, ...(s.aliases ?? [])].map((n) => ({
      id: s.id,
      re: n.toLowerCase().replace(/[^a-z ]/g, ""),
    })),
  );
  return (line) => {
    const raw = line.trim();
    if (raw.length > 60 || raw.length < 4) return null;
    // Headings are short and mostly letters: "PHYSICS", "Part - B : Chemistry", "Section II (Mathematics)".
    const cleaned = raw
      .toLowerCase()
      .replace(/\b(part|section|paper|subject)\b/g, " ")
      .replace(/\b([ivx]+|[a-f]|\d+)\b/g, " ")
      .replace(/[^a-z ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return null;
    const hit = entries.find((e) => cleaned === e.re);
    return hit ? hit.id : null;
  };
}

const normKey = (k: string) => k.toUpperCase();

function splitOptionsAt(text: string): { options: ParsedOption[]; start: number } | null {
  const marks: { key: string; start: number; end: number }[] = [];
  OPTION_MARK.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = OPTION_MARK.exec(text))) {
    const key = normKey(m[1] ?? m[2] ?? m[3] ?? m[4]!);
    marks.push({ key, start: m.index, end: m.index + m[0].length });
  }
  if (marks.length < 2) return null;
  // Options must run A, B, C... in order.
  const expected = marks.map((_, i) => String.fromCharCode(65 + i));
  const startAt = marks.findIndex((x) => x.key === "A");
  if (startAt < 0) return null;
  const seq = marks.slice(startAt);
  if (!seq.every((x, i) => x.key === expected[i])) return null;
  return {
    start: seq[0]!.start,
    options: seq.map((x, i) => ({
      key: x.key,
      text: text.slice(x.end, i + 1 < seq.length ? seq[i + 1]!.start : undefined).trim(),
    })),
  };
}

const splitOptions = (text: string) => splitOptionsAt(text)?.options ?? null;

interface Line {
  text: string;
  page: number;
}

/** Find a trailing answer-key block and return (section|null, number) -> letter. */
function readAnswerKey(lines: Line[], sectionOf: SectionMatcher) {
  const key = new Map<string, string>();
  let inKey = false;
  let section: string | null = null;
  let count = 0;
  for (const l of lines) {
    if (KEY_HEADING.test(l.text)) {
      inKey = true;
      continue;
    }
    if (!inKey) continue;
    const s = sectionOf(l.text);
    if (s) {
      section = s;
      continue;
    }
    KEY_PAIR.lastIndex = 0;
    let m: RegExpExecArray | null;
    let found = 0;
    while ((m = KEY_PAIR.exec(l.text))) {
      key.set(`${section ?? ""}#${Number(m[1])}`, normKey(m[2]!));
      found++;
    }
    count += found;
  }
  return { key, count };
}

export function parseQuestions(
  pages: string[],
  sectionOf: SectionMatcher = () => null,
): ParseResult {
  const lines: Line[] = pages.flatMap((p, i) =>
    p
      .split(/\r?\n/)
      .map((t) => ({ text: t.replace(/\s+/g, " ").trim(), page: i + 1 }))
      .filter((l) => l.text),
  );

  const { key: answerKey, count: answerKeyEntries } = readAnswerKey(lines, sectionOf);
  const questions: ParsedQuestion[] = [];
  const sections: string[] = [];
  let section: string | null = null;
  let cur:
    | (ParsedQuestion & { buf: string[]; optBuf: string[]; mode: "stem" | "options" | "after" })
    | null = null;
  let inKeyBlock = false;
  let lastNumber = 0;

  const finish = () => {
    if (!cur) return;
    const stemText = cur.buf.join(" ").trim();
    let options = splitOptions(cur.optBuf.join(" "));
    let stem = stemText;
    if (!options) {
      // Options may be on the stem's own line(s): "What is x? (a) 1 (b) 2 (c) 3 (d) 4".
      const all = splitOptionsAt(stemText);
      if (all && all.options.length >= 2) {
        stem = stemText.slice(0, all.start).trim();
        options = all.options;
      }
    }
    if (options && stem.length >= 3) {
      cur.stem = stem;
      cur.options = options;
      if (!cur.answerKey) {
        const k =
          answerKey.get(`${cur.section ?? ""}#${Number(cur.number)}`) ??
          answerKey.get(`#${Number(cur.number)}`);
        if (k) {
          cur.answerKey = k;
          cur.answerEvidence = "answer key in the same document";
        }
      }
      if (cur.answerKey && !options.some((o) => o.key === cur!.answerKey)) {
        cur.warnings.push(`Answer ${cur.answerKey} is not one of the options.`);
        cur.answerKey = null;
        cur.answerEvidence = null;
      }
      if (!cur.answerKey) cur.warnings.push("No answer found in the source.");
      if (options.length < 4) cur.warnings.push(`Only ${options.length} options were found.`);
      if (options.some((o) => !o.text))
        cur.warnings.push("An option is empty; check the extraction.");
      const { buf: _b, optBuf: _o, mode: _m, ...q } = cur;
      questions.push(q);
    }
    cur = null;
  };

  for (const l of lines) {
    if (KEY_HEADING.test(l.text)) {
      finish();
      inKeyBlock = true;
      continue;
    }
    const sec = sectionOf(l.text);
    if (sec) {
      finish();
      section = sec;
      if (!sections.includes(sec)) sections.push(sec);
      inKeyBlock = false;
      lastNumber = 0;
      continue;
    }
    if (inKeyBlock) continue;

    const ans = ANSWER_INLINE.exec(l.text);
    if (ans && cur) {
      cur.answerKey = normKey(ans[1]!);
      cur.answerEvidence = l.text.slice(0, 80);
      cur.mode = "after";
      continue;
    }
    const exp = EXPLANATION.exec(l.text);
    if (exp && cur) {
      cur.explanation = exp[1]?.trim() || null;
      cur.mode = "after";
      continue;
    }

    const qm = Q_START_STRICT.exec(l.text) ?? Q_START.exec(l.text);
    const optLine = OPTION_LINE.exec(l.text);
    if (qm && !optLine) {
      const n = Number(qm[1]);
      // A new question: plausible numbering and not obviously part of a list inside a stem.
      if (n >= 1 && (n === lastNumber + 1 || n === 1 || !cur || cur.mode !== "stem")) {
        finish();
        lastNumber = n;
        cur = {
          number: String(n),
          page: l.page,
          section,
          stem: "",
          options: [],
          answerKey: null,
          answerEvidence: null,
          explanation: null,
          warnings: [],
          buf: qm[2] ? [qm[2]] : [],
          optBuf: [],
          mode: "stem",
        };
        continue;
      }
    }
    if (!cur) continue;
    if (optLine) {
      cur.mode = "options";
      cur.optBuf.push(l.text);
      continue;
    }
    if (cur.mode === "stem") cur.buf.push(l.text);
    else if (cur.mode === "options") cur.optBuf.push(l.text);
    else if (cur.mode === "after" && cur.explanation) cur.explanation += " " + l.text;
  }
  finish();
  return { questions, answerKeyEntries, sections };
}
