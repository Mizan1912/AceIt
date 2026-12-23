import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Character } from "../components/Cast";
import { Card, btnPrimary, btnSecondary } from "../components/ui";
import { Focus } from "../lib/focus";
import { Phone } from "../lib/phone";
import { isApp } from "../lib/server";

const ALLOWED_KEY = "aceit.focus.allowed";
const MINUTES_KEY = "aceit.focus.minutes";
const CHOICES = [25, 50, 90, 120];

const fmt = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
};

/** Focus mode: for a set time, only the apps you chose can be used. */
export function FocusModePage() {
  if (!isApp())
    return (
      <Card>
        <h1 className="text-2xl">Focus mode</h1>
        <p className="mt-2 text-sm text-muted">
          Focus mode works in the AceIt Android app: it keeps every app except the ones you choose
          closed until your study timer ends.
        </p>
      </Card>
    );
  return <FocusApp />;
}

function FocusApp() {
  const qc = useQueryClient();
  const perms = useQuery({
    queryKey: ["focus-mode", "perms"],
    queryFn: () => Focus.permissions(),
    refetchOnWindowFocus: true,
  });
  const status = useQuery({
    queryKey: ["focus-mode", "status"],
    queryFn: () => Focus.status(),
    refetchInterval: 5000,
  });
  const apps = useQuery({ queryKey: ["focus-mode", "apps"], queryFn: () => Focus.apps() });
  const [allowed, setAllowed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(ALLOWED_KEY) ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const [minutes, setMinutes] = useState(() => Number(localStorage.getItem(MINUTES_KEY) ?? 50));
  const [filter, setFilter] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    // Permissions are granted in Android settings; check again when you come back.
    const back = () => void qc.invalidateQueries({ queryKey: ["focus-mode"] });
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, [qc]);

  const start = useMutation({
    mutationFn: () => {
      localStorage.setItem(ALLOWED_KEY, JSON.stringify(allowed));
      localStorage.setItem(MINUTES_KEY, String(minutes));
      return Focus.start({ minutes, allowed });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["focus-mode", "status"] }),
  });
  const stop = useMutation({
    mutationFn: () => Focus.stop(),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["focus-mode", "status"] }),
  });

  // Emergency stop: hold for 3 seconds, so it is not a one-tap escape.
  const [holding, setHolding] = useState(0);
  const holdTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const hold = (on: boolean) => {
    if (holdTimer.current) clearInterval(holdTimer.current);
    if (!on) return setHolding(0);
    const began = Date.now();
    holdTimer.current = setInterval(() => {
      const p = Math.min(1, (Date.now() - began) / 3000);
      setHolding(p);
      if (p >= 1) {
        clearInterval(holdTimer.current!);
        stop.mutate();
      }
    }, 50);
  };

  const s = status.data;
  if (s?.active)
    return (
      <Card className="text-center">
        <Character id="aya" mood="happy" size={96} pose="idle" />
        <h1 className="mt-2 text-2xl">Focus time</h1>
        <p className="mt-1 text-sm text-muted">Only your chosen apps work until the timer ends.</p>
        <p className="mt-4 font-mono text-5xl" aria-live="polite">
          {fmt(s.endsAt - now)}
        </p>
        {s.lastBlocked && (
          <p className="mt-3 text-sm text-warn">
            {s.blocked} time{s.blocked === 1 ? "" : "s"} pulled back. Last: {s.lastBlocked}. Back to
            study!
          </p>
        )}
        <button
          className={`${btnSecondary} relative mt-6 min-h-11 w-full overflow-hidden`}
          onPointerDown={() => hold(true)}
          onPointerUp={() => hold(false)}
          onPointerLeave={() => hold(false)}
          onContextMenu={(e) => e.preventDefault()}
        >
          <span
            className="absolute inset-y-0 left-0 bg-bad/30"
            style={{ width: `${holding * 100}%` }}
            aria-hidden
          />
          <span className="relative">Hold 3 seconds for emergency stop</span>
        </button>
      </Card>
    );

  const ready = perms.data?.usage && perms.data?.overlay;
  const list = (apps.data?.apps ?? []).filter((a) =>
    a.label.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const toggle = (id: string) =>
    setAllowed((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));

  return (
    <>
      <Card className="mb-4">
        <h1 className="text-2xl">Focus mode</h1>
        <p className="mt-1 text-sm text-muted">
          Choose a time and the few apps you still need. Until the timer ends, any other app is
          covered by AceIt. Calls and the home screen keep working.
        </p>
      </Card>

      {!ready && (
        <Card className="mb-4">
          <h2 className="font-semibold">Two permissions, once</h2>
          <p className="mt-1 text-sm text-muted">
            Android asks you to switch these on for AceIt in its own settings. Then come back here.
          </p>
          <div className="mt-3 grid gap-2">
            <button
              className={perms.data?.usage ? btnSecondary : btnPrimary}
              disabled={perms.data?.usage}
              onClick={() => void Focus.openUsageSettings()}
            >
              {perms.data?.usage ? "✓ Usage access is on" : "1. Allow Usage access"}
            </button>
            <button
              className={perms.data?.overlay ? btnSecondary : btnPrimary}
              disabled={perms.data?.overlay}
              onClick={() => void Focus.openOverlaySettings()}
            >
              {perms.data?.overlay
                ? "✓ Display over other apps is on"
                : "2. Allow Display over other apps"}
            </button>
          </div>
        </Card>
      )}

      <Card className="mb-4">
        <h2 className="font-semibold">How long</h2>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Focus length">
          {CHOICES.map((m) => (
            <button
              key={m}
              role="radio"
              aria-checked={minutes === m}
              className={`${minutes === m ? btnPrimary : btnSecondary} min-h-11`}
              onClick={() => setMinutes(m)}
            >
              {m < 60 ? `${m} min` : `${m / 60} h`}
            </button>
          ))}
        </div>
      </Card>

      <Card className="mb-4">
        <h2 className="font-semibold">Allowed apps ({allowed.length})</h2>
        <p className="mt-1 text-sm text-muted">For example Phone, Clock, Calculator.</p>
        <label className="mt-2 block text-sm">
          <span className="sr-only">Find an app</span>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find an app"
            className="min-h-11 w-full rounded-md border border-line bg-surface px-3"
          />
        </label>
        <ul className="mt-2 max-h-80 divide-y divide-line overflow-y-auto">
          {list.map((a) => (
            <li key={a.id}>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={allowed.includes(a.id)}
                  onChange={() => toggle(a.id)}
                />
                {a.label}
              </label>
            </li>
          ))}
        </ul>
      </Card>

      <button
        className={`${btnPrimary} mb-6 min-h-11 w-full`}
        disabled={!ready || start.isPending}
        onClick={() => start.mutate()}
      >
        Start focus ({minutes < 60 ? `${minutes} min` : `${minutes / 60} h`})
      </button>
      {start.error && <p className="text-sm text-bad">{(start.error as Error).message}</p>}
      {perms.data?.usage && <WeekReport />}
    </>
  );
}

const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

/** Your phone this week: which apps took your time (needs Usage access, like focus mode). */
function WeekReport() {
  const r = useQuery({
    queryKey: ["focus-mode", "usage"],
    queryFn: () => Phone.usage({ days: 7 }),
    retry: false,
  });
  if (!r.data) return null;
  const max = Math.max(1, ...r.data.apps.map((a) => a.minutes));
  return (
    <Card className="mb-6">
      <h2 className="font-semibold">Your phone this week</h2>
      <p className="mt-1 text-sm text-muted">
        {hm(r.data.totalMinutes)} on screen in the last 7 days, about{" "}
        {hm(Math.round(r.data.totalMinutes / 7))} a day.
      </p>
      <ul className="mt-3 space-y-2">
        {r.data.apps.map((a) => (
          <li key={a.id} className="text-sm">
            <div className="flex justify-between gap-2">
              <span className="truncate">{a.label}</span>
              <span className="tabular-nums text-muted">{hm(a.minutes)}</span>
            </div>
            <div className="mt-1 h-1.5 rounded bg-line">
              <div
                className="h-1.5 rounded bg-brand"
                style={{ width: `${Math.round((a.minutes / max) * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
