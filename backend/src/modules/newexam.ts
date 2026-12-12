/**
 * Add any exam. Discovery finds the official site and the documents that
 * usually carry the syllabus and pattern; the learner checks and edits a plain
 * outline; creating the exam writes it as content files (the same format as
 * the built-in exams) and loads it. Topic ids are prefixed with the exam id so
 * exams never share topics, and topic matching stays per exam.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { DEFAULT_CONTENT_DIR, loadExam } from "@studyos/content";
import { stringify } from "yaml";
import { z } from "zod";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { exams } from "../db/schema";
import { seedExam } from "../db/seed";
import { extract } from "../acquire/extract";
import { PoliteFetcher } from "../acquire/http";
import { draftProfileFor } from "../acquire/profile";
import { search, searchProviders } from "../acquire/search";
import { HttpError, parse } from "../lib/http";

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

const OFFICIAL_HOST = /\.(gov|nic|ac|edu|org|res)\.in$|\.gov$|\.edu$|\.ac\.[a-z]{2}$/;
const DOC_KINDS: [string, RegExp][] = [
  ["syllabus", /syllabus|curriculum/i],
  ["pattern", /pattern|scheme of exam|exam scheme|marking/i],
  [
    "bulletin",
    /bulletin|prospectus|brochure|information (?:bulletin|brochure)|notification|advertisement/i,
  ],
  ["paper", /question paper|sample paper|previous|model paper|mock/i],
];

/** Subject names commonly seen in entrance-exam syllabi; used to split an outline. */
const SUBJECT_WORDS =
  /^(physics|chemistry|mathematics|maths|biology|botany|zoology|english|english language|general knowledge|general awareness|current affairs|general aptitude|aptitude|reasoning|logical reasoning|quantitative aptitude|numerical ability|general science|computer science|economics|history|geography|polity|accountancy|business studies|drawing|planning)\b/i;

const UNIT = /^(?:unit|chapter|module)\s*[-–]?\s*([0-9]+|[ivx]{1,5})\b\s*[:.\-–]?\s*(.*)$/i;
const SUBJECT_AT_START = new RegExp(SUBJECT_WORDS.source.replace("\\b", "(?![a-z])"), "i");

const clean = (raw: string) =>
  raw
    .replace(/^[\s•●▪■◦*\-–—\d.()]+/, "")
    // "a)", "(b)", "iv." enumerations; a plain word like "Vectors" stays whole.
    .replace(/^\(?(?:[a-z]|[ivx]{1,4})[.)]\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
const titleCase = (s: string) =>
  s === s.toUpperCase()
    ? s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_m, a, b) => a + b.toUpperCase())
    : s;
const tidy = (s: string) =>
  s
    .replace(/[:;]/g, " -")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–.,]+|[\s\-–.,]+$/g, "");
/** A long sentence of a syllabus becomes several topics, split at commas. */
const pieces = (s: string): string[] => {
  if (s.length <= 90) return [s];
  const out: string[] = [];
  for (const part of s.split(/,\s+/)) {
    const last = out.at(-1);
    if (last && last.length + part.length < 60) out[out.length - 1] = `${last}, ${part}`;
    else out.push(part);
  }
  return out;
};

/**
 * A first outline from syllabus text. Subject headings start a subject; "Unit
 * 3: Matrices" style headings become chapters, with the text under them split
 * into topics. Without unit headings, the short lines under a subject become
 * chapters. Rough on purpose: the learner edits it before anything is created.
 */
