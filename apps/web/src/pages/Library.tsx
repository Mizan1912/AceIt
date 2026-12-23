import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Card, ErrorNote, PageTitle, btnPrimary, btnSecondary } from "../components/ui";
import { api, type SavedLink } from "../lib/api";
import { TelegramInbox } from "../components/TelegramInbox";

export function useTopicOptions() {
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const examId = profile.data?.profile?.examId;
  const syllabus = useQuery({
    queryKey: ["syllabus", examId],
    queryFn: () => api.syllabus(examId!),
    enabled: !!examId,
  });
  return useMemo(
    () =>
      syllabus.data?.subjects.flatMap((s) =>
        s.chapters.flatMap((c) =>
          c.topics.map((t) => ({ id: t.id, label: `${s.name} · ${t.name}` })),
        ),
      ) ?? [],
    [syllabus.data],
  );
}

/** One saved link as a row: title opens the page, then source, notes, topics, tags. */
export function LinkRow({
  link,
  topicLabel,
  onDelete,
}: {
  link: SavedLink;
  topicLabel: (id: string) => string | undefined;
  onDelete?: () => void;
}) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 p-3">
      <div className="min-w-0 flex-1">
        {link.url ? (
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium break-words text-brand underline"
          >
            {link.title}
          </a>
        ) : (
          <p className="font-medium break-words">{link.title}</p>
        )}
        <p className="text-xs text-muted">
          {link.source} · saved {new Date(link.createdAt).toLocaleDateString()}
        </p>
        {link.notes && <p className="mt-1 text-sm whitespace-pre-line">{link.notes}</p>}
        {(link.topicIds.length > 0 || link.tags.length > 0) && (
          <p className="mt-1 flex flex-wrap gap-1 text-xs">
            {link.topicIds.map((t) => (
              <Link
                key={t}
                to="/topic/$id"
                params={{ id: t }}
                className="rounded bg-blue-50 px-1.5 py-0.5 text-brand"
              >
                {topicLabel(t) ?? t}
              </Link>
            ))}
            {link.tags.map((t) => (
              <span key={t} className="rounded border border-line px-1.5 py-0.5 text-muted">
                #{t}
              </span>
            ))}
          </p>
        )}
      </div>
      {onDelete && (
        <button
          type="button"
          className="min-h-11 px-2 text-sm text-muted underline hover:text-bad"
          onClick={() => {
            if (confirm(`Remove "${link.title}" from your library?`)) onDelete();
          }}
        >
          Remove
        </button>
      )}
    </li>
  );
}

/** Library: links you saved from anywhere, Telegram posts included (PRD 8.15). */
export function LibraryPage() {
  const qc = useQueryClient();
  const links = useQuery({ queryKey: ["links"], queryFn: () => api.links() });
  const topicOptions = useTopicOptions();
  const label = (id: string) => topicOptions.find((t) => t.id === id)?.label;
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ url: "", title: "", notes: "", topicId: "", tags: "" });
  const add = useMutation({
    mutationFn: () =>
      api.addLink({
        url: form.url.trim(),
        title: form.title.trim() || undefined,
        notes: form.notes.trim() || null,
        topicIds: form.topicId ? [form.topicId] : [],
        tags: form.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      }),
    onSuccess: async () => {
      setForm({ url: "", title: "", notes: "", topicId: "", tags: "" });
      setAdding(false);
      await qc.invalidateQueries({ queryKey: ["links"] });
    },
  });
  const remove = useMutation({
    mutationFn: api.deleteLink,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["links"] }),
  });

  const all = links.data?.links ?? [];
  const needle = q.trim().toLowerCase();
  const shown = needle
    ? all.filter((l) =>
        [
          l.title,
          l.url ?? "",
          l.notes ?? "",
          l.source,
          ...l.tags,
          ...l.topicIds.map((t) => label(t) ?? ""),
        ]
          .join(" ")
          .toLowerCase()
          .includes(needle),
      )
    : all;
  const isTelegram = /^https?:\/\/(www\.)?(t|telegram)\.me\//i.test(form.url.trim());

  return (
    <div>
      <PageTitle
        title="Library"
        sub="Save useful links (articles, videos, Telegram posts) with notes and the topics they help with. Your PDFs, Word files and photos of notes are under Notes & files."
      />
      <TelegramInbox topics={topicOptions} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label htmlFor="lib-search" className="sr-only">
          Search your links
        </label>
        <input
          id="lib-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search title, notes, topic or #tag"
          className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-surface px-3"
        />
        {!adding && (
          <button className={btnPrimary} onClick={() => setAdding(true)}>
            Save a link
          </button>
        )}
      </div>

      {adding && (
        <Card className="mb-4">
          <form
            className="grid grid-cols-1 gap-3 md:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (form.url.trim()) add.mutate();
            }}
          >
            <div className="min-w-0 md:col-span-2">
              <label htmlFor="lib-url" className="block text-sm font-medium">
                Link
              </label>
              <input
                id="lib-url"
                type="url"
                required
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
                placeholder="https://…"
                className="mt-1 min-h-11 w-full rounded-md border border-line px-3"
              />
              {isTelegram && (
                <p className="mt-1 text-xs text-muted">
                  Telegram post: StudyOS saves the link only. It cannot open or search Telegram.
                </p>
              )}
            </div>
            <div className="min-w-0">
              <label htmlFor="lib-title" className="block text-sm font-medium">
                Title (optional)
              </label>
              <input
                id="lib-title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="mt-1 min-h-11 w-full rounded-md border border-line px-3"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="lib-topic" className="block text-sm font-medium">
                Topic (optional)
              </label>
              <select
                id="lib-topic"
                value={form.topicId}
                onChange={(e) => setForm({ ...form, topicId: e.target.value })}
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2 text-sm"
              >
                <option value="">None</option>
                {topicOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0 md:col-span-2">
              <label htmlFor="lib-notes" className="block text-sm font-medium">
                Notes (optional)
              </label>
              <textarea
                id="lib-notes"
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="mt-1 w-full rounded-md border border-line px-3 py-2"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="lib-tags" className="block text-sm font-medium">
                Tags (optional)
              </label>
              <input
                id="lib-tags"
                value={form.tags}
                onChange={(e) => setForm({ ...form, tags: e.target.value })}
                placeholder="formulas, revision"
                className="mt-1 min-h-11 w-full rounded-md border border-line px-3"
              />
            </div>
            <div className="flex items-end gap-2">
              <button className={btnPrimary} disabled={add.isPending || !form.url.trim()}>
                {add.isPending ? "Saving…" : "Save link"}
              </button>
              <button
                type="button"
                className={btnSecondary}
                onClick={() => {
                  setAdding(false);
                  add.reset();
                }}
              >
                Cancel
              </button>
            </div>
            {add.error && (
              <div className="md:col-span-2">
                <ErrorNote error={add.error} />
              </div>
            )}
          </form>
        </Card>
      )}

      <Card className="p-0">
        {links.error && <ErrorNote error={links.error} />}
        {shown.length === 0 ? (
          <p className="p-4 text-sm text-muted">
            {all.length === 0
              ? "No links saved yet. Save a page, video or Telegram post you want to come back to."
              : `No link matches "${q}".`}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((l) => (
              <LinkRow
                key={l.id}
                link={l}
                topicLabel={label}
                onDelete={() => remove.mutate(l.id)}
              />
            ))}
          </ul>
        )}
      </Card>
      {all.length > 0 && (
        <p className="mt-2 text-xs text-muted">
          {shown.length} of {all.length} links. Saved on this computer and included in your backup.
        </p>
      )}
    </div>
  );
}
