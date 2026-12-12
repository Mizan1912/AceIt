import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { TOPIC_STATUS_LABELS, type SyllabusDto, type TopicNodeDto } from "@studyos/shared";
import { ErrorNote, Loading, PageTitle, Pill, SourceLine } from "../components/ui";
import { api } from "../lib/api";

type Subject = SyllabusDto["subjects"][number];
type Chapter = Subject["chapters"][number];

/** General Knowledge is asked in the exam but is not in the published syllabus list. */
const isOutside = (s: Subject) =>
  /not in the official/i.test(s.name) || s.id === "general-knowledge";
const cleanName = (name: string) => name.replace(/\s*\(.*\)\s*$/, "");

const done = (t: TopicNodeDto) => t.status === "mastered";

function progressOf(topics: TopicNodeDto[]) {
  return {
    total: topics.length,
    mastered: topics.filter(done).length,
    questions: topics.reduce((n, t) => n + t.questionCount, 0),
    mistakes: topics.reduce((n, t) => n + t.openMistakes, 0),
  };
}

function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max ? Math.round((value / max) * 100) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      className="h-1.5 w-full overflow-hidden rounded-full bg-line"
    >
      <div className="h-full rounded-full bg-ok" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function SyllabusPage() {
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const examId = profile.data?.profile?.examId;
  const exam = useQuery({
    queryKey: ["exam", examId],
    queryFn: () => api.exam(examId!),
    enabled: !!examId,
  });
  const [year, setYear] = useState<number | undefined>();
  const syl = useQuery({
    queryKey: ["syllabus", examId, year],
    queryFn: () => api.syllabus(examId!, year),
    enabled: !!examId,
  });
  const [subjectId, setSubjectId] = useState<string | null>(null);

  if (syl.error) return <ErrorNote error={syl.error} />;
  if (!syl.data || !exam.data) return <Loading />;
  const s = syl.data;
  const subject = s.subjects.find((x) => x.id === subjectId) ?? s.subjects[0];
  const overall = progressOf(s.subjects.flatMap((x) => x.chapters.flatMap((c) => c.topics)));

  return (
    <>
      <PageTitle
        title={`${exam.data.shortName} syllabus ${s.year}`}
        sub={`${s.subjects.length} subjects · ${overall.total} topics · ${overall.questions} practice questions · ${overall.mastered} topics mastered`}
      />

      <details className="mb-5 rounded-lg border border-line bg-surface px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">Where this syllabus comes from</summary>
        <div className="mt-2 space-y-2 text-muted">
          <p>
            Chapter names follow the published syllabus. Topic breakdowns and summaries were written
            for StudyOS and are not official text.
          </p>
          {exam.data.syllabusVersions.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Syllabus year">
              {exam.data.syllabusVersions.map((v) => (
                <button
                  key={v.id}
                  aria-pressed={v.year === s.year}
                  onClick={() => setYear(v.year)}
                  className={`min-h-11 rounded-md border px-3 text-sm ${v.year === s.year ? "border-brand bg-blue-50 text-brand" : "border-line"}`}
                >
                  {v.year}
                </button>
              ))}
            </div>
          )}
          <SourceLine
            sourceIds={s.sourceIds}
            sources={exam.data.sources}
            status={s.verificationStatus}
            checked={s.lastCheckedAt}
          />
          {s.notes && <p className="text-xs">{s.notes}</p>}
        </div>
      </details>

      {/* Subject cards: a grid on wide screens, a sideways-scrolling row on a phone. */}
      <div
        role="tablist"
        aria-label="Subjects"
        className="-mx-4 mb-5 flex snap-x gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 lg:grid-cols-6"
      >
        {s.subjects.map((x) => {
          const p = progressOf(x.chapters.flatMap((c) => c.topics));
          const selected = x.id === subject?.id;
          return (
            <button
              key={x.id}
              role="tab"
              aria-selected={selected}
              aria-controls="subject-panel"
              onClick={() => setSubjectId(x.id)}
              className={`w-40 shrink-0 snap-start rounded-lg border px-3 py-3 text-left sm:w-auto ${
                selected
                  ? "border-brand bg-blue-50 ring-1 ring-brand"
                  : "border-line bg-surface hover:border-muted"
              }`}
            >
              <span className={`block text-sm font-semibold ${selected ? "text-brand" : ""}`}>
                {cleanName(x.name)}
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                {x.chapters.length} chapters · {p.questions} questions
              </span>
              <span className="mt-2 block">
                <Bar
                  value={p.mastered}
                  max={p.total}
                  label={`${cleanName(x.name)} topics mastered`}
                />
              </span>
              <span className="mt-1 block text-xs text-muted">
                {p.mastered}/{p.total} topics mastered
              </span>
              {isOutside(x) && (
                <span className="mt-1 block text-xs font-medium text-warn">
                  Not in official syllabus
                </span>
              )}
            </button>
          );
        })}
      </div>

      {subject && <SubjectPanel key={subject.id} subject={subject} />}
    </>
  );
}

