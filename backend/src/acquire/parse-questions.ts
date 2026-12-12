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
  /** Subject(s) this question belongs to from the paper's printed question codes ("PY1018" → physics). */
  subjects?: string[];
  /** True when `subjects` came from neighbouring questions, not this question's own code. */
  subjectsInferred?: boolean;
  /** Subject from this question's own printed code, if it had one. */
  printedSubject?: string | null;
  stem: string;
  options: ParsedOption[];
  answerKey: string | null;
  answerEvidence: string | null;
  explanation: string | null;
  warnings: string[];
}

/**
 * Mock-test papers print a question code next to each question ("EB1005", "GA1017",
 * "MA1008", "PY1018", "CM1011"); OCR reads them as "EB1o05", "GAle17" and so on and
 * leaves them inside the text. The two-letter prefix names the section's subject.
 */
const CODE_SUBJECT: Record<string, string> = {
  EB: "english",
  ES: "english",
  FB: "english",
  GA: "general-aptitude",
  PA: "general-aptitude",
  HA: "mathematics",
  MA: "mathematics",
  WA: "mathematics",
  PY: "physics",
  FY: "physics",
  PV: "physics",
  CM: "chemistry",
};
const CODE_TOKEN = /(^|\s)([EFGHMPWC][A-Za-z][A-Za-z0-9@]{1,5})(?=[\s.,?:;)]|$)/g;
function codeSubject(token: string): string | null {
  const sub = CODE_SUBJECT[token.slice(0, 2).toUpperCase()];
  if (!sub) return null;
  const rest = token.slice(2);
  // A code has digits (OCR may read some as l, I, o, O, z): at least two, or one plus a misread.
  const digits = (rest.match(/\d/g) ?? []).length;
  const misread = (rest.match(/[lIoOzZ@]/g) ?? []).length;
  if (digits < 1 || digits + misread < 2 || rest.length < 2) return null;
  return sub;
}
/** Subject from the first question code in a text, and the text without codes. */
export function stripSubjectCodes(text: string): { text: string; subject: string | null } {
  let subject: string | null = null;
  const out = text.replace(CODE_TOKEN, (m, lead: string, tok: string) => {
    const s = codeSubject(tok);
    if (!s) return m;
    subject ??= s;
    return lead;
  });
  return {
    text: out
      .replace(/ {2,}/g, " ")
      .replace(/ +([?.,])/g, "$1")
      .trim(),
    subject,
  };
}
/**
 * Give every question of a coded paper its subject. Sections are contiguous, so a
 * question without a readable code takes the subject of the coded questions around
 * it; at a section boundary both neighbours stay possible.
 */
export function applySubjectCodes(questions: ParsedQuestion[], known: (string | null)[] = []) {
  const found: (string | null)[] = questions.map((q, i) => {
    const a = stripSubjectCodes(q.stem);
    q.stem = a.text.replace(/ ?\n ?/g, "\n");
    let sub = a.subject;
    for (const o of q.options) {
      const b = stripSubjectCodes(o.text);
      o.text = b.text;
      sub ??= b.subject;
    }
    return sub ?? known[i] ?? null;
  });
  for (let i = 0; i < questions.length; i++) questions[i]!.printedSubject = found[i] ?? null;
  if (found.filter(Boolean).length < 8) return;
  for (let i = 0; i < questions.length; i++) {
    if (found[i]) {
      questions[i]!.subjects = [found[i]!];
      continue;
    }
    let p = i - 1;
    while (p >= 0 && !found[p]) p--;
    let n = i + 1;
    while (n < questions.length && !found[n]) n++;
    const prev = p >= 0 ? found[p]! : null;
    const next = n < questions.length ? found[n]! : null;
    const subs = [...new Set([prev, next].filter((x): x is string => !!x))];
    if (subs.length) {
      questions[i]!.subjects = subs;
      questions[i]!.subjectsInferred = true;
    }
  }
}

export const MATHS_WARNING = "Maths symbols are not readable in this copy; check the source.";

