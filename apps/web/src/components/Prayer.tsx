import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api, type PrayerSettings, type PrayerToday } from "../lib/api";
import { Card, ErrorNote, btnSecondary } from "./ui";

const fieldClass = "mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-2 text-sm";

function untilText(at: string, now: number) {
  const m = Math.max(0, Math.round((new Date(at).getTime() - now) / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

function Times({ t, now }: { t: Extract<PrayerToday, { ready: true }>; now: number }) {
  return (
    <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
      {t.times.map((p) => {
        const next = t.next && !t.next.tomorrow && t.next.name === p.name;
        const past = new Date(p.at).getTime() < now && !next;
        return (
          <li
            key={p.name}
            className={`rounded-md border px-2 py-1.5 text-center ${next ? "border-brand bg-blue-50" : "border-line"} ${past ? "text-muted" : ""}`}
          >
            <div className={`text-xs ${next ? "font-semibold text-brand" : ""}`}>{p.label}</div>
            <div className="font-medium tabular-nums">{p.time}</div>
          </li>
        );
      })}
    </ul>
  );
}

/** Today: the day's prayer times and the next one. Shown only when turned on. */
export function PrayerStrip() {
  const q = useQuery({ queryKey: ["prayer"], queryFn: api.prayer, refetchInterval: 60_000 });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const t = q.data;
  if (!t?.on || !t.ready) return null;
  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Prayer times</h2>
        <span className="text-sm">
          {t.inWindow ? (
            <span className="font-medium text-brand">
              {t.inWindow.label} time ({t.inWindow.time}). Study can wait.
            </span>
          ) : t.next ? (
            <>
              Next: <strong>{t.next.label}</strong> at {t.next.time}
              {t.next.tomorrow ? " tomorrow" : ""}, in {untilText(t.next.at, now)}
            </>
          ) : null}
        </span>
      </div>
      <Times t={t} now={now} />
      <p className="mt-2 text-xs text-muted">
        {t.method.place} · {t.method.name.split(":")[0]} · Asr {t.method.asr.split(" ")[0]} ·{" "}
        <Link to="/setup" hash="prayer" className="underline">
          change
        </Link>
      </p>
    </Card>
  );
}

/** The next prayer within `minutes`, for warning before a focus block. */
export function usePrayerSoon(minutes: number) {
  const q = useQuery({ queryKey: ["prayer"], queryFn: api.prayer, staleTime: 60_000 });
  const t = q.data;
  if (!t?.on || !t.ready) return null;
  if (t.inWindow) return { label: t.inWindow.label, inMin: 0 };
  if (!t.next) return null;
  const inMin = Math.round((new Date(t.next.at).getTime() - Date.now()) / 60_000);
  return inMin <= minutes ? { label: t.next.label, inMin } : null;
}

/** Setup: turn prayer times on, choose the place and the method. */
export function PrayerCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["prayer"], queryFn: api.prayer });
  const [locErr, setLocErr] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (p: Partial<PrayerSettings>) => api.setPreferences({ prayer: p }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["prayer"] });
      qc.invalidateQueries({ queryKey: ["reminders"] });
    },
  });
  if (!q.data) return null;
  const d = q.data;
  const s = d.settings;
  const set = (p: Partial<PrayerSettings>) => save.mutate(p);

  const useLocation = () => {
    setLocErr(null);
    if (!navigator.geolocation)
      return setLocErr("This browser can't share a location. Pick a city instead.");
    // Asked only here, when you press the button (PRD NOT-06).
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        set({
          on: true,
          city: null,
          lat: Math.round(pos.coords.latitude * 1000) / 1000,
          lng: Math.round(pos.coords.longitude * 1000) / 1000,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      () => setLocErr("Location was not shared. Pick your city from the list instead."),
      { timeout: 15_000 },
    );
  };

  return (
    <Card className="mt-4" id="prayer">
      <h2 className="font-semibold">Prayer times (namaz)</h2>
      <p className="mt-1 text-sm text-muted">
        Optional. Shows the day's times on Today, reminds you before each prayer, and holds study
        reminders until salah is done.
      </p>
      <label className="mt-3 flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={s.on}
          onChange={(e) =>
            set(
              e.target.checked && !s.city && s.lat === null
                ? { on: true, city: "Mumbai", timeZone: "Asia/Kolkata" }
                : { on: e.target.checked },
            )
          }
        />
        <span className="text-sm font-medium">Show prayer times</span>
      </label>
      {s.on && (
        <>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              <span className="block text-xs text-muted">City</span>
              <select
                value={s.city ?? ""}
                onChange={(e) =>
                  e.target.value &&
                  set({ city: e.target.value, lat: null, lng: null, timeZone: undefined })
                }
                className={fieldClass}
              >
                {!s.city && (
                  <option value="">
                    My location ({s.lat}, {s.lng})
                  </option>
                )}
                {d.cities.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <div className="text-sm">
              <span className="block text-xs text-muted">Or</span>
              <button type="button" className={`${btnSecondary} mt-1 w-full`} onClick={useLocation}>
                Use my location
              </button>
            </div>
            <label className="text-sm">
              <span className="block text-xs text-muted">Calculation method</span>
              <select
                value={s.method}
                onChange={(e) => set({ method: e.target.value })}
                className={fieldClass}
              >
                {d.methods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label.split(":")[0]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="block text-xs text-muted">Asr time</span>
              <select
                value={s.madhab}
                onChange={(e) => set({ madhab: e.target.value as PrayerSettings["madhab"] })}
                className={fieldClass}
              >
                <option value="hanafi">Hanafi (later Asr)</option>
                <option value="shafi">Shafi, Maliki, Hanbali (earlier Asr)</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="block text-xs text-muted">Remind me before each prayer</span>
              <select
                value={s.remind ? s.remindBefore : -1}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  set(v < 0 ? { remind: false } : { remind: true, remindBefore: v });
                }}
                className={fieldClass}
              >
                <option value={-1}>No reminder</option>
                {[0, 5, 10, 15, 20, 30].map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? "At the time" : `${m} minutes before`}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="block text-xs text-muted">Keep free after the prayer time</span>
              <select
                value={s.window}
                onChange={(e) => set({ window: Number(e.target.value) })}
                className={fieldClass}
              >
                {[15, 20, 25, 30, 45].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </select>
            </label>
          </div>
          {locErr && <p className="mt-2 text-sm text-warn">{locErr}</p>}
          {d.ready && (
            <>
              <Times t={d} now={Date.now()} />
              <p className="mt-2 text-xs text-muted">
                {d.method.name}. Asr: {d.method.asr}. Place: {d.method.place}. Time zone:{" "}
                {d.method.timeZone}. {d.method.source}
              </p>
            </>
          )}
          <p className="mt-2 text-xs text-muted">
            Reminders appear as notifications when they are on under Reminders, even in quiet hours.
          </p>
        </>
      )}
      {save.error && <ErrorNote error={save.error} />}
    </Card>
  );
}
