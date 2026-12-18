/**
 * The local sorter: decides a question's syllabus topic without AI.
 *
 * Three independent signals, each free and offline:
 * 1. Clues: the hand-written topic lexicon (lexicon.ts), like a teacher's
 *    mental checklist ("Nernst equation" → electrochemistry).
 * 2. Look-alikes: the questions already in your bank, compared word by word
 *    (BM25, the ranking used by search engines). If the 10 most similar sorted
 *    questions are mostly about one topic, this one probably is too.
 * 3. Topic words: the older keyword matcher on topic and chapter names.
 *
 * The signals vote. The answer is trusted only when they agree and the winner
 * is clearly ahead; otherwise the question is called unsure, and only then is
 * an AI (or you) asked.
 */
import { normalise } from "./dedupe";
import { LEXICON } from "./lexicon";
import { TopicMapper, UNSORTED_PREFIX, stem, words, type TopicRef } from "./topics";

export interface Labelled {
  id: string;
  text: string;
  topicId: string;
  subjectId: string;
}

export interface LocalVerdict {
  topicId: string | null;
  subjectId: string | null;
  /** 0-1: how sure the sorter is. */
  confidence: number;
  /** Signals that pointed at the winner: "clues", "look-alikes", "topic words". */
  agree: string[];
  /** Runner-up, for the review screen. */
  second: string | null;
  /** Short human-readable reason. */
  why: string;
}

const compileClue = (c: string) =>
  new RegExp(
    `(?:^| )${c
      .toLowerCase()
      .replace(/[^a-z0-9* ]+/g, " ")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/\*/g, "[a-z0-9]*")}(?= |$)`,
  );

/** Clues too common to mean anything on their own ("a", "if", "y"). */
const WEAK = new Set(
  "a an the in on at by of is it to as or if be do for with into onto from since x y z i j k p q r s ab ba".split(
    " ",
  ),
);
const usable = (c: string) => {
  const ts = c
    .toLowerCase()
    .replace(/[^a-z0-9* ]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!ts.length) return false;
  if (ts.every((t) => t.replace("*", "").length <= 1)) return false;
  if (ts.length === 1 && WEAK.has(ts[0]!)) return false;
  if (ts.every((t) => WEAK.has(t) || t.length <= 1)) return false;
  return true;
};

interface CompiledClues {
  strong: { re: RegExp; text: string }[];
  normal: { re: RegExp; text: string }[];
}
let compiled: Map<string, CompiledClues> | null = null;
function clues() {
  if (!compiled) {
    compiled = new Map();
    for (const [id, c] of Object.entries(LEXICON))
      compiled.set(id, {
        strong: c.strong.filter(usable).map((t) => ({ re: compileClue(t), text: t })),
        normal: c.normal.filter(usable).map((t) => ({ re: compileClue(t), text: t })),
      });
  }
  return compiled;
}

/** Clue score per topic, plus which strong clues hit (for the reason line). */
export function clueScores(text: string): Map<string, { score: number; hits: string[] }> {
  const t = normalise(text);
  const out = new Map<string, { score: number; hits: string[] }>();
  for (const [id, c] of clues()) {
    let score = 0;
    const hits: string[] = [];
    for (const s of c.strong)
      if (s.re.test(t)) {
        score += 4;
        hits.push(s.text);
      }
    let normal = 0;
    for (const n of c.normal) if (n.re.test(t)) normal++;
    // Normal clues count less after the first few, so long questions don't win on volume.
    score += Math.min(normal, 3) + Math.max(0, normal - 3) * 0.3;
    if (score > 0) out.set(id, { score, hits });
  }
  return out;
}

const tokens = (s: string) => {
  const ws = words(s).map(stem);
  const out = [...ws];
  for (let i = 0; i + 1 < ws.length; i++) out.push(`${ws[i]}_${ws[i + 1]}`);
  return out;
};

