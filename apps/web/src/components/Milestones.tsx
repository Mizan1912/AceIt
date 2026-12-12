import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { api, type Milestone } from "../lib/api";
import { Card, ErrorNote, btnPrimary, btnSecondary } from "./ui";

const KINDS: [Milestone["kind"], string][] = [
  ["application_open", "Applications open"],
  ["application_close", "Last date to apply"],
  ["admit_card", "Admit card"],
  ["exam", "Exam day"],
  ["result", "Result"],
  ["counselling", "Counselling"],
  ["other", "Other"],
];
const fmt = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const daysTo = (d: string) =>
  Math.round((Date.parse(`${d}T00:00:00`) - Date.parse(new Date().toDateString())) / 86_400_000);
const SURE: Record<Milestone["confidence"], string> = {
  high: "sure (official)",
  medium: "likely (your entry)",
  low: "unsure (not checked)",
};
const field = "mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2 text-sm";

function Line({ m }: { m: Milestone }) {
  return (
    <div className="min-w-0">
      <div className="text-sm">
        <strong>{m.kindLabel}</strong>: {fmt(m.eventDate)}
        {!m.past && m.status === "confirmed" && (
          <span className="text-muted"> · in {daysTo(m.eventDate)} days</span>
        )}
      </div>
      <div className="text-xs text-muted">
        {m.title !== m.kindLabel && `${m.title} · `}
        {m.sourceUrl ? (
          <a href={m.sourceUrl} target="_blank" rel="noreferrer" className="underline">
            {m.sourceLabel}
          </a>
        ) : (
          m.sourceLabel
        )}{" "}
        · {SURE[m.confidence]}
        {m.publishedOn && ` · notice published ${fmt(m.publishedOn)}`} · found{" "}
        {new Date(m.detectedAt).toLocaleDateString("en-IN")}
        {m.note && ` · ${m.note}`}
      </div>
    </div>
  );
}

/** Today: the next confirmed dates and how many radar finds wait for a check. */
export function MilestonesStrip() {
  const q = useQuery({ queryKey: ["milestones"], queryFn: api.milestones });
  if (!q.data || (!q.data.upcoming.length && !q.data.proposed.length)) return null;
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Exam dates</h2>
        <Link to="/exam" hash="dates" className="text-sm text-brand underline">
          All dates
        </Link>
      </div>
      <ul className="mt-2 space-y-2">
        {q.data.upcoming.slice(0, 3).map((m) => (
          <li key={m.id}>
            <Line m={m} />
          </li>
        ))}
      </ul>
      {q.data.proposed.length > 0 && (
        <p className="mt-2 text-sm text-warn">
          Exam Radar found {q.data.proposed.length} date{q.data.proposed.length === 1 ? "" : "s"} to
          check before they remind you.
        </p>
      )}
    </Card>
  );
}

