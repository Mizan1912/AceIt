/**
 * Tools → Chapter groups: how syllabus chapters roll up into the groups Exam
 * intelligence ranks (Calculus, Electrostatics…). Move a chapter to another
 * group, rename a group or start a new one. Saving keeps your version; "Use
 * the app's groups" goes back to the default. The syllabus never changes.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api, type UnitGroup, type UnitMapDto } from "../lib/api";
import { Card, ErrorNote, Loading, PageTitle, btnPrimary, btnSecondary } from "../components/ui";

type Draft = { subjectId: string; units: UnitGroup[] }[];
const NEW = "__new__";

export function ChapterGroupsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["units"], queryFn: api.units });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (q.data && !draft) setDraft(structuredClone(q.data.subjects));
  }, [q.data, draft]);
  const done = () => {
    setSaved(true);
    setDraft(null);
    void qc.invalidateQueries({ queryKey: ["units"] });
    void qc.invalidateQueries({ queryKey: ["intel-summary"] });
  };
  const save = useMutation({
    mutationFn: (d: Draft) =>
      api.saveUnits(
        Object.fromEntries(
          d.map((s) => [
            s.subjectId,
            s.units
              .filter((u) => u.chapters.length > 0)
              .map((u) => ({
                id: u.id,
                name: u.name.trim() || "Unnamed group",
                also: u.also,
                chapters: u.chapters.map((c) => c.id),
              })),
          ]),
        ),
      ),
    onSuccess: done,
  });
  const reset = useMutation({ mutationFn: api.resetUnits, onSuccess: done });
  if (q.isLoading || !draft) return <Loading />;
  if (q.error) return <ErrorNote error={q.error} />;
  const data = q.data as UnitMapDto;

  const update = (si: number, f: (units: UnitGroup[]) => UnitGroup[]) => {
    setSaved(false);
    setDraft(draft.map((s, i) => (i === si ? { ...s, units: f(s.units) } : s)));
  };
  const move = (si: number, chapterId: string, to: string) =>
    update(si, (units) => {
      const ch = units.flatMap((u) => u.chapters).find((c) => c.id === chapterId)!;
      let list = units.map((u) => ({
        ...u,
        chapters: u.chapters.filter((c) => c.id !== chapterId),
      }));
      if (to === NEW) list = [...list, { id: `own-${Date.now()}`, name: ch.name, chapters: [ch] }];
      else list = list.map((u) => (u.id === to ? { ...u, chapters: [...u.chapters, ch] } : u));
      return list.filter((u) => u.chapters.length > 0);
    });

  return (
    <div>
      <PageTitle
        title="Chapter groups"
        sub="How syllabus chapters are grouped on Exam intelligence. Your changes only regroup them; the syllabus and every count stay the same."
      />
      <p className="mb-4 text-sm text-muted">
        {data.custom ? "You are using your own groups." : "You are using the app's groups."}{" "}
        <Link to="/intel" className="text-brand underline">
          Back to Exam intelligence
        </Link>
      </p>
      {save.error && <ErrorNote error={save.error} />}
      {draft.map((s, si) => (
        <Card key={s.subjectId} className="mb-4">
          <h2 className="font-semibold capitalize">{s.subjectId.replace(/-/g, " ")}</h2>
          <div className="mt-3 space-y-4">
            {s.units.map((u, ui) => (
              <div key={u.id} className="rounded-md border border-line p-3">
                <label className="block text-sm font-medium" htmlFor={`g-${u.id}`}>
                  Group name
                </label>
                <input
                  id={`g-${u.id}`}
                  className="mt-1 min-h-11 w-full rounded-md border border-line px-3 text-base sm:max-w-sm"
                  value={u.name}
                  maxLength={60}
                  onChange={(e) =>
                    update(si, (units) =>
                      units.map((x, i) => (i === ui ? { ...x, name: e.target.value } : x)),
                    )
                  }
                />
                <ul className="mt-3 space-y-2">
                  {u.chapters.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-2">
                      <span className="min-w-[12rem] flex-1 text-sm">{c.name}</span>
                      <label className="sr-only" htmlFor={`m-${c.id}`}>
                        Group for {c.name}
                      </label>
                      <select
                        id={`m-${c.id}`}
                        className="min-h-11 rounded-md border border-line px-2 text-sm"
                        value={u.id}
                        onChange={(e) => move(si, c.id, e.target.value)}
                      >
                        {s.units.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name || "Unnamed group"}
                          </option>
                        ))}
                        <option value={NEW}>A new group of its own</option>
                      </select>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      ))}
      <div className="sticky bottom-24 flex flex-wrap gap-2 lg:bottom-4">
        <button className={btnPrimary} disabled={save.isPending} onClick={() => save.mutate(draft)}>
          {save.isPending ? "Saving…" : "Save my groups"}
        </button>
        {data.custom && (
          <button
            className={btnSecondary}
            disabled={reset.isPending}
            onClick={() => reset.mutate()}
          >
            Use the app's groups
          </button>
        )}
        {saved && (
          <span className="self-center text-sm" role="status">
            Saved. Exam intelligence now uses these groups.
          </span>
        )}
      </div>
    </div>
  );
}
