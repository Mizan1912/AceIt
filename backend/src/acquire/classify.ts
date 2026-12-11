/**
 * Classification (PRD v1.1 U3): what a source is, which exam year it covers,
 * and which provenance label its questions get. Rules, not AI, so a label can
 * always be explained.
 */
import type { AcqContentKind, AcqSourceType, ProvenanceClass } from "@studyos/shared";
import type { AcquisitionProfile } from "./profile";
import { isOfficial } from "./profile";

export function sourceTypeFor(p: AcquisitionProfile, url: string): AcqSourceType {
  if (isOfficial(p, url)) return "official";
  if (/\.(gov|nic|ac|edu)\.in$|\.gov$/i.test(new URL(url).hostname)) return "trusted_secondary";
  return "third_party";
}

const has = (s: string, re: RegExp) => re.test(s);

export function contentKindFor(text: string, url: string): AcqContentKind {
  const s = `${url} ${text}`.toLowerCase();
  if (has(s, /answer[\s_-]*key|response[\s_-]*sheet/)) return "answer_key";
  if (
    has(
      s,
      /question[\s_-]*paper|model[\s_-]*(qp|paper|question)|modelqp|sample[\s_-]*paper|previous[\s_-]*year|pyq|solved[\s_-]*paper|memory[\s_-]*based|mock[\s_-]*test/,
    )
  )
    return "question_paper";
  if (has(s, /prospectus|brochure|information[\s_-]*bulletin/)) return "prospectus";
  if (has(s, /syllabus/)) return "syllabus";
  if (
    has(
      s,
      /notification|notice|circular|corrigendum|admit[\s_-]*card|result|counselling|cut[\s_-]*off/,
    )
  )
    return "notification";
  if (has(s, /notes|formula|chapter|concept|revision/)) return "study_material";
  return "other";
}

/** Exam year mentioned in a title or URL, preferring the first 4-digit year in a sensible range. */
export function yearFrom(text: string): number | null {
  const m = text.match(/\b(20[0-3]\d)(?:\s*[-–/]\s*(?:20)?\d{2})?\b/);
  return m ? Number(m[1]) : null;
}

export function sessionFrom(text: string): string | null {
  const m = text.match(
    /\b(shift|slot|session)\s*[-:]?\s*(\d|i{1,3}|one|two|morning|afternoon|evening)\b/i,
  );
  return m ? `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1).toLowerCase()} ${m[2]}` : null;
}

/**
 * The label for questions found in a source. Never "actual_pyq" for a
 * third-party source; corroboration happens later, across sources.
 */
export function provenanceFor(
  sourceType: AcqSourceType,
  title: string,
  url: string,
  text: string,
): ProvenanceClass {
  const s = `${title} ${url} ${text.slice(0, 3000)}`.toLowerCase();
  const memory = /memory[\s_-]*based|recalled|as per (the )?students|candidates' memory/.test(s);
  const sample =
    /model[\s_-]*(question|paper|qp)|modelqp|sample[\s_-]*(question|paper)|mock[\s_-]*test|specimen/.test(
      s,
    );
  const pyq =
    /previous[\s_-]*year|past[\s_-]*(year|paper)|pyq|question[\s_-]*paper\s*20\d\d|solved[\s_-]*paper|20\d\d[\s_-]*question[\s_-]*paper/.test(
      s,
    );
  if (sourceType === "official") {
    if (sample) return "official_sample";
    if (pyq) return "actual_pyq";
    return "official_sample";
  }
  if (memory) return "memory_based";
  if (pyq) return "third_party_pyq";
  return "third_party_practice";
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when a title or address says the document is for another exam or course (profile excludeKeywords). */
export function offTarget(p: AcquisitionProfile, text: string, url = ""): boolean {
  if (!p.excludeKeywords.length) return false;
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    /* keep raw */
  }
  // "UG (except BBA)" names what a document is NOT for.
  const s = `${text} ${decoded}`
    .toLowerCase()
    .replace(/\b(except|excluding|other than)\s+[a-z.]+/g, "");
  return p.excludeKeywords.some((k) =>
    new RegExp(`(^|[^a-z0-9])${escapeRe(k.toLowerCase())}([^a-z0-9]|$)`).test(s),
  );
}

/** How relevant a page or link looks for this exam: 0 (ignore) to 100. */
export function relevance(p: AcquisitionProfile, text: string, url: string): number {
  // Only a link's text, a title or the address decides "another course": a page's
  // body often lists every course its publisher covers (M.Tech, MBA, ...).
  if (offTarget(p, text.length <= 300 ? text : "", url)) return 0;
  let decoded = url;
  try {
    decoded = decodeURIComponent(url);
  } catch {
    /* keep raw */
  }
  const s = `${text} ${decoded}`.toLowerCase().replace(/[_-]+/g, " ");
  let score = 0;
  for (const k of p.relevanceKeywords.strong)
    if (s.includes(k.toLowerCase().replace(/[_-]+/g, " "))) score += 40;
  for (const n of p.names) if (s.includes(n.toLowerCase().replace(/[_-]+/g, " "))) score += 40;
  for (const k of p.relevanceKeywords.medium) if (s.includes(k.toLowerCase())) score += 15;
  for (const k of p.relevanceKeywords.weak) if (s.includes(k.toLowerCase())) score += 5;
  if (/\.pdf($|\?)/i.test(url)) score += 10;
  if (isOfficial(p, url)) score += 20;
  return Math.min(100, score);
}