/** BM25 index over sorted questions. */
class LookAlikes {
  private docs: { l: Labelled; tf: Map<string, number>; len: number }[] = [];
  private df = new Map<string, number>();
  private avg = 1;
  constructor(items: Labelled[]) {
    for (const l of items) {
      const tf = new Map<string, number>();
      const ts = tokens(l.text);
      for (const t of ts) tf.set(t, (tf.get(t) ?? 0) + 1);
      this.docs.push({ l, tf, len: ts.length });
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    }
    this.avg = this.docs.reduce((a, d) => a + d.len, 0) / Math.max(1, this.docs.length);
  }
  /** Topic votes from the k most similar questions (similarity-weighted, 0-1 total). */
  vote(text: string, subs: Set<string> | null, k = 10, skipId?: string) {
    const q = [...new Set(tokens(text))];
    const N = this.docs.length;
    const scored: { l: Labelled; s: number }[] = [];
    for (const d of this.docs) {
      if (d.l.id === skipId) continue;
      if (subs && !subs.has(d.l.subjectId)) continue;
      let s = 0;
      for (const t of q) {
        const f = d.tf.get(t);
        if (!f) continue;
        const idf = Math.log(1 + (N - (this.df.get(t) ?? 0) + 0.5) / ((this.df.get(t) ?? 0) + 0.5));
        s += (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.len) / this.avg));
      }
      if (s > 0) scored.push({ l: d.l, s });
    }
    scored.sort((a, b) => b.s - a.s);
    const top = scored.slice(0, k);
    const votes = new Map<string, number>();
    const best = top[0]?.s ?? 0;
    let total = 0;
    for (const x of top) {
      const w = (x.s / best) ** 2;
      votes.set(x.l.topicId, (votes.get(x.l.topicId) ?? 0) + w);
      total += w;
    }
    for (const [t, v] of votes) votes.set(t, v / Math.max(total, 1e-9));
    return { votes, best, near: top[0] ?? null };
  }
}

const PREPOSITIONS = new Set(
  "in on at by for with of to from into onto upon over under about above below between among across through during since till until against beside besides beyond off up down out towards toward within without along around behind".split(
    " ",
  ),
);
const ARTICLES = new Set(["a", "an", "the", "no article", "none"]);
const AUX = /^(is|are|was|were|has|have|had|will|would|shall|should|be|been|being|do|does|did)\b/;

/** What the answer choices themselves say about the topic (English grammar shapes). */
export function shapeClues(options: string[]): [string, number][] {
  const os = options.map((o) => o.toLowerCase().trim()).filter(Boolean);
  if (os.length < 3) return [];
  if (os.every((o) => ARTICLES.has(o))) return [["eng-articles-prepositions", 8]];
  if (os.every((o) => PREPOSITIONS.has(o))) return [["eng-articles-prepositions", 8]];
  const heads = os.map((o) =>
    o
      .split(/\s+/)
      .pop()!
      .replace(/[^a-z]/g, ""),
  );
  const root = (w: string) => w.slice(0, Math.min(4, w.length));
  const sameVerb = heads.every((h) => h.length >= 2 && root(h) === root(heads[0]!));
  const auxCount = os.filter((o) => AUX.test(o)).length;
  if ((sameVerb && os.some((o) => o.includes(" "))) || auxCount >= 3) return [["eng-tenses", 8]];
  return [];
}

function allowed(sub: string | string[] | null | undefined): Set<string> | null {
  if (!sub || (Array.isArray(sub) && !sub.length)) return null;
  const s = new Set(Array.isArray(sub) ? sub : [sub]);
  if (s.has("general-aptitude")) s.add("general-knowledge");
  return s;
}

/** Below this confidence the sorter says "unsure" (tuned on your bank: see triage accuracy). */
export const LOCAL_SURE = 0.6;

export class LocalClassifier {
  private mapper: TopicMapper;
  private looks: LookAlikes;
  private byId: Map<string, TopicRef>;
  constructor(
    private topics: TopicRef[],
    labelled: Labelled[],
  ) {
    const real = topics.filter((t) => !t.id.startsWith(UNSORTED_PREFIX));
    this.mapper = new TopicMapper(real);
    this.byId = new Map(real.map((t) => [t.id, t]));
    this.looks = new LookAlikes(labelled.filter((l) => this.byId.has(l.topicId)));
  }

