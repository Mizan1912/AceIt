import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorNote, btnSecondary } from "../components/ui";
import { api, type RadarKind } from "../lib/api";

const KIND: Record<RadarKind, { label: string; tone: string }> = {
  date: { label: "Date", tone: "bg-red-50 text-bad" },
  notice: { label: "Notice", tone: "bg-amber-50 text-warn" },
  paper: { label: "Paper", tone: "bg-green-50 text-ok" },
  syllabus: { label: "Syllabus", tone: "bg-blue-50 text-brand" },
  other: { label: "Link", tone: "bg-canvas text-muted" },
};

const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

/** Exam Radar on Today: new notices, dates and papers on the official pages. */
export function RadarCard() {
  const qc = useQueryClient();
  const radar = useQuery({
    queryKey: ["radar"],
    queryFn: api.radar,
    refetchInterval: (q) => (q.state.data?.checking ? 5000 : false),
  });
  const [imported, setImported] = useState<string[]>([]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["radar"] });
  const check = useMutation({ mutationFn: api.radarCheck, onSuccess: refresh });
  const seen = useMutation({ mutationFn: api.radarSeen, onSuccess: refresh });
  const importIt = useMutation({
    mutationFn: (l: { url: string; text: string }) => api.content.importLink(l.url, l.text),
    onSuccess: (_r, l) => setImported((x) => [...x, l.url]),
  });

  if (radar.error) return <ErrorNote error={radar.error} />;
  const r = radar.data;
  if (!r) return null;
  const unread = r.changes.filter((c) => c.unread);
  const shown = (unread.length ? unread : r.changes).slice(0, 3);

  return (
    <section
      aria-labelledby="radar-heading"
      className="mb-6 rounded-lg border border-line bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <h2 id="radar-heading" className="font-semibold">
            Exam Radar
            {r.unread > 0 && (
              <span className="ml-2 rounded-full bg-bad px-2 py-0.5 text-xs font-medium text-white">
                {r.unread} new
              </span>
            )}
          </h2>
          <p className="text-xs text-muted">
            Watching {r.watchingPages} official page{r.watchingPages === 1 ? "" : "s"} every 12
            hours
            {r.lastCheckedAt && ` · last checked ${ago(r.lastCheckedAt)}`}
          </p>
        </div>
        <div className="flex gap-2">
          {unread.length > 0 && (
            <button
              className={`${btnSecondary} min-h-11`}
              disabled={seen.isPending}
              onClick={() => seen.mutate(unread.map((c) => c.id))}
            >
              Mark all read
            </button>
          )}
          <button
            className={`${btnSecondary} min-h-11`}
            disabled={r.checking || check.isPending}
            onClick={() => check.mutate()}
          >
            {r.checking ? "Checking…" : "Check now"}
          </button>
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted">
          No changes on the official pages since they were first checked. New notices, dates and
          papers will show here.
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((c) => (
            <li key={c.id} className="px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <a
                  href={c.page.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-brand underline"
                >
                  {c.page.title}
                </a>
                <span className="text-xs text-muted">
                  {c.unread ? "New · " : ""}
                  {ago(c.detectedAt)}
                </span>
              </div>
              <p className="text-xs text-muted">{c.summary}</p>
              {c.links.length > 0 && (
                <ul className="mt-2 space-y-1.5">
                  {c.links.slice(0, 5).map((l) => (
                    <li key={l.url} className="flex flex-wrap items-center gap-2 text-sm">
                      <span
                        className={`w-16 shrink-0 rounded px-1.5 py-0.5 text-center text-xs font-medium ${KIND[l.kind].tone}`}
                      >
                        {KIND[l.kind].label}
                      </span>
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noreferrer"
                        className="min-w-0 flex-1 truncate underline"
                      >
                        {l.text || l.url}
                      </a>
                      {l.kind === "paper" && (
                        <button
                          className="min-h-9 rounded-md border border-line px-2 text-xs hover:border-brand"
                          disabled={importIt.isPending || imported.includes(l.url)}
                          onClick={() => importIt.mutate(l)}
                        >
                          {imported.includes(l.url)
                            ? "Added to review queue"
                            : "Read its questions"}
                        </button>
                      )}
                    </li>
                  ))}
                  {c.links.length > 5 && (
                    <li className="text-xs text-muted">and {c.links.length - 5} more links</li>
                  )}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      {(check.error || importIt.error) && (
        <div className="px-4 pb-3">
          <ErrorNote error={check.error ?? importIt.error} />
        </div>
      )}
    </section>
  );
}
