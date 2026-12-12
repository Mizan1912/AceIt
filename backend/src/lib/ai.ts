/**
 * Optional AI. Off unless backend/.env names a provider; nothing else in
 * StudyOS needs it. Any OpenAI-compatible chat endpoint works, so free tiers
 * (Google Gemini, Groq, OpenRouter's ":free" models) and a local Ollama all do:
 *
 *   STUDYOS_AI_PROVIDER=gemini | groq | openrouter | ollama | custom
 *   STUDYOS_AI_KEY=...            (not needed for ollama)
 *   STUDYOS_AI_MODEL=...          (optional; each provider has a default)
 *   STUDYOS_AI_BASE_URL=...       (only for custom)
 *
 * Everything an AI writes is shown labelled "AI" in the app and never stored
 * as a fact, an answer key or a past-year question.
 */
import { HttpError } from "./http";

const PRESETS: Record<string, { baseUrl: string; model: string; label: string }> = {
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
    label: "Google Gemini (free tier)",
  },
  groq: {
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
    label: "Groq (free tier)",
  },
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    model: "meta-llama/llama-3.3-70b-instruct:free",
    label: "OpenRouter (free model)",
  },
  ollama: { baseUrl: "http://localhost:11434/v1", model: "llama3.2", label: "Ollama (on this PC)" },
};

export interface AiConfig {
  provider: string;
  label: string;
  baseUrl: string;
  model: string;
  key: string | null;
}

export function aiConfig(env = process.env): AiConfig | null {
  const provider = env.STUDYOS_AI_PROVIDER?.trim().toLowerCase();
  if (!provider || provider === "off") return null;
  const preset = PRESETS[provider];
  const baseUrl = (env.STUDYOS_AI_BASE_URL || preset?.baseUrl || "").replace(/\/+$/, "");
  if (!baseUrl) return null;
  const key = env.STUDYOS_AI_KEY?.trim() || null;
  if (!key && provider !== "ollama" && provider !== "custom") return null;
  return {
    provider,
    label: preset?.label ?? "Custom AI endpoint",
    baseUrl,
    model: env.STUDYOS_AI_MODEL?.trim() || preset?.model || "default",
    key,
  };
}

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
  env?: NodeJS.ProcessEnv;
  /** Told about every request that reached a provider, ok or not (sizes only, no text). */
  log?: (r: UsageRecord) => Promise<void> | void;
}

/** One chat completion. Throws HttpError with a plain message on any failure. */
export async function chat(
  messages: ChatMessage[],
  opts: ChatOptions = {},
): Promise<{ text: string; model: string; provider: string }> {
  const cfg = aiConfig(opts.env);
  if (!cfg) throw new HttpError(503, "ai_off", "AI is off. Everything else works without it.");
  const started = Date.now();
  const promptChars = messages.reduce((n, m) => n + m.content.length, 0);
  const record = async (status: string, replyChars = 0) => {
    try {
      await opts.log?.({
        provider: cfg.provider,
        model: cfg.model,
        status,
        promptChars,
        replyChars,
        ms: Date.now() - started,
      });
    } catch {
      // A failed log line never fails the answer.
    }
  };
  try {
    const r = await send(cfg, messages, opts.maxTokens ?? 700);
    await record("ok", r.text.length);
    return r;
  } catch (e) {
    await record(e instanceof HttpError ? e.code : "ai_error");
    throw e;
  }
}

async function send(
  cfg: AiConfig,
  messages: ChatMessage[],
  maxTokens: number,
): Promise<{ text: string; model: string; provider: string }> {
  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(cfg.key ? { authorization: `Bearer ${cfg.key}` } : {}),
      },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: 0.2,
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw new HttpError(
      502,
      "ai_unreachable",
      `Could not reach ${cfg.label}: ${(e as Error).message}`,
    );
  }
  if (res.status === 429)
    throw new HttpError(
      429,
      "ai_limit",
      `${cfg.label} says the free limit is used up for now. Try again later.`,
    );
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 200);
    throw new HttpError(502, "ai_error", `${cfg.label} answered ${res.status}. ${body}`);
  }
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    model?: string;
  };
  const text = json.choices?.[0]?.message?.content?.trim();
  if (!text) throw new HttpError(502, "ai_empty", `${cfg.label} sent an empty answer.`);
  return { text, model: json.model ?? cfg.model, provider: cfg.label };
}
