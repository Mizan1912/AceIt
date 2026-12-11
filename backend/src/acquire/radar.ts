/**
 * Exam Radar (PRD v1.1 U6): watch official pages for new or changed notices.
 *
 * A page's fingerprint is its link list plus its main text, with noise such
 * as visitor counters removed, so a page only "changes" when its content
 * does. A change creates an acq_changes record (history is never
 * overwritten) and queues new document links for the acquisition pipeline.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { acqChanges, acqSources } from "../db/schema";
import { relevance } from "./classify";
import { sha256 } from "./dedupe";
import { extract, type ExtractedLink } from "./extract";
import { PoliteFetcher } from "./http";
import { Pipeline, STORAGE_DIR } from "./pipeline";
import type { AcquisitionProfile } from "./profile";

const NOISE = /visitor|hits?:|last updated|copyright|©|page views|\b\d{1,2}:\d{2}\b/i;

interface Fingerprint {
  links: ExtractedLink[];
  lines: string[];
}

export function pageFingerprint(text: string, links: ExtractedLink[]): Fingerprint {
  return {
    links: links
      .map((l) => ({ text: l.text.slice(0, 200), url: l.url }))
      .sort((a, b) => a.url.localeCompare(b.url)),
    lines: text
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !NOISE.test(l)),
  };
}

export function diffFingerprints(prev: Fingerprint | null, next: Fingerprint) {
  const prevUrls = new Set(prev?.links.map((l) => l.url) ?? []);
  const nextUrls = new Set(next.links.map((l) => l.url));
  const added = next.links.filter((l) => !prevUrls.has(l.url));
  const removed = (prev?.links ?? []).filter((l) => !nextUrls.has(l.url));
  const prevLines = new Set(prev?.lines ?? []);
  const newLines = next.lines.filter((l) => !prevLines.has(l));
  return { added, removed, newLines };
}

export async function runRadar(
  db: Db,
  examId: string,
  log: (m: string) => void = console.log,
  opts: { profile?: AcquisitionProfile; fetcher?: PoliteFetcher } = {},
) {
  const pipeline = new Pipeline(db, { examId, log, ...opts });
  await pipeline.init();
  await pipeline.startRun("radar");
  await pipeline.addSeeds();
  const fetcher =
    opts.fetcher ??
    new PoliteFetcher({ perDomainDelayMs: pipeline.profile.limits.perDomainDelayMs });
  const watched = await db
    .select()
    .from(acqSources)
    .where(and(eq(acqSources.examId, examId), eq(acqSources.monitor, true)));
  let changes = 0;
  for (const s of watched) {
    const res = await fetcher.get(s.canonicalUrl);
    const now = new Date();
    if (!res.ok) {
      // A failed check is not "no change" and not "gone" (U5, U9): record it and move on.
      await db
        .update(acqSources)
        .set({
          lastCheckedAt: now,
          lastError: `${res.reason}: ${res.message}`,
          httpStatus: res.status ?? null,
        })
        .where(eq(acqSources.id, s.id));
      log(`  radar could not check ${s.canonicalUrl}: ${res.message}`);
      continue;
    }
    const ex = await extract(res.body, res.contentType, res.finalUrl, { ocr: false });
    const fp = pageFingerprint(ex.pages.join("\n"), ex.links);
    const hash = sha256(JSON.stringify(fp));
    const dir = join(STORAGE_DIR, "radar", examId);
    mkdirSync(dir, { recursive: true });
    const snapPath = join(dir, `${hash.slice(0, 40)}.json`);
    writeFileSync(
      snapPath,
      JSON.stringify({ url: s.canonicalUrl, checkedAt: now, ...fp }, null, 1),
    );

    const [last] = await db
      .select()
      .from(acqChanges)
      .where(eq(acqChanges.sourceId, s.id))
      .orderBy(desc(acqChanges.detectedAt))
      .limit(1);
    const prevHash = last?.newHash ?? null;
    if (prevHash === hash) {
      await db
        .update(acqSources)
        .set({ lastCheckedAt: now, lastError: null })
        .where(eq(acqSources.id, s.id));
      continue;
    }
    const prev: Fingerprint | null = last
      ? JSON.parse(readFileSync(last.newSnapshot, "utf8"))
      : null;
    const d = diffFingerprints(prev, fp);
    const first = !last;
    const summary = first
      ? `Started watching: ${fp.links.length} links recorded.`
      : [
          d.added.length
            ? `${d.added.length} new link(s): ${d.added
                .slice(0, 3)
                .map((l) => l.text || l.url)
                .join("; ")}`
            : "",
          d.removed.length ? `${d.removed.length} link(s) removed` : "",
          d.newLines.length ? `${d.newLines.length} changed line(s) of text` : "",
        ]
          .filter(Boolean)
          .join(". ") || "Page content changed.";
    await db.insert(acqChanges).values({
      examId,
      sourceId: s.id,
      previousHash: prevHash,
      newHash: hash,
      previousSnapshot: last?.newSnapshot ?? null,
      newSnapshot: snapPath,
      summary,
      addedLinks: first ? [] : d.added,
      removedLinks: first ? [] : d.removed,
      status: first ? "seen" : "new",
    });
    await db
      .update(acqSources)
      .set({ lastCheckedAt: now, contentHash: hash, lastError: null })
      .where(eq(acqSources.id, s.id));
    if (!first) {
      changes++;
      log(`  CHANGE ${s.canonicalUrl}: ${summary}`);
    }
    // New document links from an official page go to the pipeline.
    for (const l of first ? fp.links : d.added) {
      const rel = relevance(pipeline.profile, l.text, l.url);
      if (/\.pdf($|\?)/i.test(l.url) || rel >= 40) {
        await pipeline.addSource(l.url, {
          title: l.text || undefined,
          discoveredFrom: s.canonicalUrl,
          relevance: Math.max(rel, 50),
          depth: 1,
        });
      }
    }
  }
  pipeline.stats.changes = changes;
  await pipeline.finishRun("finished");
  return { checked: watched.length, changes };
}
