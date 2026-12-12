import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Card, ErrorNote, Loading, PageTitle, btnSecondary } from "../components/ui";
import { api } from "../lib/api";

const FILTERS = ["All", "India", "Maritime"] as const;
const READ_KEY = "studyos.news.read";

/** Current affairs for General Knowledge (RAD-09), newest first, grouped by day. */
export function NewsPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [read, setRead] = useState<Set<string>>(
    () => new Set(JSON.parse(localStorage.getItem(READ_KEY) ?? "[]") as string[]),
  );
  const q = useQuery({
    queryKey: ["current-affairs"],
    queryFn: () => api.currentAffairs(),
    refetchInterval: (s) => (s.state.data?.refreshing ? 5000 : false),
  });
  const refresh = useMutation({
    mutationFn: api.refreshCurrentAffairs,
    onSuccess: () =>
      setTimeout(() => void qc.invalidateQueries({ queryKey: ["current-affairs"] }), 1500),
  });
  const markRead = (id: string) => {
    const next = new Set(read).add(id);
    setRead(next);
    localStorage.setItem(READ_KEY, JSON.stringify([...next].slice(-2000)));
  };
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorNote error={q.error} />;
  const d = q.data!;
  const items = d.items.filter((x) => filter === "All" || x.tags.includes(filter));
  const days = [...new Set(items.map((x) => x.day))];
  return (
    <div>
      <PageTitle
        title="Current affairs"
        sub="World news for the General Knowledge section, last 7 days. India and sea-related items are tagged, since they come up most in IMU-CET."
      />
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={`min-h-11 rounded-md border px-3 text-sm ${filter === f ? "border-brand bg-blue-50 font-medium text-brand" : "border-line"}`}
            >
              {f}
              {f !== "All" && ` (${d.items.filter((x) => x.tags.includes(f)).length})`}
            </button>
          ))}
          <button
            className={`${btnSecondary} ml-auto`}
            disabled={refresh.isPending || d.refreshing}
            onClick={() => refresh.mutate()}
          >
            {d.refreshing ? "Reading the news…" : "Check for new items"}
          </button>
        </div>
        <p className="mt-2 text-xs text-muted">
          From{" "}
          <a href={d.source.url} target="_blank" rel="noreferrer" className="underline">
            {d.source.label}
          </a>{" "}
          ({d.source.licence}), read once a day while StudyOS runs
          {d.lastFetchedAt
            ? `, last on ${new Date(d.lastFetchedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`
            : ""}
          . These are short summaries written by Wikipedia volunteers: check the linked sources
          before you rely on a detail. Government news sites refuse automated readers, so they are
          not used.
        </p>
        {refresh.error && <ErrorNote error={refresh.error} />}
      </Card>
      {!items.length ? (
        <Card>
          <p className="text-sm text-muted">
            {d.items.length
              ? `No ${filter} items in the last 7 days.`
              : "Nothing read yet. Tap “Check for new items”; it takes about 10 seconds."}
          </p>
        </Card>
      ) : (
        days.map((day) => (
          <Card key={day} className="mb-3">
            <h2 className="font-semibold">
              {new Date(`${day}T00:00:00`).toLocaleDateString("en-IN", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </h2>
            <ul className="mt-2 divide-y divide-line">
              {items
                .filter((x) => x.day === day)
                .map((x) => (
                  <li key={x.id} className={`py-2 text-sm ${read.has(x.id) ? "text-muted" : ""}`}>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      <span>{x.category}</span>
                      {x.story && <span>· {x.story}</span>}
                      {x.tags.map((t) => (
                        <span key={t} className="rounded border border-line px-1.5 text-ink">
                          {t}
                        </span>
                      ))}
                    </div>
                    <p className="mt-0.5">{x.text}</p>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <a
                        href={x.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center text-brand underline"
                      >
                        Source page
                      </a>
                      {!read.has(x.id) && (
                        <button className="min-h-11 underline" onClick={() => markRead(x.id)}>
                          Mark as read
                        </button>
                      )}
                    </div>
                  </li>
                ))}
            </ul>
          </Card>
        ))
      )}
    </div>
  );
}