export const MATHS_OCR_WARNING =
  "Maths was read from the page image (OCR); check powers, roots and symbols against the source.";

/**
 * Replace a question's unreadable stem with the same question read by OCR from
 * its page image, when that page was OCR'd. The question stays in review.
 */
export function useOcrStems(questions: ParsedQuestion[], ocrAlt: (string | null)[] | undefined) {
  if (!ocrAlt) return;
  for (const q of questions) {
    if (!q.warnings.includes(MATHS_WARNING) || !q.page) continue;
    const page = ocrAlt[q.page - 1];
    if (!page) continue;
    const flat = page.replace(/\s+/g, " ");
    const start = new RegExp(`(?:^|\\s)${q.number}\\s*[.)]\\s*`).exec(flat);
    if (!start) continue;
    const rest = flat.slice(start.index + start[0].length);
    // The stem ends at the first option marker, "(a)" or an OCR misread of it ("(@)").
    const end = /\s\(\s*[a-d@]\s*\)|\s[aA]\s*[.)]\s/.exec(rest);
    const stem = (end ? rest.slice(0, end.index) : rest.slice(0, 300)).trim();
    if (stem.length < 8) continue;
    const instruction = q.stem.includes("\n") ? q.stem.slice(0, q.stem.lastIndexOf("\n") + 1) : "";
    q.stem = instruction + stem;
    q.warnings = q.warnings.map((w) => (w === MATHS_WARNING ? MATHS_OCR_WARNING : w));
  }
}

export const OCR_NOISE_WARNING =
  "Read from a page image (OCR) and some characters look misread; check against the source.";
