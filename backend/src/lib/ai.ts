/**
 * AI gateway (PRD 11.2, 11.3). One entry point, chat(), routes every AI
 * request through the free providers in the PRD's order:
 *
 *   1. Groq (primary)                         GROQ_API_KEY
 *   2. OpenRouter free models                 OPENROUTER_API_KEY
 *   3. Google Gemini (AI Studio free tier)    GEMINI_API_KEY
 *
 * - Quota-aware: each provider's per-minute and per-day request counts are
 *   tracked against its free limits, and a 429 (or a "remaining 0" header)
 *   rests that provider until its reset. A quota error is never retried on the
 *   same provider; the request moves on to the next one.
 * - Fallback only to providers the learner has accepted the data note for and
 *   not switched off (the caller passes that list).
 * - Short tasks use the provider's small model, long ones its large model.
 * - Identical requests within a day are answered from a small cache.
 * - Logged: provider, model, status and sizes. Never the text.
 * - Keys are read on the server only and never sent to the browser.
 *
 * Model names and limits were checked on the providers' own pages on
 * 2026-12-12 and can be overridden in .env (GROQ_MODEL, GROQ_MODEL_SMALL,
 * OPENROUTER_MODEL, GEMINI_MODEL, GEMINI_MODEL_SMALL; *_BASE_URL for tests).
 *
 * For tests and a local model: STUDYOS_AI_PROVIDER=custom|ollama with
 * STUDYOS_AI_BASE_URL is put in front of the list and needs no note.
 *
 * Everything an AI writes is shown labelled "AI" and never stored as a fact,
 * an answer key or a past-year question. The rest of StudyOS works without AI.
 */
import { createHash } from "node:crypto";
import { HttpError } from "./http";

export type Tier = "small" | "large";
export type ProviderId = "groq" | "openrouter" | "gemini" | "custom" | "ollama";

export interface ProviderConfig {
  id: ProviderId;
  label: string;
  baseUrl: string;
  key: string | null;
  keyEnv: string | null;
  models: Record<Tier, string>;
  /** Free-plan request limits; null where the provider sets them per account. */
  limits: { rpm: number | null; rpd: number | null };
  /** Shown before the first request to this provider. */
  dataNote: string;
  signup: string;
  local: boolean;
}

const CLOUD: Omit<ProviderConfig, "key">[] = [
  {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    keyEnv: "GROQ_API_KEY",
    models: { large: "openai/gpt-oss-120b", small: "openai/gpt-oss-20b" },
    limits: { rpm: 30, rpd: 1000 },
    dataNote:
      "Groq runs open models on its own servers. Its policy says API inputs are not used to train models.",
    signup: "https://console.groq.com/keys",
    local: false,
  },
  {
    id: "openrouter",
    label: "OpenRouter (free models)",
    baseUrl: "https://openrouter.ai/api/v1",
    keyEnv: "OPENROUTER_API_KEY",
    models: { large: "openrouter/free", small: "openrouter/free" },
    limits: { rpm: 20, rpd: 50 },
    dataNote:
      "OpenRouter passes requests to whichever free model is available. Some free model hosts keep prompts or use them for training.",
    signup: "https://openrouter.ai/settings/keys",
    local: false,
  },
  {
    id: "gemini",
    label: "Google Gemini (AI Studio free tier)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    keyEnv: "GEMINI_API_KEY",
    models: { large: "gemini-flash-latest", small: "gemini-flash-lite-latest" },
    limits: { rpm: null, rpd: null },
    dataNote:
      "On the free tier Google may keep what you send and use it to improve its products, and people may review it.",
    signup: "https://aistudio.google.com/apikey",
    local: false,
  },
];