/** My exam: every date, radar proposals to confirm, corrections and history. */
export function MilestonesCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["milestones"], queryFn: api.milestones });
  const [form, setForm] = useState({
    kind: "application_close" as Milestone["kind"],
    title: "",
    eventDate: "",
    sourceUrl: "",
    official: true,
  });
  const [fixing, setFixing] = useState<{ id: string; date: string } | null>(null);
  const done = () => {
    qc.invalidateQueries({ queryKey: ["milestones"] });
    qc.invalidateQueries({ queryKey: ["reminders"] });
  };
  const add = useMutation({
    mutationFn: () =>
      api.addMilestone({
        kind: form.kind,
        title: form.title.trim() || KINDS.find((k) => k[0] === form.kind)![1],
        eventDate: form.eventDate,
        sourceUrl: form.sourceUrl.trim() || null,
        official: form.official,
      }),
    onSuccess: () => {
      setForm((f) => ({ ...f, title: "", eventDate: "", sourceUrl: "" }));
      done();
    },
  });
  const act = useMutation({
    mutationFn: (v: { id: string; what: "confirm" | "withdraw" | "correct"; date?: string }) =>
      v.what === "correct"
        ? api.correctMilestone(v.id, v.date!)
        : v.what === "confirm"
          ? api.confirmMilestone(v.id)
          : api.withdrawMilestone(v.id),
    onSuccess: () => {
      setFixing(null);
      done();
    },
  });
  if (!q.data) return null;
  const d = q.data;
  const actions = (m: Milestone, proposed: boolean) => (
    <div className="flex shrink-0 flex-wrap gap-2">
      {proposed && (
        <button className={btnPrimary} onClick={() => act.mutate({ id: m.id, what: "confirm" })}>
          Checked, it's right
        </button>
      )}
      <button className={btnSecondary} onClick={() => setFixing({ id: m.id, date: m.eventDate })}>
        Date changed
      </button>
      <button className={btnSecondary} onClick={() => act.mutate({ id: m.id, what: "withdraw" })}>
        {proposed ? "Wrong, remove" : "Withdrawn"}
      </button>
    </div>
  );
  const fixRow = (m: Milestone) =>
    fixing?.id === m.id && (
      <form
        className="mt-2 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          act.mutate({ id: m.id, what: "correct", date: fixing.date });
        }}
      >
        <label className="text-sm">
          <span className="block text-xs text-muted">New date</span>
          <input
            type="date"
            value={fixing.date}
            onChange={(e) => setFixing({ id: m.id, date: e.target.value })}
            className={field}
          />
        </label>
        <button className={btnPrimary}>Save correction</button>
        <button type="button" className={btnSecondary} onClick={() => setFixing(null)}>
          Cancel
        </button>
      </form>
    );
  return (
    <Card className="mt-4" id="dates">
      <h2 className="text-lg font-semibold">Important dates</h2>
      <p className="mt-1 text-sm text-muted">
        Applications, admit card, exam day, result. Only confirmed dates remind you, a week, three
        days and a day before. Each shows where it came from and how sure it is.
      </p>
      {d.proposed.length > 0 && (
        <>
          <h3 className="mt-4 text-sm font-medium">
            Found by Exam Radar: check on the official page
          </h3>
          <ul className="mt-2 space-y-3">
            {d.proposed.map((m) => (
              <li key={m.id} className="rounded-md border border-amber-200 bg-amber-50 p-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <Line m={m} />
                  {actions(m, true)}
                </div>
                {fixRow(m)}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3 className="mt-4 text-sm font-medium">Coming up</h3>
      {d.upcoming.length ? (
        <ul className="mt-2 divide-y divide-line">
          {d.upcoming.map((m) => (
            <li key={m.id} className="py-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Line m={m} />
                {actions(m, false)}
              </div>
              {fixRow(m)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">
          No confirmed dates yet. No IMU schedule has been confirmed here yet; add dates when the
          notice is out.
        </p>
      )}
      <form
        className="mt-4 grid gap-3 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (form.eventDate) add.mutate();
        }}
      >
        <label className="text-sm">
          <span className="block text-xs text-muted">What</span>
          <select
            value={form.kind}
            onChange={(e) => setForm({ ...form, kind: e.target.value as Milestone["kind"] })}
            className={field}
          >
            {KINDS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-xs text-muted">Date</span>
          <input
            type="date"
            required
            value={form.eventDate}
            onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
            className={field}
          />
        </label>
        <label className="text-sm">
          <span className="block text-xs text-muted">Link to the notice (optional)</span>
          <input
            type="url"
            value={form.sourceUrl}
            onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })}
            placeholder="https://www.imu.edu.in/…"
            className={field}
          />
        </label>
        <div className="flex flex-col justify-end gap-2">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={form.official}
              onChange={(e) => setForm({ ...form, official: e.target.checked })}
            />
            From the official notice
          </label>
        </div>
        <button
          className={`${btnPrimary} sm:col-span-2 lg:col-span-4 lg:justify-self-start`}
          disabled={add.isPending}
        >
          Add date
        </button>
      </form>
      {d.history.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="inline-flex min-h-11 cursor-pointer items-center">
            Past, corrected and withdrawn ({d.history.length})
          </summary>
          <ul className="space-y-2">
            {d.history.map((m) => (
              <li key={m.id} className={m.status !== "confirmed" ? "opacity-70" : ""}>
                <Line m={m} />
                <span className="text-xs">
                  {m.status === "corrected"
                    ? "corrected"
                    : m.status === "withdrawn"
                      ? "withdrawn"
                      : "past"}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {(add.error ?? act.error) && <ErrorNote error={add.error ?? act.error} />}
    </Card>
  );
}