const OCR_NOISE = /[|{}™€£©®¢~\\_`§¥]/;

/** In OCR'd documents, flag questions whose text has typical misread characters. */
const unbalanced = (s: string) =>
  (s.match(/\(/g) ?? []).length !== (s.match(/\)/g) ?? []).length ||
  (s.match(/\[/g) ?? []).length !== (s.match(/\]/g) ?? []).length;
export function flagOcrNoise(questions: ParsedQuestion[]) {
  for (const q of questions)
    if (
      !q.warnings.includes(MATHS_OCR_WARNING) &&
      [q.stem, ...q.options.map((o) => o.text)].some((t) => OCR_NOISE.test(t) || unbalanced(t))
    )
      q.warnings.push(OCR_NOISE_WARNING);
}

export const UNDERLINE_WARNING =
  "The question refers to an underlined or bold word, but this copy does not show which word; check the source and mark it.";
export const BLANK_WARNING =
  "The question asks to fill a blank, but the blank is not visible in this copy; check the source and mark it with ____.";
export const SHORT_WARNING =
  "The question text looks cut off or depends on a figure; check the source.";
export const JUNK_WARNING =
  "Page text (phone number, website or header) is mixed into this question; check the source.";

/** Contact lines and page furniture printed on coaching papers, never part of a question. */
const CONTACT_START =
  /(?:\b[A-Z][A-Z0-9-]{2,}\s+)?(?:\b(?:call|ph(?:one)?|mob(?:ile)?|whats\s?app|contact|website|visit us|e-?mail)\s*(?:no\.?|us)?\s*[:.\-|]|(?:https?:\/\/|www\.)\S+|(?<![\d.])(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)|(?<![\d.])0\d{10}(?!\d)|\S+@\S+\.(?:com|in|org))/i;
const PAGE_LINE =
  /^\s*(?:page\s*\d+(?:\s*(?:of|\/)\s*\d+)?|-\s*\d{1,3}\s*-|\d{1,3}\s*\/\s*\d{1,3})\s*$/i;

/** Cut contact details and page numbers out of a line; "" when nothing else is left. */
export function stripPageJunk(line: string): string {
  if (PAGE_LINE.test(line)) return "";
  const m = CONTACT_START.exec(line);
  if (!m) return line;
  return line
    .slice(0, m.index)
    .replace(/[\s|,;:-]+$/, "")
    .trim();
}

/** The question body without its shared instruction (the part after the last newline). */
const bodyOf = (stem: string) => stem.slice(stem.lastIndexOf("\n") + 1).trim();
const MARKED_WORD = /__\S|\*\*\S|<u>|\[[^\]]+\]|'[^']+'|‘[^’]+’|"[^"]+"|“[^”]+”/;
const BLANK_MARK = /_{2,}|\.{3,}|…|\(\s*\)|-{3,}|\bblank\b/i;
/** Maths that lost its symbols: the text stops at an operator or a function with no argument. */
const MATHS_CUT =
  /(?:\b(?:sin|cos|tan|cot|sec|cosec|log|ln|lim)(?:\s*-?1)?|[=+\-*/^×÷√∫])\s*[.?]?\s*$/i;

/** An equation object flattened to text: maths italic letters ("𝑐+𝑖 𝑐−𝑖"), or a power read as "a 2 + b 2". */
const FLAT_MATHS = /[\u{1D400}-\u{1D7FF}]|\b[a-z] [2-9] [+\-=] ?[a-z] [2-9]\b/u;

/**
 * Short lines printed at the top or bottom of most pages ("IMU-CET", a page
 * header) that the extractor's longer-line filter keeps. Exact matches only.
 */
function edgeRepeats(pages: string[]): Set<string> {
  if (pages.length < 3) return new Set();
  const count = new Map<string, number>();
  for (const p of pages) {
    const ls = p
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    for (const l of new Set([...ls.slice(0, 3), ...ls.slice(-3)]))
      // Options and question lines can repeat ("d. None of these") and are never page furniture.
      if (l.length >= 3 && !/^\d+$/.test(l) && !OPTION_LINE.test(l) && !Q_START.test(l))
        count.set(l, (count.get(l) ?? 0) + 1);
  }
  return new Set([...count].filter(([, k]) => k >= Math.max(3, pages.length / 2)).map(([l]) => l));
}

/**
 * Checks every stored or newly parsed question must pass before it is used in
 * practice or mocks. Returns the warnings that apply (empty when clean).
 */
export function qualityIssues(stem: string, options: ParsedOption[]): string[] {
  const out: string[] = [];
  const body = bodyOf(stem);
  const all = [stem, ...options.map((o) => o.text)];
  if (all.some((t) => CONTACT_START.test(t))) out.push(JUNK_WARNING);
  if (body.length < 12 || body.split(/\s+/).length < 3) out.push(SHORT_WARNING);
  if (MATHS_CUT.test(body) || UNREADABLE.test(all.join(" ")) || FLAT_MATHS.test(all.join(" ")))
    out.push(MATHS_WARNING);
  if (
    /\bunderlined\b|\b(?:in|printed in) bold\b|\bin italics\b/i.test(stem) &&
    !MARKED_WORD.test(body)
  )
    out.push(UNDERLINE_WARNING);
  if (
    /fill in the blanks?|complete the (?:following )?sentences?|fill in\b/i.test(stem) &&
    !BLANK_MARK.test(body) &&
    // "Complete the sentence: ... (a) ..." where the options are whole endings needs no blank.
    !/\b(?:ending|completes?)\b/i.test(body)
  )
    out.push(BLANK_WARNING);
  return out;
}

/** Warnings that keep a question out of practice until a person checks it. */
export const NEEDS_CHECK = () => [
  MATHS_WARNING,
  MATHS_OCR_WARNING,
  OCR_NOISE_WARNING,
  UNDERLINE_WARNING,
  BLANK_WARNING,
  SHORT_WARNING,
  JUNK_WARNING,
];

export interface ParseResult {
  questions: ParsedQuestion[];
  answerKeyEntries: number;
  sections: string[];
}

const Q_START =
  /^\s*(?:Q(?:uestion)?\s*\.?\s*(?:No\.?\s*)?)?(\d{1,3})\s*(?:[.):\]]|\s-\s)\s*(\S.*)?$/i;
const Q_START_STRICT =
  /^\s*Q(?:uestion)?\s*\.?\s*(?:No\s*[.:]?\s*)?(\d{1,3})\s*[.):\]-]?\s*(\S.*)?$/i;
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

/** Common OCR misreads of option markers: "(¢)"/"(©)" for (c), "(@)" for (a). */
const fixOcrMarks = (t: string) =>
  t.replace(/\(\s*[¢©]\s*\)/g, "(c)").replace(/\(\s*@\s*\)/g, "(a)");

/** "CORRECT ANSWER B" from a mock-test page, also when OCR mangles the word ("CORRECT AN:WIR B"). */
const CORRECT_ANSWER = /^\s*correct\s*an\S*(?:\s+\S+)?\s+\(?([A-D])\)?\s*$/i;
/** Text that starts an instruction for the next questions, never part of an option. */
const INSTRUCTION =
  /^\s*(?:questions?\s*(?:nos?\.?|numbers?)\s*\d|directions?\b\s*(?:\(|:|for)|instructions?\s*:|read the (?:following )?passage|passage\s*(?:[-:]|\d)|(?:for|in) questions?\s*(?:nos?\.?\s*)?\d)/i;
const NOTE = /^\s*note\s*:/i;
/**
 * A heading that gives the directions for every question after it until the
 * next heading: "IV. In the following sentences ... choose the word opposite in
 * meaning", "Choose the word nearest in meaning", "Fill in the blanks".
 */
const SECTION_DIRECTION =
  /^\s*(?:[IVX]{1,5}\s*[.):]\s+)?(?:please\s+)?(?:(?:in|for)\s+(?:each\s+of\s+)?the\s+(?:following|given|sentences|questions|idioms|phrases|words)|choose\b|select\b|pick\s+(?:out\s+)?the|fill\s+in|complete\s+the|read\s+the|find\s+(?:out\s+)?the\s+(?:odd|missing|correct|word)|spot\s+the\s+error|identify\s+the|match\s+the|arrange\b|rearrange\b|each\s+of\s+the\s+following)/i;
const ROMAN_HEAD = /^\s*[IVX]{1,5}\s*[.):]\s+[A-Za-z]/;
/** The same, found in the middle of a line: an option followed by the next block's text. */
const INSTRUCTION_INLINE =
  /\s(?=(?:questions?\s*(?:nos?\.?|numbers?)\s*\d|directions?\s*(?:\(|:)|instructions?\s*:|note\s*:))/i;
/** "Question nos. 15 to 19" -> [15, 19]. */
function rangeOf(s: string): [number, number] | null {
  const m = /(\d{1,3})\s*(?:to|-|–|and)\s*(\d{1,3})/.exec(s);
  return m ? [Number(m[1]), Number(m[2])] : null;
}
/** Glyphs a PDF gives when its maths font has no text mapping. */
const UNREADABLE = /[\uFFFD\u25A1\u25AF\uE000-\uF8FF]/;
/** A question code printed under the number on mock-test pages ("EB1002", OCR'd as "192" or "£B1006"). */
const CODE_LINE = /^(?:[A-Z£€]{1,3}\d{3,5}|[A-Z]{2,3} \d{3,5}|\d{3,5})$/;
/** The same code read into the middle of a line by OCR: "underlined EB1o05 word". */
const CODE_INLINE = /\s[A-Za-z£€][A-Z£€l][0-9a-zA-Z]{3,4}(?=\s|$)/g;
const stripInlineCodes = (s: string) =>
  s.replace(CODE_INLINE, (m) => ((m.match(/\d/g) ?? []).length >= 2 ? "" : m));
const CODE_PREFIX = /^(?:[A-Z£€]{1,3}\d{3,5}|[A-Z]{2,3} \d{3,5}|\d{3,5})\s+(?=[a-z])/;

/** One option per line ("a. text", "(b) text", "C) text"), continuation lines joined. */
function lineOptions(lines: string[]): ParsedOption[] | null {
  const opts: ParsedOption[] = [];
  for (const l of lines) {
    const m = OPTION_LINE.exec(l);
    const key = m ? normKey(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]!) : null;
    if (key && key === String.fromCharCode(65 + opts.length))
      opts.push({ key, text: (m![6] ?? "").trim() });
    else if (opts.length) opts[opts.length - 1]!.text += " " + l;
    else return null;
  }
  // Two options on one line ("A) x B) y") are left to the inline splitter.
  if (opts.length < 3 || opts.some((o) => OPTION_MARK_ANY.test(o.text))) return null;
  return opts;
}
const OPTION_MARK_ANY = /(?:^|\s)(?:\([b-eB-E]\)|[b-eB-E]\)|[B-E]\.)\s/;

/**
 * The letter a bare-letter option line starts with, allowing OCR noise around a
 * boxed letter: "Cc valid", "C€ The police...", "(C) x", "{A Muster".
 */
function bareLabel(line: string): { key: string; text: string } | null {
  const m = /^[({[|]?([A-E])([a-e]|[€£)}\]|:;.,'"])?\s+(\S.*)$/.exec(line);
  if (!m) return null;
  if (m[2] && /[a-e]/.test(m[2]) && m[2] !== m[1]!.toLowerCase()) return null;
  return { key: m[1]!, text: m[3]!.trim() };
}
/** A short junk token where OCR lost a boxed letter: "o Convocation", "3 Irritated", "(J Mitigated". */
const LOST_LABEL = /^(?:[^\sA-Za-z]{1,2}|[a-z]{1,2}|\(J|[oO0])\s+(\S.*)$/;

/** Options written as bare letters at line starts: "A Muster" / "B Parliament" / ... */
function bareLetterOptions(lines: string[]): { options: ParsedOption[]; start: number } | null {
  lines = lines.reduce<string[]>((acc, l, k, all) => {
    if (k > 0 && /^[A-E]$/.test(all[k - 1]!)) acc[acc.length - 1] += " " + l;
    else acc.push(l);
    return acc;
  }, []);
  for (let i = lines.length - 1; i >= 0; i--) {
    const first = bareLabel(lines[i]!);
    if (!first || first.key !== "A") continue;
    const opts: ParsedOption[] = [{ key: "A", text: first.text }];
    for (let j = i + 1; j < lines.length; j++) {
      const want = String.fromCharCode(65 + opts.length);
      const after = String.fromCharCode(66 + opts.length);
      const b = bareLabel(lines[j]!);
      const lost = LOST_LABEL.exec(lines[j]!);
      const nextIs = (k: string) => {
        const n = lines[j + 1] ? bareLabel(lines[j + 1]!) : null;
        return n?.key === k;
      };
      if (b && b.key === want) opts.push({ key: want, text: b.text });
      // A garbled label, placed by position: the line after it carries the next letter, or it is D.
      else if (lost && opts.length < 4 && (nextIs(after) || opts.length === 3))
        opts.push({ key: want, text: lost[1]!.trim() });
      else opts[opts.length - 1]!.text += " " + lines[j];
    }
    if (opts.length >= 3) {
      // Box borders read as a stray "|", "]", "!" or "J" before the option text.
      for (const o of opts) o.text = o.text.replace(/^(?:[|\][!}{()]|J(?=\s+\S))\s*/, "").trim();
      return { options: opts, start: i };
    }
  }
  return null;
}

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
export function readAnswerKey(lines: Line[], sectionOf: SectionMatcher, keyOnly = false) {
  let inKey = keyOnly;
  let section: string | null = null;
  const rows: { section: string | null; pairs: [number, string][]; lead: number | null }[] = [];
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
    const pairs: [number, string][] = [];
    while ((m = KEY_PAIR.exec(l.text))) pairs.push([Number(m[1]), normKey(m[2]!)]);
    // The number a line starts with ("3. (0 22. {c) ...") is its row, even when its answer is unreadable.
    const lead = l.text.match(/^(\d{1,3})\s*[.,]?\s*[({[]?/);
    if (pairs.length) rows.push({ section, pairs, lead: lead ? Number(lead[1]) : null });
  }

  // A key printed in columns (1 20 39 ... on one line) steps by the column
  // height. OCR drops digits ("113" read as "13"), so an entry that does not
  // fit its line's step is a misread number: leave it out rather than guess.
  const steps = new Map<number, number>();
  for (const r of rows)
    for (let i = 1; i < r.pairs.length; i++) {
      const d = r.pairs[i]![0] - r.pairs[i - 1]![0];
      if (d > 1) steps.set(d, (steps.get(d) ?? 0) + 1);
    }
  const [step, votes] = [...steps].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  const columnar = step > 1 && votes >= 6;

  const seen = new Map<string, string | null>(); // null: two different letters seen
  let count = 0;
  for (const r of rows) {
    let pairs = r.pairs;
    if (columnar) {
      // Which row this line is: from its first number, else from two or more entries agreeing.
      const residues = new Map<number, number>();
      for (const [n] of pairs) residues.set(n % step, (residues.get(n % step) ?? 0) + 1);
      const [major, votes] = [...residues].sort((a, b) => b[1] - a[1])[0]!;
      const res = r.lead !== null && r.lead <= step ? r.lead % step : votes >= 2 ? major : null;
      pairs = res === null ? [] : pairs.filter(([q]) => q % step === res);
    }
    for (const [n, letter] of pairs) {
      const k = `${r.section ?? ""}#${n}`;
      if (seen.has(k) && seen.get(k) !== letter) seen.set(k, null);
      else seen.set(k, letter);
      count++;
    }
  }
  const key = new Map<string, string>();
  for (const [k, v] of seen) if (v) key.set(k, v);
  return { key, count };
}

