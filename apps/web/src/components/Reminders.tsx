import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type ReminderSettings } from "../lib/api";
import { isApp } from "../lib/server";
import { Card, ErrorNote, btnPrimary, btnSecondary } from "./ui";

const SENT_KEY = "studyos.reminded";
const canNotify = () => isApp() || (typeof window !== "undefined" && "Notification" in window);
const native = () => import("../lib/native");
/** Browser permission, or the Android app's notification permission. */
async function currentPermission(): Promise<NotificationPermission> {
  if (isApp()) return (await native()).notificationPermission();
  return canNotify() ? Notification.permission : "denied";
}

function sentIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SENT_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

const SURE = { high: "sure", medium: "likely", low: "unsure" } as const;

async function show(r: {
  title: string;
  body: string;
  link: string;
  source?: string;
  confidence?: keyof typeof SURE;
}) {
  // Time-sensitive reminders say where they come from and how sure they are (NOT-10).
  const body =
    r.source && r.confidence && r.confidence !== "high"
      ? `${r.body}\n${r.source} (${SURE[r.confidence]})`
      : r.body;
  if (isApp()) return (await native()).showNotification(r.title, body, r.link);
  const opts = { body, icon: "/icon-192.png", data: { link: r.link }, tag: r.link };
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) await reg.showNotification(r.title, opts);
  else new Notification(r.title, opts);
}

/**
 * While StudyOS is open (a tab or the installed app), check for due reminders
 * every few minutes and show each one once. Does nothing until the learner
 * turns notifications on and the browser allows them.
 */
export function useReminderNotifier(enabled: boolean) {
  const rem = useQuery({
    queryKey: ["reminders"],
    queryFn: api.reminders,
    enabled,
    refetchInterval: 2 * 60_000,
    refetchOnWindowFocus: true,
  });
  useEffect(() => {
    const d = rem.data;
    if (!d?.notificationsOn || !canNotify()) return;
    void currentPermission().then((p) => {
      if (p === "granted") showDue(d);
    });
  }, [rem.data]);
}

function showDue(d: Awaited<ReturnType<typeof api.reminders>>) {
  const sent = sentIds();
  // Quiet hours hold study nudges, not the prayer times you asked for.
  const fresh = d.reminders.filter(
    (r) => !sent.includes(r.id) && (!d.quiet || r.category === "prayer"),
  );
  if (!fresh.length) return;
  // Remember them first so a second tab does not repeat them.
  localStorage.setItem(SENT_KEY, JSON.stringify([...sent, ...fresh.map((r) => r.id)].slice(-60)));
  for (const r of fresh) void show(r).catch(() => undefined);
}

/** Settings: which reminders, when, quiet hours, and the browser permission (asked only here). */
export function RemindersCard() {
  const qc = useQueryClient();
  const rem = useQuery({ queryKey: ["reminders"], queryFn: api.reminders });
  const [permission, setPermission] = useState<NotificationPermission>(
    isApp() ? "default" : canNotify() ? Notification.permission : "denied",
  );
  useEffect(() => {
    if (isApp()) void currentPermission().then(setPermission);
  }, []);
  type Rem = Awaited<ReturnType<typeof api.reminders>>;
  const save = useMutation({
    mutationFn: api.setPreferences,
    // Show the change at once; the server's answer follows.
    onMutate: (p) =>
      qc.setQueryData<Rem>(["reminders"], (old) =>
        old
          ? {
              ...old,
              ...(p.notificationsOn !== undefined ? { notificationsOn: p.notificationsOn } : {}),
              settings: { ...old.settings, ...p.reminders },
            }
          : old,
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: ["reminders"] }),
  });
  const s = rem.data?.settings;
  const set = (p: Partial<ReminderSettings>) => save.mutate({ reminders: p });

  const turnOn = async () => {
    if (!canNotify()) return;
    const p = isApp()
      ? await (await native()).askNotificationPermission()
      : await Notification.requestPermission();
    setPermission(p);
    if (p === "granted") {
      save.mutate({ notificationsOn: true });
      void show({
        title: "Reminders are on",
        body: "StudyOS will nudge you like this.",
        link: "/",
      });
    }
  };

  if (!s) return null;
  const on = rem.data?.notificationsOn && permission === "granted";
  const toggle = (k: "study" | "revision" | "exam", label: string, hint: string) => (
    <label className="flex min-h-11 items-start gap-3 py-1">
      <input
        type="checkbox"
        className="mt-1 h-5 w-5"
        checked={s[k]}
        onChange={(e) => set({ [k]: e.target.checked })}
      />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
  const time = (id: keyof ReminderSettings, label: string) => (
    <div>
      <label htmlFor={`rem-${id}`} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={`rem-${id}`}
        type="time"
        value={s[id] as string}
        onChange={(e) => e.target.value && set({ [id]: e.target.value })}
        className="mt-1 min-h-11 w-full rounded-md border border-line px-2"
      />
    </div>
  );

  return (
    <Card className="mt-4">
      <h2 className="font-semibold">Reminders</h2>
      <p className="mt-1 text-sm text-muted">
        Notifications appear while StudyOS is open in a tab or installed as an app. Each one comes
        once a day at most, never in quiet hours.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {on ? (
          <>
            <span className="text-sm font-medium text-ok">Notifications are on.</span>
            <button
              className={btnSecondary}
              onClick={() => save.mutate({ notificationsOn: false })}
            >
              Turn off
            </button>
          </>
        ) : permission === "denied" ? (
          <p className="text-sm text-warn">
            {canNotify()
              ? "This browser blocks notifications for StudyOS. Allow them in the site settings (the icon left of the address), then reload."
              : "This browser cannot show notifications."}
          </p>
        ) : (
          <button className={btnPrimary} onClick={() => void turnOn()}>
            Turn on notifications
          </button>
        )}
      </div>
      <fieldset className="mt-3 min-w-0">
        <legend className="sr-only">Which reminders</legend>
        {toggle(
          "study",
          "Daily practice",
          "If today's question target is not met by the time below",
        )}
        {toggle("revision", "Mistakes due", "When mistakes are due for their 1-3-7 day revision")}
        {toggle("exam", "Exam countdown", "100, 60, 30, 14, 7, 3 and 1 days before your exam date")}
      </fieldset>
      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {time("studyTime", "Practice reminder after")}
        {time("quietStart", "Quiet from")}
        {time("quietEnd", "Quiet until")}
      </div>
      {save.error && <ErrorNote error={save.error} />}
    </Card>
  );
}
