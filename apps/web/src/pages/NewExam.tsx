import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Card, ErrorNote, PageTitle, btnPrimary, btnSecondary } from "../components/ui";
import { api, type CreateExamBody, type DiscoverDto } from "../lib/api";

const input = "mt-1 w-full rounded-md border border-line px-3 py-2";
const label = "block text-sm font-medium";

/** Subject names from the outline: the lines that are not "- chapter" lines. */
const subjectsOf = (outline: string) =>
  outline
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^[-*•]/.test(l))
    .map((l) => l.replace(/:$/, ""));

type Section = { subject: string; questionCount: string; marks: string; negative: string };

export function NewExamPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [site, setSite] = useState("");
  const [found, setFound] = useState<DiscoverDto | null>(null);
  const [form, setForm] = useState<Omit<CreateExamBody, "pattern" | "year"> & { year: string }>({
    id: "",
    shortName: "",
    name: "",
    authority: { name: "", url: "" },
    officialDomains: [],
    year: String(new Date().getFullYear() + 1),
    outline: "",
  });
  const [withPattern, setWithPattern] = useState(false);
  const [duration, setDuration] = useState("180");
  const [sections, setSections] = useState<Record<string, Section>>({});

  const discover = useMutation({
    mutationFn: () => api.discoverExam(name.trim(), site.trim() || undefined),
    onSuccess: (d) => {
      setFound(d);
      setForm((f) => ({ ...f, ...d.suggested, year: f.year, outline: f.outline }));
    },
  });
  const outline = useMutation({
    mutationFn: (doc: { url: string; text: string }) => api.outlineFrom(doc.url),
    onSuccess: (r, doc) =>
      setForm((f) => ({
        ...f,
        outline: r.outline,
        outlineSource: { title: doc.text, url: doc.url },
      })),
  });
  const subjects = subjectsOf(form.outline);
  const sectionOf = (s: string): Section =>
    sections[s] ?? { subject: s, questionCount: "", marks: "1", negative: "0" };
  const create = useMutation({
    mutationFn: () =>
      api.createExam({
        ...form,
        year: Number(form.year),
        pattern: withPattern
          ? {
              durationMinutes: Number(duration),
              sections: subjects
                .map(sectionOf)
                .filter((s) => Number(s.questionCount) > 0)
                .map((s) => ({
                  subject: s.subject,
                  questionCount: Number(s.questionCount),
                  marksPerCorrect: Number(s.marks),
                  negativePerWrong: Number(s.negative),
                })),
            }
          : undefined,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["exams"] }),
  });
  const switchTo = useMutation({
    mutationFn: async (examId: string) => {
      const p = (await api.profile()).profile;
      return api.saveProfile({
        displayName: p?.displayName ?? "Me",
        examId,
        targetYear: Number(form.year) || null,
      });
    },
    onSuccess: async () => {
      await qc.invalidateQueries();
      void navigate({ to: "/syllabus" });
    },
  });

  if (create.data) {
    const r = create.data;
    return (
      <div className="mx-auto max-w-xl">
        <PageTitle title={`${form.shortName} added`} />
        <Card>
          <p className="text-sm">
            {r.subjects} subjects, {r.chapters} chapters and {r.topics} topics are in.{" "}
            {r.patternAnnounced
              ? "The paper pattern is set, so full mocks follow it."
              : "No paper pattern yet, so practice works but full mocks wait until you add one."}
          </p>
          <p className="mt-2 text-sm text-muted">
            The question finder now looks only at this exam's topics. Run it from Content to collect
            past papers from {form.officialDomains.join(", ") || "the official site"}.
          </p>
          {switchTo.error && <ErrorNote error={switchTo.error} />}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              className={btnPrimary}
              disabled={switchTo.isPending}
              onClick={() => switchTo.mutate(r.id)}
            >
              Switch to {form.shortName}
            </button>
            <Link to="/" className={btnSecondary}>
              Stay on my current exam
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle
        title="Add an exam"
        sub="Find the official site, check the syllabus, and StudyOS sets up topics, practice and the question finder for it."
      />

      <Card className="mb-4">
        <h2 className="mb-3 font-semibold">1. Find it</h2>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            discover.mutate();
          }}
        >
          <div>
            <label htmlFor="ne-name" className={label}>
              Exam name
            </label>
            <input
              id="ne-name"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={input}
            />
            <p className="mt-1 text-xs text-muted">For example: JEE Main, NEET UG, AFCAT.</p>
          </div>
          <div>
            <label htmlFor="ne-site" className={label}>
              Official website (optional)
            </label>
            <input
              id="ne-site"
              type="url"
              value={site}
              onChange={(e) => setSite(e.target.value)}
              className={input}
            />
            <p className="mt-1 text-xs text-muted">
              Leave empty to search for it. Format: https://…
            </p>
          </div>
          {discover.error && <ErrorNote error={discover.error} />}
          <button className={btnPrimary} disabled={discover.isPending || name.trim().length < 2}>
            {discover.isPending ? "Searching…" : "Find the official site"}
          </button>
        </form>
        {found && (
          <div className="mt-4 border-t border-line pt-3 text-sm">
            {found.notes.map((n) => (
              <p key={n} className="text-warn">
                {n}
              </p>
            ))}
            <p>
              Official site:{" "}
              {found.suggested.officialDomains.length
                ? found.suggested.officialDomains.join(", ")
                : "not found"}
            </p>
            {found.documents.length > 0 && (
              <>
                <p className="mt-2 font-medium">Documents that may hold the syllabus or pattern</p>
                <ul className="mt-1 divide-y divide-line rounded-md border border-line">
                  {found.documents.map((d) => (
                    <li key={d.url} className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <span className="w-24 shrink-0 text-xs text-muted">{d.kind}</span>
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noreferrer"
                        className="min-w-0 flex-1 truncate underline"
                      >
                        {d.text}
                      </a>
                      <button
                        type="button"
                        className="min-h-11 rounded-md border border-line px-3 text-xs hover:border-brand"
                        disabled={outline.isPending}
                        onClick={() => outline.mutate(d)}
                      >
                        Read its syllabus
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {outline.isPending && <p className="mt-2 text-muted">Reading the document…</p>}
            {outline.error && <ErrorNote error={outline.error} />}
            {outline.data && (
              <p className="mt-2 text-muted">
                Found {outline.data.found} subject{outline.data.found === 1 ? "" : "s"}. Check the
                outline below; documents differ, so fix what it got wrong.
              </p>
            )}
          </div>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold">2. Check the details</h2>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ne-short" className={label}>
                Short name
              </label>
              <input
                id="ne-short"
                required
                value={form.shortName}
                onChange={(e) => setForm({ ...form, shortName: e.target.value })}
                className={input}
              />
            </div>
            <div>
              <label htmlFor="ne-id" className={label}>
                Exam id
              </label>
              <input
                id="ne-id"
                required
                pattern="[a-z0-9][a-z0-9\-]{1,39}"
                value={form.id}
                onChange={(e) => setForm({ ...form, id: e.target.value.toLowerCase() })}
                className={input}
              />
              <p className="mt-1 text-xs text-muted">Lowercase letters, digits and dashes.</p>
            </div>
          </div>
          <div>
            <label htmlFor="ne-full" className={label}>
              Full name
            </label>
            <input
              id="ne-full"
              required
              minLength={3}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className={input}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ne-auth" className={label}>
                Conducted by
              </label>
              <input
                id="ne-auth"
                required
                value={form.authority.name}
                onChange={(e) =>
                  setForm({ ...form, authority: { ...form.authority, name: e.target.value } })
                }
                className={input}
              />
            </div>
            <div>
              <label htmlFor="ne-url" className={label}>
                Their website
              </label>
              <input
                id="ne-url"
                required
                type="url"
                value={form.authority.url}
                onChange={(e) => {
                  const url = e.target.value;
                  let host = "";
                  try {
                    host = new URL(url).hostname;
                  } catch {
                    /* still typing */
                  }
                  setForm({
                    ...form,
                    authority: { ...form.authority, url },
                    officialDomains: host ? [host] : form.officialDomains,
                  });
                }}
                className={input}
              />
            </div>
          </div>
          <div className="max-w-40">
            <label htmlFor="ne-year" className={label}>
              Exam year
            </label>
            <input
              id="ne-year"
              required
              inputMode="numeric"
              pattern="20[0-9]{2}"
              value={form.year}
              onChange={(e) => setForm({ ...form, year: e.target.value })}
              className={input}
            />
          </div>
          <div>
            <label htmlFor="ne-outline" className={label}>
              Syllabus outline
            </label>
            <textarea
              id="ne-outline"
              required
              rows={12}
              value={form.outline}
              onChange={(e) => setForm({ ...form, outline: e.target.value })}
              className={`${input} font-mono text-sm`}
            />
            <p className="mt-1 text-xs text-muted">
              One subject per line, then its chapters as "- Chapter". Add topics after a colon: "-
              Mechanics: Laws of motion; Work and energy".
            </p>
          </div>

          <fieldset className="min-w-0 rounded-md border border-line p-3">
            <legend className="px-1 text-sm font-medium">Paper pattern</legend>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={withPattern}
                onChange={(e) => setWithPattern(e.target.checked)}
              />
              I know the pattern (from the official notification)
            </label>
            {!withPattern && (
              <p className="text-xs text-muted">
                Leave it off if it is not announced yet. Practice works now; full mocks start once a
                pattern is added. StudyOS never copies last year's pattern forward.
              </p>
            )}
            {withPattern && (
              <div className="mt-2 space-y-3">
                <div className="max-w-40">
                  <label htmlFor="ne-dur" className={label}>
                    Duration (minutes)
                  </label>
                  <input
                    id="ne-dur"
                    inputMode="numeric"
                    required
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    className={input}
                  />
                </div>
                {subjects.length === 0 ? (
                  <p className="text-xs text-muted">
                    Write the outline first; sections follow its subjects.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="text-left text-xs text-muted">
                        <tr>
                          <th className="py-1 pr-2 font-medium">Subject</th>
                          <th className="py-1 pr-2 font-medium">Questions</th>
                          <th className="py-1 pr-2 font-medium">Marks right</th>
                          <th className="py-1 font-medium">Minus wrong</th>
                        </tr>
                      </thead>
                      <tbody>
                        {subjects.map((s) => {
                          const sec = sectionOf(s);
                          const set = (k: keyof Section, v: string) =>
                            setSections({ ...sections, [s]: { ...sec, [k]: v } });
                          return (
                            <tr key={s} className="border-t border-line">
                              <td className="py-1 pr-2">{s}</td>
                              {(["questionCount", "marks", "negative"] as const).map((k) => (
                                <td key={k} className="py-1 pr-2">
                                  <input
                                    aria-label={`${s} ${k === "questionCount" ? "questions" : k === "marks" ? "marks per right answer" : "marks taken per wrong answer"}`}
                                    inputMode="decimal"
                                    value={sec[k]}
                                    onChange={(e) => set(k, e.target.value)}
                                    className="min-h-11 w-20 rounded-md border border-line px-2"
                                  />
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <p className="mt-1 text-xs text-muted">
                      Subjects left at 0 questions are not in the paper.
                    </p>
                  </div>
                )}
              </div>
            )}
          </fieldset>

          {create.error && <ErrorNote error={create.error} />}
          <button className={btnPrimary} disabled={create.isPending}>
            {create.isPending ? "Adding…" : "Add this exam"}
          </button>
        </form>
      </Card>
    </div>
  );
}
