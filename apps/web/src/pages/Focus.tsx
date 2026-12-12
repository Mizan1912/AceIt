import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ErrorNote, btnPrimary, btnSecondary } from "../components/ui";
import { api } from "../lib/api";
import { usePrayerSoon } from "../components/Prayer";

const KEY = "studyos.focus";
type Timer = { minutes: number; startedAt: string; endsAt: number | null; leftMs: number };

const load = (): Timer | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as Timer | null;
  } catch {
    return null;
  }
};
const store = (t: Timer | null) =>
  t ? localStorage.setItem(KEY, JSON.stringify(t)) : localStorage.removeItem(KEY);
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Focus timer on Today. Survives a reload; a finished block is logged as study time. */
export function FocusCard() {
  const qc = useQueryClient();
  const focus = useQuery({ queryKey: ["focus"], queryFn: api.focus });
  const [timer, setTimer] = useState<Timer | null>(load);
  const [now, setNow] = useState(Date.now());
  const [justDone, setJustDone] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const log = useMutation({
    mutationFn: api.logFocus,
    onSuccess: () => {
      setNote("");
      qc.invalidateQueries({ queryKey: ["focus"] });
    },
  });
  const saveNote = useMutation({
    mutationFn: () => api.focusNote(log.data!.id, note),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["focus"] }),
  });

  const left = timer ? (timer.endsAt ? timer.endsAt - now : timer.leftMs) : 0;
  useEffect(() => {
    if (!timer?.endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [timer?.endsAt]);
  useEffect(() => {
    if (!timer?.endsAt || left > 0) return;
    log.mutate({ minutes: timer.minutes, startedAt: timer.startedAt });
    setJustDone(timer.minutes);
    store(null);
    setTimer(null);
    document.title = "StudyOS";
  }, [left, timer, log]);
  useEffect(() => {
    if (timer?.endsAt) document.title = `${mmss(left)} focus · StudyOS`;
  }, [left, timer?.endsAt]);

  const set = (t: Timer | null) => {
    store(t);
    setTimer(t);
    setNow(Date.now());
    if (!t) document.title = "StudyOS";
  };
  const start = (minutes: number) => {
    setJustDone(null);
    set({
      minutes,
      startedAt: new Date().toISOString(),
      endsAt: Date.now() + minutes * 60_000,
      leftMs: minutes * 60_000,
    });
  };
  const stopEarly = () => {
    if (!timer) return;
    const done = Math.floor((timer.minutes * 60_000 - left) / 60_000);
    if (done >= 1) {
      log.mutate({ minutes: done, startedAt: timer.startedAt, completed: false });
      setJustDone(done);
    }
    set(null);
  };

  const prayerSoon = usePrayerSoon(50);
  const f = focus.data;
  const max = Math.max(30, ...(f?.days.map((d) => d.minutes) ?? []));
  return (
    <section
      aria-labelledby="focus-heading"
      className="mb-6 rounded-lg border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="focus-heading" className="font-semibold">
            Focus timer
          </h2>
          <p className="text-xs text-muted">
            {f ? `${f.todayMinutes} min today · ${Math.round(f.totalMinutes / 60)} h in all` : " "}
          </p>
          {f && (
            <div className="mt-2 flex h-10 items-end gap-1" aria-label="Focus minutes, last 7 days">
              {f.days.map((d) => (
                <div
                  key={d.date}
                  title={`${d.date}: ${d.minutes} min`}
                  className="w-4 rounded-sm bg-brand/70"
                  style={{ height: `${Math.max(2, (d.minutes / max) * 40)}px` }}
                />
              ))}
            </div>
          )}
        </div>
        <div className="text-right">
          {timer ? (
            <>
              <p className="font-mono text-3xl tabular-nums" aria-live="off">
                {mmss(left)}
              </p>
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                {timer.endsAt ? (
                  <button
                    className={`${btnSecondary} min-h-11`}
                    onClick={() => set({ ...timer, endsAt: null, leftMs: left })}
                  >
                    Pause
                  </button>
                ) : (
                  <button
                    className={`${btnPrimary} min-h-11`}
                    onClick={() => set({ ...timer, endsAt: Date.now() + timer.leftMs })}
                  >
                    Resume
                  </button>
                )}
                <button className={`${btnSecondary} min-h-11`} onClick={stopEarly}>
                  Stop and save
                </button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              {[25, 50].map((m) => (
                <button key={m} className={`${btnPrimary} min-h-11`} onClick={() => start(m)}>
                  Start {m} min
                </button>
              ))}
              {prayerSoon && (
                <p className="w-full text-xs text-warn" role="status">
                  {prayerSoon.inMin <= 0
                    ? `It's ${prayerSoon.label} time now: pray first, then start.`
                    : `${prayerSoon.label} is in ${prayerSoon.inMin} min${prayerSoon.inMin < 25 ? ": pray first, or start after" : ": a 50-minute block would run into it"}.`}
                </p>
              )}
            </div>
          )}
          {justDone && !timer && (
            <div className="mt-2 max-w-sm text-left text-sm" role="status">
              <p className="text-ok">{justDone} minutes done. Take a 5-minute break.</p>
              {log.data?.summary && (
                <p className="mt-1 text-xs text-muted">
                  {log.data.summary.answered
                    ? `In this block you answered ${log.data.summary.answered} questions, ${log.data.summary.correct} right.`
                    : "No questions answered in this block. Reading counts too, but practice shows what stuck."}
                </p>
              )}
              {log.data && (
                <form
                  className="mt-2 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveNote.mutate();
                  }}
                >
                  <label className="sr-only" htmlFor="focus-note">
                    What did you cover?
                  </label>
                  <input
                    id="focus-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="What did you cover? (optional)"
                    className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-surface px-2"
                  />
                  <button
                    className={`${btnSecondary} min-h-11`}
                    disabled={!note.trim() || saveNote.isPending}
                  >
                    {saveNote.isSuccess ? "Saved" : "Save"}
                  </button>
                </form>
              )}
            </div>
          )}
          {log.error && <ErrorNote error={log.error} />}
        </div>
      </div>
    </section>
  );
}
