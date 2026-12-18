/**
 * Topic mapping: attach each extracted question to the syllabus topic it is
 * most likely about. Keyword scoring against topic, chapter and subject names
 * and the topic summary, restricted to the paper section's subject when known.
 * The score is kept so the review screen can show weak matches.
 */
import { normalise } from "./dedupe";

export interface TopicRef {
  id: string;
  name: string;
  summary: string;
  chapterName: string;
  subjectId: string;
  subjectName: string;
}

const STOP = new Set(
  "a an the of and or in on to for with by is are be at as from that this which what its it into than then their there these those how why when where who whom whose was were has have had not no yes if any all each some such only also can may will shall should would could do does did between per law laws".split(
    " ",
  ),
);

export const words = (s: string) =>
  normalise(s)
    .split(" ")
    .filter((w) => w.length > 2 && !STOP.has(w));

/** Simple stem so "capacitors" matches "capacitor" and "charges" matches "charge". */
const stem1 = (w: string) =>
  w.length <= 3
    ? w
    : w
        .replace(/(matr|ind|vert|append)ices$/, "$1ix")
        .replace(/ies$/, "y")
        .replace(/(s|x|z|ch|sh)es$/, "$1")
        .replace(/s$/, "");
/** Applied until stable, so "lens" and "lenses" (or "mass" and "masses") end up the same. */
export const stem = (w: string) => {
  let a = w;
  for (let i = 0; i < 3; i++) {
    const b = stem1(a);
    if (b === a) break;
    a = b;
  }
  return a;
};

/** Extra words that point at subjects, for questions whose section is unknown. */
const SUBJECT_HINTS: Record<string, string[]> = {
  physics: [
    "velocity",
    "force",
    "energy",
    "current",
    "voltage",
    "lens",
    "wave",
    "charge",
    "field",
    "momentum",
    "acceleration",
    "resistance",
    "magnetic",
    "photon",
    "frequency",
    "mass",
    "gravity",
    "pressure",
    "temperature",
    "heat",
    "nucleus",
  ],
  chemistry: [
    "mole",
    "reaction",
    "acid",
    "base",
    "oxidation",
    "compound",
    "element",
    "bond",
    "solution",
    "atom",
    "electron",
    "ion",
    "organic",
    "molecule",
    "ph",
    "catalyst",
    "isomer",
    "hydrogen",
    "carbon",
    "oxygen",
  ],
  mathematics: [
    "equation",
    "integral",
    "derivative",
    "matrix",
    "function",
    "sin",
    "cos",
    "tan",
    "log",
    "probability",
    "triangle",
    "circle",
    "vector",
    "limit",
    "polynomial",
    "roots",
    "series",
    "determinant",
    "parabola",
    "ellipse",
  ],
  english: [
    "synonym",
    "antonym",
    "sentence",
    "meaning",
    "word",
    "grammar",
    "passage",
    "fill",
    "blank",
    "spelling",
    "idiom",
    "phrase",
    "error",
    "verb",
    "noun",
    "preposition",
  ],
  "general-knowledge": [
    "capital",
    "country",
    "president",
    "minister",
    "river",
    "india",
    "indian",
    "port",
    "ocean",
    "award",
    "founded",
    "currency",
    "largest",
    "first",
    "invented",
    "ship",
  ],
  "general-aptitude": [
    "series",
    "next",
    "ratio",
    "percent",
    "profit",
    "loss",
    "average",
    "speed",
    "train",
    "age",
    "code",
    "coded",
    "odd",
    "arrangement",
    "puzzle",
    "work",
    "pipes",
    "interest",
  ],
};

export class TopicMapper {
  private index: { topic: TopicRef; terms: Map<string, number> }[];
  /** Rarity weight per term: a word in many topics ("order", "value") counts less than "matrix". */
  private rarity = new Map<string, number>();

  constructor(private topics: TopicRef[]) {
    this.index = topics.map((t) => {
      const terms = new Map<string, number>();
      const add = (s: string, w: number) => {
        for (const x of words(s)) terms.set(stem(x), Math.max(terms.get(stem(x)) ?? 0, w));
      };
      add(t.summary, 1);
      add(t.chapterName, 2);
      add(t.name, 3);
      return { topic: t, terms };
    });
    const df = new Map<string, number>();
    for (const x of this.index) for (const k of x.terms.keys()) df.set(k, (df.get(k) ?? 0) + 1);
    const n = Math.max(1, this.index.length);
    const idf = new Map([...df].map(([k, d]) => [k, Math.log(1 + n / d)]));
    const mean = [...idf.values()].reduce((a, b) => a + b, 0) / Math.max(1, idf.size);
    for (const [k, v] of idf) this.rarity.set(k, Math.min(2, Math.max(0.3, v / mean)));
  }