export function outlineFromText(text: string): string {
  type Chapter = { name: string; body: string[] };
  const subjects: { name: string; chapters: Chapter[]; loose: string[] }[] = [];
  let awaitingTitle: Chapter | null = null;
  const cur = () => subjects.at(-1);
  const unit = (rest: string) => {
    const s = cur();
    if (!s) return;
    const ch = { name: tidy(rest), body: [] };
    s.chapters.push(ch);
    awaitingTitle = ch.name ? null : ch;
  };
  for (const raw of text.split(/\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line || /^page \d+|^\d+$/i.test(line)) continue;

    // "Part I Mathematics" or "Section B: Physics" also start a subject.
    const head = clean(line).replace(
      /^(?:part|section|paper)\s*[-–]?\s*[a-z0-9]{1,4}\b\s*[:.\-–]?\s*/i,
      "",
    );
    const subj = head.match(SUBJECT_AT_START);
    if (subj) {
      const rest = head.slice(subj[0].length).replace(/^[\s:\-–]+/, "");
      const u = rest.match(UNIT);
      if (
        u ||
        (!rest && line.length <= 40) ||
        (rest.split(" ").length <= 2 && !/[a-z]{3,}\s+[a-z]/.test(rest) && line.length <= 40)
      ) {
        const name = titleCase(subj[0]).replace(/^Maths$/i, "Mathematics");
        // A subject seen again (a second paper) carries on the first one.
        const seen = subjects.findIndex((x) => x.name === name);
        if (seen >= 0) subjects.push(subjects.splice(seen, 1)[0]!);
        else subjects.push({ name, chapters: [], loose: [] });
        awaitingTitle = null;
        if (u) unit(u[2]!);
        continue;
      }
    }
    const u = line.match(UNIT);
    if (u && cur()) {
      unit(u[2]!);
      continue;
    }
    const s = cur();
    if (!s) continue;
    const body = clean(line);
    if (!body) continue;
    // Set inside unit(), so TypeScript cannot see it change here.
    const pending = awaitingTitle as Chapter | null;
    if (pending) {
      pending.name = tidy(body);
      awaitingTitle = null;
      continue;
    }
    const ch = s.chapters.at(-1);
    if (ch) ch.body.push(body);
    else if (/^[a-z]/.test(body) && s.loose.length) s.loose[s.loose.length - 1] += ` ${body}`;
    else s.loose.push(body);
  }

  const out: string[] = [];
  for (const s of subjects) {
    const lines = s.chapters.length
      ? s.chapters
          // The same unit again (in a second paper) is kept once.
          .filter(
            (c, i, all) =>
              c.name && all.findIndex((x) => x.name.toLowerCase() === c.name.toLowerCase()) === i,
          )
          .map((c) => {
            const topics = c.body
              .join(" ")
              .split(/;|\.\s+(?=[A-Z])/)
              .map(tidy)
              .flatMap(pieces)
              .map(tidy)
              .filter((t) => t.length >= 3 && t.length <= 90)
              .slice(0, 15);
            return `- ${titleCase(c.name)}${topics.length ? `: ${topics.join("; ")}` : ""}`;
          })
      : s.loose
          .map(tidy)
          .filter((l) => l.length >= 3 && l.length <= 90 && !/^syllabus for\b/i.test(l))
          .slice(0, 30)
          .map((l) => `- ${l}`);
    if (!lines.length) continue;
    out.push(s.name, ...lines);
  }
  return out.join("\n");
}

export interface OutlineSubject {
  name: string;
  chapters: { name: string; topics: string[] }[];
}

/** "Subject" lines and "- Chapter: topic; topic" lines into a structure. */
export function parseOutline(text: string): OutlineSubject[] {
  const subjects: OutlineSubject[] = [];
  for (const raw of text.split(/\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^[-*•]\s*(.+)$/);
    if (!m) {
      subjects.push({ name: line.replace(/:$/, ""), chapters: [] });
      continue;
    }
    if (!subjects.length) subjects.push({ name: "General", chapters: [] });
    const [name, rest] = m[1]!.split(/:(.*)/s);
    const topics = (rest ?? "")
      .split(/;/)
      .map((t) => t.trim())
      .filter(Boolean);
    subjects.at(-1)!.chapters.push({ name: name!.trim(), topics });
  }
  return subjects.filter((s) => s.chapters.length > 0);
}

const createBody = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/, "Use lowercase letters, digits and dashes."),
  shortName: z.string().trim().min(1).max(30),
  name: z.string().trim().min(3).max(150),
  authority: z.object({ name: z.string().trim().min(1).max(150), url: z.url() }),
  officialDomains: z.array(z.string().min(3)).max(5).default([]),
  year: z.number().int().min(2024).max(2100),
  outline: z.string().min(3).max(50_000),
  /** Where the outline came from: an official document, or the learner. */
  outlineSource: z.object({ title: z.string().min(1).max(200), url: z.url() }).optional(),
  pattern: z
    .object({
      durationMinutes: z.number().int().positive().max(600),
      sections: z
        .array(
          z.object({
            subject: z.string().min(1),
            questionCount: z.number().int().positive().max(500),
            marksPerCorrect: z.number().positive().max(10),
            negativePerWrong: z.number().min(0).max(10),
          }),
        )
        .min(1),
    })
    .optional(),
});

