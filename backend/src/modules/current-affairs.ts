/**
 * Current affairs feed for General Knowledge (RAD-09).
 *
 * Source: Wikipedia's "Current events" portal, one page per day, read with the
 * same polite fetcher as Exam Radar (honest user agent, robots.txt respected).
 * Government news sites tried (PIB) refuse automated readers, so they are not
 * used. Items are short summaries shown with a link and the CC BY-SA licence.
 * Items about India and about ships, ports and the sea are tagged, because
 * those matter most for IMU-CET General Knowledge.
 */
import type { FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import * as cheerio from "cheerio";
import { desc, gte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { currentAffairs } from "../db/schema";
import { PoliteFetcher } from "../acquire/http";
import { parse } from "../lib/http";
import { requireProfile } from "../lib/user";

const LICENCE = "CC BY-SA 4.0";
const LABEL = "Wikipedia: Portal:Current events";

const MARITIME =
  /\b(ship|ships|shipping|vessel|tanker|cargo|port|ports|harbou?r|navy|naval|maritime|sea|seafarers?|sailors?|coast ?guard|IMO|piracy|strait|canal|ocean|offshore|crew)\b/i;
const INDIA =
  /\b(India|Indian|New Delhi|Delhi|Mumbai|Kolkata|Chennai|Modi|ISRO|Lok Sabha|Rajya Sabha|RBI)\b/;

export function tagsFor(text: string): string[] {
  const t: string[] = [];
  if (INDIA.test(text)) t.push("India");
  if (MARITIME.test(text)) t.push("Maritime");
  return t;
}

/** Portal page name for a date, e.g. 2026_December_12. */
export function portalDay(d: Date): string {
  const m = d.toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
  return `${d.getUTCFullYear()}_${m}_${d.getUTCDate()}`;
}

/** The news lines on one day's portal page: leaf list items under each category heading. */
export function parsePortal(html: string) {
  const $ = cheerio.load(html);
  const box = $(".current-events-content").first();
  const out: { category: string; story: string | null; text: string }[] = [];
  let category = "Other";
  box.children().each((_, el) => {
    const $el = $(el);
    if (el.tagName === "p") {
      const c = $el.text().trim();
      if (c) category = c;
      return;
    }
    if (el.tagName !== "ul") return;
    $el.find("li").each((__, li) => {
      const $li = $(li);
      if ($li.children("ul").length) return;
      const text = $li
        .text()
        .replace(/\s+/g, " ")
        .replace(/\[\d+\]/g, "")
        .trim();
      if (text.length < 20) return;
      const parent = $li.parent().closest("li");
      const story = parent.length
        ? parent.clone().children("ul").remove().end().text().replace(/\s+/g, " ").trim() || null
        : null;
      out.push({ category, story, text: text.slice(0, 600) });
    });
  });
  return out;
}

export async function refreshCurrentAffairs(
  db: Db,
  days = 7,
  fetcher = new PoliteFetcher({ perDomainDelayMs: 1000 }),
) {
  let added = 0;
  const errors: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.now() - i * 86_400_000);
    const day = d.toISOString().slice(0, 10);
    const url = `https://en.wikipedia.org/wiki/Portal:Current_events/${portalDay(d)}`;
    const r = await fetcher.get(url);
    if (!r.ok) {
      if (r.reason !== "not_found") errors.push(`${day}: ${r.message}`);
      continue;
    }
    const items = parsePortal(r.body.toString("utf8"));
    for (const it of items) {
      const id = createHash("sha256").update(`${day}|${it.text}`).digest("hex").slice(0, 24);
      const res = await db
        .insert(currentAffairs)
        .values({
          id,
          day,
          category: it.category,
          story: it.story,
          text: it.text,
          tags: tagsFor(`${it.story ?? ""} ${it.text}`),
          sourceUrl: url,
          sourceLabel: LABEL,
          licence: LICENCE,
        })
        .onConflictDoNothing()
        .returning({ id: currentAffairs.id });
      added += res.length;
    }
  }
  return { added, errors };
}

let refreshing: Promise<unknown> | null = null;

export function currentAffairsRoutes(app: FastifyInstance, db: Db) {
  app.get("/api/current-affairs", async (req) => {
    await requireProfile(db);
    const { days } = parse(
      z.object({ days: z.coerce.number().int().min(1).max(30).default(7) }),
      req.query,
    );
    const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    const items = await db
      .select()
      .from(currentAffairs)
      .where(gte(currentAffairs.day, since))
      .orderBy(desc(currentAffairs.day), currentAffairs.category);
    const [last] = await db
      .select({ at: sql<string>`max(${currentAffairs.fetchedAt})` })
      .from(currentAffairs);
    return {
      items,
      lastFetchedAt: last?.at ?? null,
      refreshing: !!refreshing,
      source: {
        label: LABEL,
        licence: LICENCE,
        url: "https://en.wikipedia.org/wiki/Portal:Current_events",
      },
    };
  });

  /** Read the last 7 days again. Runs in the background; the list fills in as days are read. */
  app.post("/api/current-affairs/refresh", async () => {
    await requireProfile(db);
    if (!refreshing)
      refreshing = refreshCurrentAffairs(db)
        .catch((e) => app.log.warn(`Current affairs: ${(e as Error).message}`))
        .finally(() => (refreshing = null));
    return { started: true };
  });
}
