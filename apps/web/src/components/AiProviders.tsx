import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type AiProvider } from "../lib/api";
import { Card } from "./ui";

const SHORT: Record<string, string> = { groq: "Groq", openrouter: "OpenRouter", gemini: "Gemini" };

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

function stateOf(p: AiProvider): { text: string; tone: string } {
  if (!p.configured) return { text: "No key yet", tone: "text-muted" };
  if (p.off) return { text: "Switched off by you", tone: "text-muted" };
  if (!p.accepted) return { text: "Waiting for you to read its note", tone: "text-warn" };
  if (p.limited)
    return {
      text: `Resting until ${time(p.limited.until)} (${p.limited.reason})`,
      tone: "text-warn",
    };
  return { text: "Ready", tone: "text-ok" };
}

/** Which AI providers are set up, accepted, switched off or resting right now (PRD 11.2, 11.3). */
export function AiProvidersCard() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["ai-providers"],
    queryFn: api.aiProviders,
    refetchInterval: 30_000,
  });
  const set = useMutation({
    mutationFn: api.setPreferences,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ai-providers"] });
      void qc.invalidateQueries({ queryKey: ["ai-status"] });
    },
  });
  const check = useMutation({
    mutationFn: api.aiCheck,
    onSettled: () => void qc.invalidateQueries({ queryKey: ["ai-providers"] }),
  });
  const checked = new Map((check.data?.results ?? []).map((r) => [r.id, r]));
  if (!q.data) return null;
  const cloud = q.data.providers.filter((p) => !p.local);
  const local = q.data.providers.filter((p) => p.local);
  return (
    <Card className="mt-4">
      <h2 className="font-semibold">AI providers</h2>
      <p className="mt-1 text-sm text-muted">
        The AI tutor, answer explanations and Notes & files use these free services in this order. When
        one reaches its free limit, StudyOS moves to the next one you allowed. Keys go in the .env
        file on this PC and never reach the browser.
      </p>
      <ol className="mt-3 divide-y divide-line">
        {[...local, ...cloud].map((p, i) => {
          const s = stateOf(p);
          return (
            <li key={p.id} className="py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">
                  {i + 1}. {p.label}
                </span>
                <span className={`text-sm ${s.tone}`}>{s.text}</span>
              </div>
              <p className="mt-1 text-xs text-muted">
                Models: {p.models.large}
                {p.models.small !== p.models.large ? ` (short tasks: ${p.models.small})` : ""}
                {p.limits.rpd !== null
                  ? ` · free limit ${p.limits.rpm}/min, ${p.limits.rpd}/day · used today ${p.used.today}`
                  : p.local
                    ? ""
                    : ` · limits set per account by the provider · used today ${p.used.today}`}
              </p>
              {!p.local && <p className="mt-1 text-xs text-muted">{p.dataNote}</p>}
              {checked.has(p.id) && (
                <p className={`mt-1 text-xs ${checked.get(p.id)!.ok ? "text-ok" : "text-bad"}`}>
                  Test:{" "}
                  {checked.get(p.id)!.ok
                    ? `working (${checked.get(p.id)!.ms} ms)`
                    : checked.get(p.id)!.status}
                </p>
              )}
              {!p.configured && p.keyEnv && (
                <p className="mt-1 text-xs">
                  Add <code className="rounded bg-canvas px-1">{p.keyEnv}=…</code> to D:\AceIt\.env,
                  then restart StudyOS.
                </p>
              )}
              {p.configured && !p.local && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {!p.accepted ? (
                    <button
                      className="min-h-11 rounded-md border border-brand px-3 text-sm text-brand"
                      disabled={set.isPending}
                      onClick={() =>
                        set.mutate({
                          aiProviders: { [p.id]: { acceptedAt: new Date().toISOString() } },
                        })
                      }
                    >
                      I've read this, allow {SHORT[p.id] ?? p.label}
                    </button>
                  ) : (
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="h-5 w-5"
                        checked={!p.off}
                        disabled={set.isPending}
                        onChange={(e) =>
                          set.mutate({
                            aiProviders: {
                              [p.id]: {
                                acceptedAt: new Date().toISOString(),
                                off: !e.target.checked,
                              },
                            },
                          })
                        }
                      />
                      Use {SHORT[p.id] ?? p.label}
                    </label>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {q.data.providers.some((p) => p.configured) && (
        <button
          className="mb-2 min-h-11 rounded-md border border-line px-3 text-sm hover:border-brand"
          disabled={check.isPending}
          onClick={() => check.mutate()}
        >
          {check.isPending ? "Testing…" : "Test the providers"}
        </button>
      )}
      <p className="text-xs text-muted">
        The test sends each provider only "Reply with OK". If every provider is resting, practice,
        mocks, your plan and PDF search keep working as usual.
      </p>
    </Card>
  );
}