function SubjectPanel({ subject }: { subject: Subject }) {
  // Open the first unfinished chapter, so there is always somewhere to start.
  const first = subject.chapters.find((c) => !c.topics.every(done)) ?? subject.chapters[0];
  const [open, setOpen] = useState<Set<string>>(new Set(first ? [first.id] : []));
  const toggle = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allOpen = open.size === subject.chapters.length;

  return (
    <section id="subject-panel" role="tabpanel" aria-label={cleanName(subject.name)}>
      {isOutside(subject) && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm">
          <p className="font-medium text-warn">Outside the official syllabus</p>
          <p className="mt-1">
            The official IMU-CET syllabus does not list General Knowledge, but past papers include
            GK questions. These topics are here so you can practise them; spend most of your time on
            the official subjects.
          </p>
        </div>
      )}

      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{cleanName(subject.name)}</h2>
        <button
          className="min-h-11 rounded-md px-2 text-sm text-brand underline"
          onClick={() => setOpen(allOpen ? new Set() : new Set(subject.chapters.map((c) => c.id)))}
        >
          {allOpen ? "Collapse all" : "Expand all"}
        </button>
      </div>

      <ul className="overflow-hidden rounded-lg border border-line bg-surface">
        {subject.chapters.map((c, i) => (
          <ChapterRow
            key={c.id}
            chapter={c}
            index={i + 1}
            open={open.has(c.id)}
            onToggle={() => toggle(c.id)}
          />
        ))}
      </ul>
    </section>
  );
}

