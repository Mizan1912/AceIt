/**
 * Acquisition profiles: what to look for, per exam. Profiles live next to the
 * exam content (packages/content/data/<exam>/acquisition.yaml) so changing or
 * adding an exam means adding a profile, not changing code.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CONTENT_DIR } from "@studyos/content";
import { ACQ_CONTENT_KINDS } from "@studyos/shared";
import { parse } from "yaml";
import { z } from "zod";

export const profileSchema = z.object({
  examId: z.string().min(1),
  names: z.array(z.string().min(1)).min(1),
  officialDomains: z.array(z.string().min(1)),
  seeds: z
    .array(
      z.object({
        url: z.url(),
        kind: z.enum(ACQ_CONTENT_KINDS).default("listing"),
        monitor: z.boolean().default(false),
      }),
    )
    .default([]),
  searchQueries: z.array(z.string().min(1)).default([]),
  years: z.array(z.number().int()).default([]),
  relevanceKeywords: z
    .object({
      strong: z.array(z.string()).default([]),
      medium: z.array(z.string()).default([]),
      weak: z.array(z.string()).default([]),
    })
    .default({ strong: [], medium: [], weak: [] }),
  /**
   * Words that mark a document as being for another exam or course run by the
   * same body (an M.Tech paper on a UG exam's site). Such documents are not
   * parsed for questions and their links are not followed. Whole words only.
   */
  excludeKeywords: z.array(z.string().min(1)).default([]),
  knownThirdParty: z
    .array(
      z.object({
        domain: z.string(),
        publisher: z.string(),
        /** Pages on that site to start from (listing or search pages). */
        seeds: z.array(z.url()).default([]),
      }),
    )
    .default([]),
  blockedDomains: z.array(z.string()).default([]),
  limits: z
    .object({
      maxSources: z.number().int().positive().default(400),
      maxDepth: z.number().int().min(0).default(2),
      perDomainDelayMs: z.number().int().min(500).default(2500),
    })
    .default({ maxSources: 400, maxDepth: 2, perDomainDelayMs: 2500 }),
});
export type AcquisitionProfile = z.infer<typeof profileSchema>;

export const profilePath = (examId: string, dir = DEFAULT_CONTENT_DIR) =>
  join(dir, examId, "acquisition.yaml");

export function loadProfile(examId: string, dir = DEFAULT_CONTENT_DIR): AcquisitionProfile {
  const file = profilePath(examId, dir);
  if (!existsSync(file)) {
    throw new Error(
      `No acquisition profile for "${examId}" at ${file}. Draft one with: pnpm acquire profile --exam ${examId} --name "<exam name>"`,
    );
  }
  return profileSchema.parse(parse(readFileSync(file, "utf8")));
}

/** Expand {exam}, {year} and {subject} in the profile's query templates. */
export function expandQueries(p: AcquisitionProfile, subjects: string[]): string[] {
  const out = new Set<string>();
  const exam = p.names[0]!;
  for (const tpl of p.searchQueries) {
    const years: (number | null)[] = tpl.includes("{year}") ? p.years : [null];
    const subs: (string | null)[] = tpl.includes("{subject}") ? subjects : [null];
    for (const y of years)
      for (const s of subs) {
        out.add(
          tpl
            .replaceAll("{exam}", exam)
            .replaceAll("{year}", y == null ? "" : String(y))
            .replaceAll("{subject}", s ?? "")
            .replace(/\s+/g, " ")
            .trim(),
        );
      }
  }
  return [...out];
}

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
};

const domainMatches = (host: string, domain: string) =>
  host === domain || host.endsWith("." + domain.replace(/^www\./, ""));

/** The page a Wayback Machine URL is a copy of, or the URL itself. */
export const originalUrl = (url: string) => {
  const m = /^https?:\/\/web\.archive\.org\/web\/\d+[a-z_]*\/(https?:\/\/.+)$/i.exec(url);
  return m ? m[1]! : url;
};

export const isOfficial = (p: AcquisitionProfile, url: string) =>
  p.officialDomains.some((d) => domainMatches(hostOf(originalUrl(url)), d.replace(/^www\./, "")));

export const isBlocked = (p: AcquisitionProfile, url: string) =>
  p.blockedDomains.some((d) => domainMatches(hostOf(url), d));

export const publisherFor = (p: AcquisitionProfile, url: string) => {
  const host = hostOf(url);
  if (isOfficial(p, url))
    return `${p.names.at(-1) ?? host}${host === "web.archive.org" ? " (archived copy)" : ""}`;
  return p.knownThirdParty.find((k) => domainMatches(host, k.domain))?.publisher ?? host;
};

/** A starting acquisition profile for a new exam; people check and edit it afterwards. */
export function draftProfileFor(
  examId: string,
  name: string,
  official: string[],
): AcquisitionProfile {
  return {
    examId,
    names: [name],
    officialDomains: official,
    seeds: official.map((d) => ({ url: `https://${d}/`, kind: "listing", monitor: true })),
    searchQueries: [
      "{exam} previous year question paper {year}",
      "{exam} question paper {year} pdf",
      "{exam} memory based questions {year}",
      "{exam} answer key {year}",
      "{exam} official notification {year}",
      "{exam} syllabus pdf",
      "{exam} sample paper pdf",
      "{exam} {subject} questions",
    ],
    years: Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i),
    relevanceKeywords: {
      strong: [name.toLowerCase()],
      medium: [
        "question paper",
        "previous year",
        "pyq",
        "answer key",
        "sample paper",
        "syllabus",
        "notification",
        "memory based",
        "solved paper",
      ],
      weak: [],
    },
    excludeKeywords: [],
    knownThirdParty: [],
    blockedDomains: [
      "facebook.com",
      "instagram.com",
      "twitter.com",
      "x.com",
      "t.me",
      "telegram.me",
      "whatsapp.com",
      "wa.me",
      "linkedin.com",
      "accounts.google.com",
      "forms.gle",
      "youtube.com",
      "amazon.in",
      "amazon.com",
      "quora.com",
      "scribd.com",
    ],
    limits: { maxSources: 400, maxDepth: 2, perDomainDelayMs: 2500 },
  };
}