  classify(
    text: string,
    subjectId?: string | string[] | null,
    opts: { skipId?: string; only?: string[]; options?: string[] } = {},
  ): LocalVerdict {
    let subs = allowed(subjectId ?? null);
    const only = opts.only ? new Set(opts.only) : null;
    const ok = (id: string) =>
      this.byId.has(id) &&
      (!subs || subs.has(this.byId.get(id)!.subjectId)) &&
      (!only || only.has(id));

    const clue = clueScores(text);
    for (const [id, bonus] of shapeClues(opts.options ?? [])) {
      const c = clue.get(id) ?? { score: 0, hits: [] };
      clue.set(id, { score: c.score + bonus, hits: [...c.hits, "answer choices"] });
    }
    // No subject given: let the clues and look-alikes pick one first.
    if (!subs) {
      const bySub = new Map<string, number>();
      for (const [id, c] of clue) {
        const t = this.byId.get(id);
        if (t) bySub.set(t.subjectId, (bySub.get(t.subjectId) ?? 0) + c.score);
      }
      const lk = this.looks.vote(text, null, 10, opts.skipId);
      for (const [id, v] of lk.votes) {
        const t = this.byId.get(id);
        if (t) bySub.set(t.subjectId, (bySub.get(t.subjectId) ?? 0) + v * 6);
      }
      const ranked = [...bySub].sort((a, b) => b[1] - a[1]);
      if (ranked[0] && ranked[0][1] >= 3 && (!ranked[1] || ranked[0][1] >= ranked[1][1] * 1.5))
        subs = allowed(ranked[0][0]);
    }

    const lk = this.looks.vote(text, subs, 10, opts.skipId);
    const kw = new Map(
      this.mapper
        .rank(text, subs ? [...subs] : null, 8)
        .map((r) => [r.topicId, r.score / 100] as const),
    );
    const maxClue = Math.max(0, ...[...clue].filter(([id]) => ok(id)).map(([, c]) => c.score));

    const cand = new Set([...clue.keys(), ...lk.votes.keys(), ...kw.keys()].filter(ok));
    const scored = [...cand]
      .map((id) => {
        const c = clue.get(id)?.score ?? 0;
        const cN = maxClue ? c / maxClue : 0;
        // Weak look-alikes (nothing really similar in the bank) count less.
        const lkW = Math.min(1, lk.best / 8);
        const v = (lk.votes.get(id) ?? 0) * lkW;
        const k = kw.get(id) ?? 0;
        return { id, s: 0.5 * cN * Math.min(1, c / 4) + 0.35 * v + 0.15 * k, c, v, k };
      })
      .sort((a, b) => b.s - a.s);

    const best = scored[0];
    if (!best || best.s < 0.05)
      return {
        topicId: null,
        subjectId: subs ? [...subs][0]! : null,
        confidence: 0,
        agree: [],
        second: null,
        why: "No clue words and no similar question in the bank.",
      };
    const second = scored[1];
    const agree: string[] = [];
    if (best.c > 0 && best.c === maxClue) agree.push("clues");
    if (
      best.v > 0 &&
      [...lk.votes].every(([id, v]) => id === best.id || v <= (lk.votes.get(best.id) ?? 0))
    )
      agree.push("look-alikes");
    if (best.k > 0 && [...kw].every(([id, v]) => id === best.id || v <= best.k))
      agree.push("topic words");
    const margin = second ? (best.s - second.s) / best.s : 1;
    const strength = Math.min(1, best.s / 0.45);
    let raw = Math.min(1, (0.45 * margin + 0.35 * strength + 0.2 * (agree.length / 3)) * 1.15);
    // Look-alikes or topic-name words alone are not enough to be sure: a clue must agree.
    if (!agree.includes("clues") || best.c < 2) raw = Math.min(raw, 0.65);
    // Subject only guessed: be sure only with a strong clue.
    if (!subjectId && best.c < 4) raw = Math.min(raw, 0.65);
    const confidence = Math.round(raw * 100) / 100;
    const t = this.byId.get(best.id)!;
    const hits = clue.get(best.id)?.hits ?? [];
    return {
      topicId: best.id,
      subjectId: t.subjectId,
      confidence,
      agree,
      second: second?.id ?? null,
      why: [
        hits.length ? `clue words: ${hits.slice(0, 3).join(", ")}` : null,
        agree.includes("look-alikes") ? "similar questions in your bank are here" : null,
        !hits.length && !agree.includes("look-alikes") ? "topic-name words" : null,
      ]
        .filter(Boolean)
        .join("; "),
    };
  }
}