/** Every provider, configured or not, in routing order. */
export function providerList(env = process.env): (ProviderConfig & { configured: boolean })[] {
  const out: (ProviderConfig & { configured: boolean })[] = [];
  const named = env.STUDYOS_AI_PROVIDER?.trim().toLowerCase();
  if (named === "custom" || named === "ollama") {
    const baseUrl = (
      env.STUDYOS_AI_BASE_URL || (named === "ollama" ? "http://localhost:11434/v1" : "")
    ).replace(/\/+$/, "");
    if (baseUrl) {
      const model = env.STUDYOS_AI_MODEL?.trim() || (named === "ollama" ? "llama3.2" : "default");
      out.push({
        id: named,
        label: named === "ollama" ? "Ollama (on this PC)" : "Custom AI endpoint",
        baseUrl,
        key: env.STUDYOS_AI_KEY?.trim() || null,
        keyEnv: null,
        models: { large: model, small: model },
        limits: { rpm: null, rpd: null },
        dataNote: "Runs at an address you set in .env.",
        signup: "",
        local: true,
        configured: true,
      });
    }
  }
  for (const d of CLOUD) {
    const key =
      env[d.keyEnv!]?.trim() || (named === d.id ? env.STUDYOS_AI_KEY?.trim() : "") || null;
    const up = d.id.toUpperCase();
    out.push({
      ...d,
      key,
      baseUrl: (env[`${up}_BASE_URL`]?.trim() || d.baseUrl).replace(/\/+$/, ""),
      models: {
        large: env[`${up}_MODEL`]?.trim() || d.models.large,
        small: env[`${up}_MODEL_SMALL`]?.trim() || env[`${up}_MODEL`]?.trim() || d.models.small,
      },
      configured: !!key,
    });
  }
  return out;
}

/** Providers that can take requests (have a key, or are local). */
export function configuredProviders(env = process.env): ProviderConfig[] {
  return providerList(env).filter((p) => p.configured);
}

/** The first configured provider, or null when no AI is set up. */
export function aiConfig(env = process.env) {
  const p = configuredProviders(env)[0];
  return p
    ? { provider: p.id, label: p.label, baseUrl: p.baseUrl, model: p.models.large, key: p.key }
    : null;
}

// ---- quota tracking (in memory; a restart starts counting again) ----

interface Quota {
  minute: number[];
  day: { date: string; n: number };
  restUntil: number;
  reason: string | null;
}
const quotas = new Map<ProviderId, Quota>();
const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
function quotaOf(id: ProviderId): Quota {
  let q = quotas.get(id);
  if (!q) {
    q = { minute: [], day: { date: utcDay(), n: 0 }, restUntil: 0, reason: null };
    quotas.set(id, q);
  }
  if (q.day.date !== utcDay()) q.day = { date: utcDay(), n: 0 };
  q.minute = q.minute.filter((t) => t > Date.now() - 60_000);
  return q;
}

/** Why a provider cannot take a request right now, or null if it can. */
export function limitedNow(p: ProviderConfig): { until: string; reason: string } | null {
  const q = quotaOf(p.id);
  if (q.restUntil > Date.now())
    return { until: new Date(q.restUntil).toISOString(), reason: q.reason ?? "free limit reached" };
  if (p.limits.rpd !== null && q.day.n >= p.limits.rpd) {
    const tomorrow = new Date(`${utcDay()}T00:00:00Z`).getTime() + 86_400_000;
    return { until: new Date(tomorrow).toISOString(), reason: `${p.limits.rpd} requests today` };
  }
  if (p.limits.rpm !== null && q.minute.length >= p.limits.rpm)
    return {
      until: new Date(q.minute[0]! + 60_000).toISOString(),
      reason: `${p.limits.rpm} requests this minute`,
    };
  return null;
}

export function usageNow(id: ProviderId) {
  const q = quotaOf(id);
  return { thisMinute: q.minute.length, today: q.day.n };
}

/** Test hook: forget all counts, rests and cached answers. */
export function resetQuotas() {
  quotas.clear();
  cache.clear();
}

function rest(id: ProviderId, ms: number, reason: string) {
  const q = quotaOf(id);
  q.restUntil = Math.max(q.restUntil, Date.now() + Math.max(ms, 5_000));
  q.reason = reason;
}