export function newExamRoutes(app: FastifyInstance, db: Db) {
  /** Step 1: find the official site and documents that may hold the syllabus and pattern. */
  app.post("/api/exams/discover", async (req) => {
    const { name, site } = parse(
      z.object({ name: z.string().trim().min(2).max(150), site: z.url().optional() }),
      req.body,
    );
    const notes: string[] = [];
    let domains: string[] = [];
    if (site) domains = [new URL(site).hostname];
    else {
      try {
        const r = await search(searchProviders(), `${name} official website`);
        domains = [
          ...new Set(
            r.hits.map((h) => new URL(h.url).hostname).filter((h) => OFFICIAL_HOST.test(h)),
          ),
        ].slice(0, 3);
      } catch {
        notes.push("Search is not available right now; enter the official site yourself.");
      }
      if (!domains.length) notes.push("No official-looking site found; enter it yourself.");
    }

    const fetcher = new PoliteFetcher({ perDomainDelayMs: 500 });
    const documents: { text: string; url: string; kind: string }[] = [];
    let title = "";
    for (const d of domains.slice(0, 2)) {
      const res = await fetcher.get(site && d === new URL(site).hostname ? site : `https://${d}/`);
      if (!res.ok) {
        notes.push(`Could not open ${d}: ${res.message}`);
        continue;
      }
      const page = await extract(res.body, res.contentType, res.finalUrl).catch(() => null);
      if (!page) continue;
      title ||= page.title;
      for (const l of page.links) {
        const s = `${l.text} ${l.url}`;
        const kind = DOC_KINDS.find(([, re]) => re.test(s))?.[0];
        if (kind && !documents.some((x) => x.url === l.url))
          documents.push({ text: l.text.slice(0, 140) || l.url, url: l.url, kind });
      }
    }
    // Searching for the syllabus PDF itself often finds what the home page hides.
    try {
      const r = await search(searchProviders(), `${name} syllabus pdf`);
      for (const h of r.hits.slice(0, 8))
        if (!documents.some((x) => x.url === h.url))
          documents.push({
            text: h.title.slice(0, 140),
            url: h.url,
            kind: OFFICIAL_HOST.test(new URL(h.url).hostname)
              ? "syllabus"
              : "syllabus (other site)",
          });
    } catch {
      /* search optional */
    }
    const order = ["syllabus", "pattern", "bulletin", "paper", "syllabus (other site)"];
    documents.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));

    const base = slug(name.replace(/\(.*?\)/g, ""));
    const short =
      name.match(/\b[A-Z]{2,}(?:[- ][A-Z0-9]{2,})*\b/)?.[0] ??
      name.split(" ").slice(0, 3).join(" ");
    return {
      suggested: {
        id: slug(short) || base,
        shortName: short,
        name,
        authority: {
          name: title.split(/[|–-]/)[0]?.trim() || name,
          url: domains[0] ? `https://${domains[0]}` : "",
        },
        officialDomains: domains,
      },
      documents: documents.slice(0, 25),
      notes,
    };
  });

  /** Step 2 (optional): read a syllabus document into a first outline to edit. */
  app.post("/api/exams/outline", async (req) => {
    const { url } = parse(z.object({ url: z.url() }), req.body);
    const res = await new PoliteFetcher({ perDomainDelayMs: 500 }).get(url);
    if (!res.ok)
      throw new HttpError(400, "fetch_failed", `Could not open the document: ${res.message}`);
    const page = await extract(res.body, res.contentType, res.finalUrl, { maxPages: 40 } as never);
    const outline = outlineFromText(page.pages.join("\n"));
    return {
      outline,
      found: parseOutline(outline).length,
      warnings: page.warnings,
    };
  });

  /** Step 3: write the exam's content files and load them. */
  app.post("/api/exams/create", async (req) => {
    const b = parse(createBody, req.body);
    // New exams live with the built-in ones (STUDYOS_CONTENT_DIR moves them, e.g. in tests).
    const root = process.env.STUDYOS_CONTENT_DIR ?? DEFAULT_CONTENT_DIR;
    const dir = join(root, b.id);
    const [taken] = await db.select({ id: exams.id }).from(exams).where(eq(exams.id, b.id));
    if (taken || existsSync(join(dir, "exam.yaml")))
      throw new HttpError(409, "exam_exists", `An exam with id ${b.id} already exists.`);
    const subjects = parseOutline(b.outline);
    if (!subjects.length)
      throw new HttpError(
        400,
        "empty_outline",
        'The outline needs at least one subject line with "- chapter" lines under it.',
      );
    const today = new Date().toISOString().slice(0, 10);
    const officialId = `${b.id}-official-site`;
    const sources = [
      {
        id: officialId,
        title: `${b.authority.name} official website`,
        url: b.authority.url,
        publisher: b.authority.name,
        kind: "official",
        accessedAt: today,
      },
      {
        id: `${b.id}-learner`,
        title: "Entered in StudyOS by the learner",
        url: "https://studyos.local/learner",
        publisher: "You",
        kind: "app_authored",
        accessedAt: today,
        notes: "Outline or pattern typed or edited in the add-exam screen.",
      },
      ...(b.outlineSource
        ? [
            {
              id: `${b.id}-syllabus-doc`,
              title: b.outlineSource.title,
              url: b.outlineSource.url,
              publisher: b.authority.name,
              kind: OFFICIAL_HOST.test(new URL(b.outlineSource.url).hostname)
                ? "official"
                : "secondary",
              accessedAt: today,
            },
          ]
        : []),
    ];
    const syllabusSources = b.outlineSource
      ? [`${b.id}-syllabus-doc`, `${b.id}-learner`]
      : [`${b.id}-learner`];

    const used = new Set<string>();
    const uid = (s: string) => {
      let id = s.slice(0, 60).replace(/-+$/, "");
      for (let n = 2; used.has(id); n++) id = `${s.slice(0, 56)}-${n}`;
      used.add(id);
      return id;
    };
    const syllabus = {
      id: `${b.id}-${b.year}-syllabus`,
      examId: b.id,
      year: b.year,
      sourceIds: syllabusSources,
      verificationStatus: "unverified",
      lastCheckedAt: today,
      notes: "Added in StudyOS from the add-exam screen; check it against the official syllabus.",
      subjects: subjects.map((s) => {
        // Subjects are shared concepts (Physics is Physics); chapters and topics belong to this exam.
        const sid = slug(s.name) || uid(`${b.id}-subject`);
        return {
          id: sid,
          name: s.name,
          chapters: s.chapters.map((c) => {
            const cid = uid(`${b.id}-${slug(c.name) || "chapter"}`);
            const topicNames = c.topics.length ? c.topics : [c.name];
            return {
              id: cid,
              name: c.name,
              topics: topicNames.map((t) => ({
                id: uid(`${cid}-${slug(t) || "topic"}`),
                name: t,
                summary: c.topics.length ? `Part of ${c.name}.` : `Everything under ${c.name}.`,
              })),
            };
          }),
        };
      }),
    };
    const subjectIdOf = (name: string) =>
      syllabus.subjects.find((s) => s.name.toLowerCase() === name.toLowerCase())?.id;
    const pattern = b.pattern
      ? {
          id: `${b.id}-${b.year}`,
          examId: b.id,
          year: b.year,
          status: "announced",
          durationMinutes: b.pattern.durationMinutes,
          sections: b.pattern.sections.map((s) => {
            const sid = subjectIdOf(s.subject);
            if (!sid)
              throw new HttpError(
                400,
                "bad_section",
                `Section "${s.subject}" is not a subject in the outline.`,
              );
            return {
              id: sid,
              subjectId: sid,
              name: s.subject,
              questionCount: s.questionCount,
              marking: { marksPerCorrect: s.marksPerCorrect, negativePerWrong: s.negativePerWrong },
            };
          }),
          sourceIds: [`${b.id}-learner`],
          verificationStatus: "unverified",
          lastCheckedAt: today,
          notes: "Entered in the add-exam screen; check it against the official notification.",
        }
      : {
          id: `${b.id}-${b.year}`,
          examId: b.id,
          year: b.year,
          status: "not_yet_announced",
          sections: [],
          sourceIds: [officialId],
          verificationStatus: "unverified",
          lastCheckedAt: today,
        };

    mkdirSync(join(dir, "syllabus"), { recursive: true });
    mkdirSync(join(dir, "patterns"), { recursive: true });
    const header = "# Created in StudyOS (add-exam screen). Check against official documents.\n";
    writeFileSync(
      join(dir, "exam.yaml"),
      header +
        stringify({
          id: b.id,
          shortName: b.shortName,
          name: b.name,
          authority: b.authority,
          description: `${b.name}. Added in StudyOS by the learner.`,
          programmes: [],
          sourceIds: [officialId],
          verificationStatus: "unverified",
          lastCheckedAt: today,
        }),
    );
    writeFileSync(join(dir, "sources.yaml"), header + stringify({ sources }));
    writeFileSync(join(dir, "syllabus", `${b.year}.yaml`), header + stringify(syllabus));
    writeFileSync(join(dir, "patterns", `${b.year}.yaml`), header + stringify(pattern));
    writeFileSync(
      join(dir, "acquisition.yaml"),
      "# Drafted by the add-exam screen. Check officialDomains and seeds.\n" +
        stringify(draftProfileFor(b.id, b.name, b.officialDomains)),
    );

    const content = loadExam(dir, root);
    await seedExam(db, content);
    return {
      id: b.id,
      subjects: syllabus.subjects.length,
      chapters: syllabus.subjects.reduce((n, s) => n + s.chapters.length, 0),
      topics: syllabus.subjects.reduce(
        (n, s) => n + s.chapters.reduce((m, c) => m + c.topics.length, 0),
        0,
      ),
      patternAnnounced: !!b.pattern,
      folder: dir,
    };
  });
}