export function parseQuestions(
  pages: string[],
  sectionOf: SectionMatcher = () => null,
): ParseResult {
  const furniture = edgeRepeats(pages);
  const lines: Line[] = pages.flatMap((p, i) =>
    p
      .split(/\r?\n/)
      .filter((t) => !furniture.has(t.replace(/\s+/g, " ").trim()))
      .map((t) => ({
        text: stripPageJunk(fixOcrMarks(t.replace(/\s+/g, " ").trim())),
        page: i + 1,
      }))
      .filter((l) => l.text),
  );

  const { key: answerKey, count: answerKeyEntries } = readAnswerKey(lines, sectionOf);
  const questions: ParsedQuestion[] = [];
  const sections: string[] = [];
  let section: string | null = null;
  let cur:
    | (ParsedQuestion & {
        buf: string[];
        optBuf: string[];
        mode: "stem" | "options" | "after";
        instruction: string | null;
      })
    | null = null;
  // Directions shared by the next questions ("Question nos. 15 to 19 ...").
  let pending: { text: string; range: [number, number] | null; sticky?: boolean } | null = null;
  let collecting = false;
  let inKeyBlock = false;
  let lastNumber = 0;

  const finish = () => {
    if (!cur) return;
    const stemText = cur.buf.join(" ").trim();
    let options = lineOptions(cur.optBuf) ?? splitOptions(cur.optBuf.join(" "));
    let stem = stemText;
    if (!options) {
      const bare = bareLetterOptions([...cur.buf, ...cur.optBuf]);
      if (bare) {
        stem = cur.buf.slice(0, bare.start).join(" ").trim();
        options = bare.options;
      }
    }
    if (!options) {
      // Options may be on the stem's own line(s): "What is x? (a) 1 (b) 2 (c) 3 (d) 4".
      const all = splitOptionsAt(stemText);
      if (all && all.options.length >= 2) {
        stem = stemText.slice(0, all.start).trim();
        options = all.options;
      }
    }
    if (options?.length) {
      // "D. CRESENT Question nos. 15 to 19 Directions: ..." -> the tail is the next block's instruction.
      const last = options[options.length - 1]!;
      const cut = INSTRUCTION_INLINE.exec(last.text);
      if (cut) {
        const tail = last.text.slice(cut.index).trim();
        last.text = last.text.slice(0, cut.index).trim();
        if (!NOTE.test(tail))
          pending = { text: tail.replace(/\s*note\s*:.*$/i, ""), range: rangeOf(tail) };
      }
    }
    if (options && stem.length >= 3) {
      if (cur.instruction) stem = `${cur.instruction}\n${stem}`;
      cur.stem = stem;
      for (const w of qualityIssues(stem, options))
        if (!cur.warnings.includes(w)) cur.warnings.push(w);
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
      const { buf: _b, optBuf: _o, mode: _m, instruction: _i, ...q } = cur;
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
      pending = null;
      if (!sections.includes(sec)) sections.push(sec);
      inKeyBlock = false;
      lastNumber = 0;
      continue;
    }
    if (inKeyBlock) continue;

    if (CODE_LINE.test(l.text)) continue;
    if (NOTE.test(l.text)) {
      // A note to the reader ends whatever came before; it is not part of an option.
      if (cur && cur.mode !== "stem") cur.mode = "after";
      collecting = false;
      continue;
    }
    // Directions for a whole group of questions, printed between one question's options and the next number.
    const roman = ROMAN_HEAD.test(l.text) && l.text.length >= 15;
    if (
      !INSTRUCTION.test(l.text) &&
      (roman ||
        (SECTION_DIRECTION.test(l.text) && l.text.length >= 25 && !(collecting && pending))) &&
      (!cur || cur.mode !== "stem")
    ) {
      finish();
      pending = {
        text: l.text
          .replace(/^\s*[IVX]{1,5}\s*[.):]\s+/, "")
          .replace(/^please\s+(\w)/i, (_, ch: string) => ch.toUpperCase()),
        range: null,
        sticky: true,
      };
      collecting = true;
      continue;
    }
    if (INSTRUCTION.test(l.text) && !(cur && cur.mode === "stem" && !cur.buf.length)) {
      finish();
      // "Question nos. 15 to 19" alone only gives the range; the directions follow.
      const rangeOnly =
        /^\s*questions?\s*(?:nos?\.?|numbers?)\s*\d{1,3}\s*(?:to|-|–|and)\s*\d{1,3}\s*:?\s*$/i.test(
          l.text,
        );
      const text = rangeOnly ? "" : l.text;
      if (collecting && pending) {
        pending.text = `${pending.text} ${text}`.trim();
        pending.range ??= rangeOf(l.text);
      } else pending = { text, range: rangeOf(l.text) };
      collecting = true;
      continue;
    }
    const ans = CORRECT_ANSWER.exec(l.text) ?? ANSWER_INLINE.exec(l.text);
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
        collecting = false;
        const restarted = n === 1 && lastNumber > 1;
        lastNumber = n;
        let instruction: string | null = null;
        if (pending?.sticky) {
          if (restarted) pending = null;
          else if (pending.text) instruction = pending.text;
        } else if (pending) {
          const [a, b] = pending.range ?? [n, n];
          if (n >= a && n <= b && pending.text) instruction = pending.text;
          if (n >= b) pending = null;
        }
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
          instruction,
        };
        continue;
      }
    }
    if (collecting && pending) {
      pending.text += " " + l.text;
      continue;
    }
    if (!cur) continue;
    if (optLine) {
      cur.mode = "options";
      cur.optBuf.push(l.text);
      continue;
    }
    if (cur.mode === "stem") cur.buf.push(stripInlineCodes(l.text.replace(CODE_PREFIX, "")));
    else if (cur.mode === "options") cur.optBuf.push(l.text);
    else if (cur.mode === "after" && cur.explanation) cur.explanation += " " + l.text;
  }
  finish();
  applySubjectCodes(questions);
  return { questions, answerKeyEntries, sections };
}