/** Milliseconds from rate-limit headers: "30", "7.66s", "2m59.56s", or an epoch time. */
export function parseReset(v: string | null): number | null {
  if (!v) return null;
  if (/^\d+(\.\d+)?$/.test(v)) {
    const n = Number(v);
    return n > 1e12 ? n - Date.now() : n > 1e9 ? n * 1000 - Date.now() : n * 1000;
  }
  const m = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?(?:(\d+)ms)?$/.exec(v);
  if (!m || !m[0]) return null;
  return ((+(m[1] ?? 0) * 60 + +(m[2] ?? 0)) * 60 + +(m[3] ?? 0)) * 1000 + +(m[4] ?? 0);
}

// ---- cache ----

const cache = new Map<string, { at: number; value: ChatResult }>();
const CACHE_MS = 24 * 3_600_000;
const CACHE_MAX = 200;

// ---- chat ----

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export interface UsageRecord {
  provider: string;
  model: string;
  status: string;
  promptChars: number;
  replyChars: number;
  ms: number;
}

export interface ChatOptions {
  maxTokens?: number;
  /** "small" for short tasks (explain one question), "large" for teaching and documents. */
  tier?: Tier;
  env?: NodeJS.ProcessEnv;
  /** Cloud providers the learner accepted and did not switch off. Local ones are always allowed. */
  allowed?: string[];
  /** Answer identical requests from the cache. Default true. */
  cache?: boolean;
  /** Told about every request that reached a provider, ok or not (sizes only, no text). */
  log?: (r: UsageRecord) => Promise<void> | void;
  /** A photo sent with the last user message (AI-09); only providers that read images get it. */
  image?: { mime: string; data: string };
}

/** Providers whose free model reads images (checked on their model pages). */
export const VISION_PROVIDERS: ProviderId[] = ["gemini"];

export interface ChatResult {
  text: string;
  model: string;
  provider: string;
  providerId: ProviderId;
  cached?: boolean;
}

const at = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

/** One chat completion through the first provider that is allowed and not limited. */
export async function chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
  const tier = opts.tier ?? "large";
  const all = configuredProviders(opts.env);
  if (!all.length)
    throw new HttpError(
      503,
      "ai_off",
      "No AI provider is set up yet. Add a free key in .env (see Setup → AI providers).",
    );
  const usable = all.filter(
    (p) =>
      (p.local || !opts.allowed || opts.allowed.includes(p.id)) &&
      (!opts.image || VISION_PROVIDERS.includes(p.id)),
  );
  if (!usable.length && opts.image)
    throw new HttpError(
      403,
      "ai_no_vision",
      "Sending a photo needs Google Gemini allowed in Setup → AI providers. Or choose “Read it on this PC”, which sends only the text.",
    );
  if (!usable.length)
    throw new HttpError(
      403,
      "ai_notice",
      "Read and accept the note about the AI providers before the first question.",
    );

  const key = createHash("sha256")
    .update(JSON.stringify([tier, messages]))
    .digest("hex");
  if (opts.cache !== false && !opts.image) {
    const hit = cache.get(key);
    if (hit && hit.at > Date.now() - CACHE_MS) return { ...hit.value, cached: true };
  }

  const promptChars = messages.reduce((n, m) => n + m.content.length, 0);
  const failures: string[] = [];
  let allLimited = true;
  let soonest: string | null = null;
  const noteLimit = (until: string) => {
    if (!soonest || until < soonest) soonest = until;
  };
  for (const p of usable) {
    const limited = limitedNow(p);
    if (limited) {
      noteLimit(limited.until);
      failures.push(`${p.label}: resting (${limited.reason})`);
      continue;
    }
    const model = p.models[tier];
    const started = Date.now();
    const record = async (status: string, replyChars = 0) => {
      try {
        await opts.log?.({
          provider: p.id,
          model,
          status,
          promptChars,
          replyChars,
          ms: Date.now() - started,
        });
      } catch {
        // A failed log line never fails the answer.
      }
    };
    const q = quotaOf(p.id);
    q.minute.push(Date.now());
    q.day.n++;
    try {
      const r = await send(p, model, withImage(messages, opts.image), opts.maxTokens ?? 700);
      await record("ok", r.text.length);
      if (opts.cache !== false) {
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
        cache.set(key, { at: Date.now(), value: r });
      }
      return r;
    } catch (e) {
      const code = e instanceof HttpError ? e.code : "ai_error";
      await record(code);
      failures.push(`${p.label}: ${(e as Error).message}`);
      if (code === "ai_limit") noteLimit(new Date(quotaOf(p.id).restUntil).toISOString());
      else allLimited = false;
      // Move on to the next provider; never retry the same one.
    }
  }
  if (allLimited && soonest)
    throw new HttpError(
      429,
      "ai_limit",
      `Every AI provider you allowed is at its free limit. Try again after ${at(soonest)}. Practice, mocks and your plan work as usual.`,
    );
  throw new HttpError(
    502,
    "ai_error",
    `No AI provider answered. ${failures.join(" · ")}`.slice(0, 600),
  );
}