  guessSubject(text: string): string | null {
    const ws = new Set(words(text).map(stem));
    let best: [string, number] | null = null;
    for (const [sub, hints] of Object.entries(SUBJECT_HINTS)) {
      const score = hints.filter((h) => ws.has(stem(h))).length;
      if (score && (!best || score > best[1])) best = [sub, score];
    }
    return best ? best[0] : null;
  }

  /** The topic a hand-written rule fixes for this text (strong evidence), if any. */
  ruleTopic(text: string, subjectId: string | string[] | null): string | null {
    const subs = allowedSubjects(subjectId ?? this.guessSubject(text));
    const rule = RULES.find((r) => r.re.test(text) && (!subs || subs.has(r.subjectId)));
    return rule && this.index.some((x) => x.topic.id === rule.topicId) ? rule.topicId : null;
  }

  /** The n most likely topics, best first, each with a 0-100 confidence. */
  rank(
    text: string,
    subjectId: string | string[] | null,
    n = 5,
  ): { topicId: string; score: number; subjectId: string }[] {
    const subs = allowedSubjects(subjectId ?? this.guessSubject(text));
    const ws = words(text).map(stem);
    const out: { topicId: string; score: number; subjectId: string }[] = [];
    const rule = RULES.find((r) => r.re.test(text) && (!subs || subs.has(r.subjectId)));
    if (rule && this.index.some((x) => x.topic.id === rule.topicId))
      return [{ topicId: rule.topicId, score: 60, subjectId: rule.subjectId }];
    for (const { topic, terms } of this.index) {
      if (subs && !subs.has(topic.subjectId)) continue;
      if (topic.id.startsWith(UNSORTED_PREFIX)) continue;
      let s = 0;
      for (const w of ws) s += (terms.get(w) ?? 0) * (this.rarity.get(w) ?? 1);
      if (s > 0)
        out.push({
          topicId: topic.id,
          score: Math.min(100, Math.round(s * 12)),
          subjectId: topic.subjectId,
        });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, n);
  }

  /** Best topic and a 0-100 confidence. */
  map(
    text: string,
    subjectId: string | string[] | null,
  ): { topicId: string | null; score: number; subjectId: string | null } {
    const sub = subjectId ?? this.guessSubject(text);
    const [best] = this.rank(text, sub, 1);
    const first = Array.isArray(sub) ? (sub[0] ?? null) : sub;
    if (!best) return { topicId: null, score: 0, subjectId: first };
    return { topicId: best.topicId, score: best.score, subjectId: best.subjectId };
  }
}

/**
 * IMU-CET's General Aptitude section also asks general knowledge, so a question
 * printed there may belong to either subject.
 */
function allowedSubjects(sub: string | string[] | null): Set<string> | null {
  if (!sub || (Array.isArray(sub) && !sub.length)) return null;
  const s = new Set(Array.isArray(sub) ? sub : [sub]);
  if (s.has("general-aptitude")) s.add("general-knowledge");
  return s;
}

/** Question shapes that name their topic outright, whatever words they share with others. */
const RULES: { re: RegExp; topicId: string; subjectId: string }[] = [
  {
    re: /\bassumptions?\b[\s\S]*\bimplicit\b|\bstatements?\s*:[\s\S]*\b(assumptions?|conclusions?|arguments?|courses? of action)\b/i,
    topicId: "apt-statements",
    subjectId: "general-aptitude",
  },
  {
    re: /\bsyllogism|\ball [a-z]+ are [a-z]+/i,
    topicId: "apt-syllogisms",
    subjectId: "general-aptitude",
  },
  {
    re: /\bfull form\b|\bstands? for\b|\babbreviat/i,
    topicId: "gk-history-polity",
    subjectId: "general-knowledge",
  },
  {
    re: /folk.?dance|classical dance|\bfestival\b/i,
    topicId: "gk-history-polity",
    subjectId: "general-knowledge",
  },
  {
    re: /\b(revolution)\b.*\brelated to\b|\bknown as the land of\b|land of the midnight sun/i,
    topicId: "gk-geography-maritime",
    subjectId: "general-knowledge",
  },
];

/** Topics created on demand for questions nobody has sorted yet ("unsorted-<subject>"). */
export const UNSORTED_PREFIX = "unsorted-";
