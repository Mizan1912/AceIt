/**
 * De-duplication (PRD v1.1 U2): the same question copied across sites must
 * not be counted twice. Exact matches by normalised fingerprint, near
 * matches by word-trigram Jaccard similarity.
 */
import { createHash } from "node:crypto";

export const normalise = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** Fingerprint of a question: its stem plus sorted option texts. */
export function fingerprint(stem: string, options: { text: string }[]) {
  const opts = options
    .map((o) => normalise(o.text))
    .sort()
    .join("|");
  return sha256(normalise(stem) + "||" + opts).slice(0, 32);
}

export function shingles(s: string, n = 3): Set<string> {
  const w = normalise(s).split(" ").filter(Boolean);
  const out = new Set<string>();
  if (w.length < n) {
    if (w.length) out.add(w.join(" "));
    return out;
  }
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" "));
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export const NEAR_DUPLICATE = 0.8;

/** Canonical form of a URL so the same page is not fetched twice. */
export function canonicalUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = "";
  u.hostname = u.hostname.toLowerCase();
  for (const p of [...u.searchParams.keys()]) {
    if (/^(utm_|fbclid|gclid|ref$|amp$)/i.test(p)) u.searchParams.delete(p);
  }
  u.searchParams.sort();
  u.pathname = u.pathname.replace(/\/amp\/?$/, "/");
  if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.slice(0, -1);
  return u.toString();
}