/** The last user message as text plus an image part (OpenAI-compatible format). */
function withImage(messages: ChatMessage[], image?: { mime: string; data: string }): unknown[] {
  if (!image) return messages;
  const i = messages.map((m) => m.role).lastIndexOf("user");
  return messages.map((m, j) =>
    j === i
      ? {
          role: "user",
          content: [
            { type: "text", text: m.content },
            { type: "image_url", image_url: { url: `data:${image.mime};base64,${image.data}` } },
          ],
        }
      : m,
  );
}

async function send(
  p: ProviderConfig,
  model: string,
  messages: unknown[],
  maxTokens: number,
): Promise<ChatResult> {
  let res: Response;
  try {
    res = await fetch(`${p.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(p.key ? { authorization: `Bearer ${p.key}` } : {}),
        ...(p.id === "openrouter" ? { "x-title": "StudyOS" } : {}),
      },
      body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: maxTokens }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new HttpError(502, "ai_unreachable", `could not be reached (${(e as Error).message})`);
  }
  // Groq reports the day's remaining requests; rest before a 429 happens.
  if (res.headers.get("x-ratelimit-remaining-requests") === "0")
    rest(
      p.id,
      parseReset(res.headers.get("x-ratelimit-reset-requests")) ?? 3_600_000,
      "daily free limit used",
    );
  if (res.status === 429) {
    const wait =
      parseReset(res.headers.get("retry-after")) ??
      parseReset(res.headers.get("x-ratelimit-reset")) ??
      parseReset(res.headers.get("x-ratelimit-reset-requests")) ??
      60_000;
    rest(p.id, wait, "free limit reached");
    throw new HttpError(429, "ai_limit", "free limit reached");
  }
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 160);
    if (res.status === 401 || res.status === 403) rest(p.id, 10 * 60_000, "key refused");
    throw new HttpError(502, "ai_error", `answered ${res.status} ${body}`);
  }
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    model?: string;
  };
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) throw new HttpError(502, "ai_empty", "sent an empty answer");
  return { text, model: json.model ?? model, provider: p.label, providerId: p.id };
}

/**
 * Health check for one provider: a tiny request with no learner data
 * ("Reply with OK"). Reports status only. Counts toward its quota like any request.
 */
export async function checkProvider(
  p: ProviderConfig,
): Promise<{ id: ProviderId; ok: boolean; status: string; model: string; ms: number }> {
  const started = Date.now();
  const model = p.models.small;
  const q = quotaOf(p.id);
  q.minute.push(Date.now());
  q.day.n++;
  try {
    const r = await send(p, model, [{ role: "user", content: "Reply with OK." }], 300);
    return { id: p.id, ok: true, status: "working", model: r.model, ms: Date.now() - started };
  } catch (e) {
    return { id: p.id, ok: false, status: (e as Error).message, model, ms: Date.now() - started };
  }
}