/** Your own topics under a chapter (SYL-08). */
function CustomTopics({ chapterId }: { chapterId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["custom-topics"], queryFn: api.customTopics });
  const [name, setName] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const done = () => void qc.invalidateQueries({ queryKey: ["custom-topics"] });
  const add = useMutation({
    mutationFn: () => api.addCustomTopic(chapterId, name),
    onSuccess: () => {
      setName("");
      done();
    },
  });
  const update = useMutation({
    mutationFn: (v: { id: string; done?: boolean; notes?: string }) =>
      api.updateCustomTopic(v.id, { done: v.done, notes: v.notes }),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: api.deleteCustomTopic, onSuccess: done });
  const mine = q.data?.topics.filter((t) => t.chapterId === chapterId) ?? [];
  return (
    <li className="py-2 pl-13 pr-4">
      {mine.length > 0 && (
        <ul className="mb-2 space-y-1">
          {mine.map((t) => (
            <li
              key={t.id}
              className="rounded-md border border-dashed border-line bg-surface p-2 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-h-11 flex-1 items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    checked={t.done}
                    onChange={(e) => update.mutate({ id: t.id, done: e.target.checked })}
                  />
                  <span className={t.done ? "text-muted line-through" : ""}>{t.name}</span>
                </label>
                <Pill tone="neutral">Your topic</Pill>
                <button
                  className="min-h-11 px-2 text-xs underline"
                  onClick={() => setOpenId(openId === t.id ? null : t.id)}
                >
                  {openId === t.id ? "Hide notes" : "Notes"}
                </button>
                <button
                  className="min-h-11 px-2 text-xs text-bad underline"
                  onClick={() => {
                    if (confirm(`Delete your topic “${t.name}” and its notes?`))
                      remove.mutate(t.id);
                  }}
                >
                  Delete
                </button>
              </div>
              {openId === t.id && (
                <textarea
                  aria-label={`Notes for ${t.name}`}
                  defaultValue={t.notes}
                  onBlur={(e) =>
                    e.target.value !== t.notes && update.mutate({ id: t.id, notes: e.target.value })
                  }
                  rows={3}
                  className="mt-1 w-full rounded-md border border-line bg-surface p-2"
                  placeholder="Your notes (saved when you click away)"
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim().length >= 2) add.mutate();
        }}
      >
        <label className="sr-only" htmlFor={`add-${chapterId}`}>
          Add your own topic
        </label>
        <input
          id={`add-${chapterId}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Add your own topic (not in the official syllabus)"
          className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-sm"
        />
        <button
          className="min-h-11 rounded-md border border-line px-3 text-sm"
          disabled={name.trim().length < 2 || add.isPending}
        >
          Add
        </button>
      </form>
      {(add.error || update.error || remove.error) && (
        <ErrorNote error={add.error ?? update.error ?? remove.error} />
      )}
    </li>
  );
}

function ChapterRow({
  chapter,
  index,
  open,
  onToggle,
}: {
  chapter: Chapter;
  index: number;
  open: boolean;
  onToggle: () => void;
}) {
  const p = progressOf(chapter.topics);
  const panel = `chapter-${chapter.id}`;
  return (
    <li className="border-b border-line last:border-b-0">
      <button
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panel}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left hover:bg-canvas"
      >
        <span className="w-6 shrink-0 text-sm tabular-nums text-muted">{index}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{chapter.name}</span>
          <span className="mt-0.5 block text-xs text-muted">
            {p.total} topic{p.total === 1 ? "" : "s"} · {p.questions} question
            {p.questions === 1 ? "" : "s"} in bank
            {p.mistakes > 0 && <span className="text-warn"> · {p.mistakes} to review</span>}
          </span>
        </span>
        <span className="hidden w-32 shrink-0 sm:block">
          <Bar value={p.mastered} max={p.total} label={`${chapter.name} topics mastered`} />
          <span className="mt-1 block text-right text-xs text-muted">
            {p.mastered}/{p.total} mastered
          </span>
        </span>
        <span className="shrink-0 text-xs text-muted sm:hidden">
          {p.mastered}/{p.total}
        </span>
        <span
          aria-hidden
          className={`shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`}
        >
          ›
        </span>
      </button>
      {open && (
        <ul id={panel} className="border-t border-line bg-canvas/40">
          {chapter.topics.map((t) => (
            <li key={t.id} className="border-b border-line/60 last:border-b-0">
              <Link
                to="/topic/$id"
                params={{ id: t.id }}
                className="flex min-h-12 items-center gap-3 py-2 pl-13 pr-4 hover:bg-surface"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-brand">{t.name}</span>
                  <span className="block text-xs text-muted">
                    {t.questionCount === 0
                      ? "No questions yet"
                      : `${t.questionCount} question${t.questionCount === 1 ? "" : "s"}`}
                    {t.openMistakes > 0 && ` · ${t.openMistakes} to review`}
                  </span>
                </span>
                <Pill
                  tone={
                    t.status === "mastered"
                      ? "ok"
                      : t.status === "revision_due"
                        ? "warn"
                        : t.status === "not_started"
                          ? "neutral"
                          : "info"
                  }
                >
                  {TOPIC_STATUS_LABELS[t.status]}
                </Pill>
              </Link>
            </li>
          ))}
          <CustomTopics chapterId={chapter.id} />
        </ul>
      )}
    </li>
  );
}
