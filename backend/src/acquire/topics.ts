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

const words = (s: string) =>
  normalise(s)
    .split(" ")
    .filter((w) => w.length > 2 && !STOP.has(w));

/** Simple stem so "capacitors" matches "capacitor" and "charges" matches "charge". */
const stem1 = (w: string) =>
  w.length <= 3
    ? w
    : w
        .replace(/ies$/, "y")
        .replace(/(s|x|z|ch|sh)es$/, "$1")
        .replace(/s$/, "");
/** Applied until stable, so "lens" and "lenses" (or "mass" and "masses") end up the same. */
const stem = (w: string) => {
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

  /** The n most likely topics, best first, each with a 0-100 confidence. */
  rank(
    text: string,
    subjectId: string | null,
    n = 5,
  ): { topicId: string; score: number; subjectId: string }[] {
    const sub = subjectId ?? this.guessSubject(text);
    const ws = words(text).map(stem);
    const out: { topicId: string; score: number; subjectId: string }[] = [];
    for (const { topic, terms } of this.index) {
      if (sub && topic.subjectId !== sub) continue;
      if (topic.id.startsWith(UNSORTED_PREFIX)) continue;
      let s = 0;
      for (const w of ws) s += terms.get(w) ?? 0;
      if (s > 0)
        out.push({ topicId: topic.id, score: Math.min(100, s * 12), subjectId: topic.subjectId });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, n);
  }

  /** Best topic and a 0-100 confidence. */
  map(
    text: string,
    subjectId: string | null,
  ): { topicId: string | null; score: number; subjectId: string | null } {
    const sub = subjectId ?? this.guessSubject(text);
    const [best] = this.rank(text, sub, 1);
    if (!best) return { topicId: null, score: 0, subjectId: sub };
    return { topicId: best.topicId, score: best.score, subjectId: sub };
  }
}

/** Topics created on demand for questions nobody has sorted yet ("unsorted-<subject>"). */
export const UNSORTED_PREFIX = "unsorted-";
