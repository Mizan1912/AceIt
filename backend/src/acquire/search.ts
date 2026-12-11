/**
 * Web search for discovery (PRD v1.1 U2). Pluggable providers, tried in order:
 *
 *   BRAVE_API_KEY            Brave Search API (free tier: about 2,000 queries a month)
 *   GOOGLE_CSE_KEY + _CX     Google Programmable Search JSON API (free: 100 a day)
 *   SEARXNG_URL              a SearXNG instance you run yourself (unlimited)
 *
 * Search engines forbid scraping their result pages and block bots, so the
 * engine only uses their official APIs. With none configured, discovery uses
 * the profile's seed pages, sitemaps and link following, and pages you give it
 * with `pnpm acquire import <url>`.
 */

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
  provider: string;
}

export interface SearchProvider {
  name: string;
  search(query: string): Promise<SearchHit[]>;
}

const json = async (res: Response) => {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<Record<string, unknown>>;
};

function brave(key: string): SearchProvider {
  return {
    name: "brave",
    async search(q) {
      const r = await json(
        await fetch(
          `https://api.search.brave.com/res/v1/web/search?count=20&q=${encodeURIComponent(q)}`,
          {
            headers: { accept: "application/json", "x-subscription-token": key },
          },
        ),
      );
      const results = ((r.web as { results?: unknown[] })?.results ?? []) as {
        url: string;
        title: string;
        description?: string;
      }[];
      return results.map((x) => ({
        url: x.url,
        title: x.title,
        snippet: x.description ?? "",
        provider: "brave",
      }));
    },
  };
}

function googleCse(key: string, cx: string): SearchProvider {
  return {
    name: "google-cse",
    async search(q) {
      const out: SearchHit[] = [];
      for (const start of [1, 11]) {
        const r = await json(
          await fetch(
            `https://www.googleapis.com/customsearch/v1?key=${key}&cx=${cx}&num=10&start=${start}&q=${encodeURIComponent(q)}`,
          ),
        );
        const items = (r.items ?? []) as { link: string; title: string; snippet?: string }[];
        out.push(
          ...items.map((x) => ({
            url: x.link,
            title: x.title,
            snippet: x.snippet ?? "",
            provider: "google-cse",
          })),
        );
        if (items.length < 10) break;
      }
      return out;
    },
  };
}

function searxng(base: string): SearchProvider {
  return {
    name: "searxng",
    async search(q) {
      const r = await json(
        await fetch(`${base.replace(/\/$/, "")}/search?format=json&q=${encodeURIComponent(q)}`),
      );
      const results = (r.results ?? []) as { url: string; title: string; content?: string }[];
      return results.map((x) => ({
        url: x.url,
        title: x.title,
        snippet: x.content ?? "",
        provider: "searxng",
      }));
    },
  };
}

export function searchProviders(env = process.env): SearchProvider[] {
  const out: SearchProvider[] = [];
  if (env.BRAVE_API_KEY) out.push(brave(env.BRAVE_API_KEY));
  if (env.GOOGLE_CSE_KEY && env.GOOGLE_CSE_CX)
    out.push(googleCse(env.GOOGLE_CSE_KEY, env.GOOGLE_CSE_CX));
  if (env.SEARXNG_URL) out.push(searxng(env.SEARXNG_URL));
  return out;
}

/** Run a query on the first provider that answers. Records which one did. */
export async function search(
  providers: SearchProvider[],
  query: string,
): Promise<{ hits: SearchHit[]; provider: string | null; errors: string[] }> {
  const errors: string[] = [];
  for (const p of providers) {
    try {
      const hits = await p.search(query);
      return { hits, provider: p.name, errors };
    } catch (e) {
      errors.push(`${p.name}: ${(e as Error).message}`);
    }
  }
  return { hits: [], provider: null, errors };
}
