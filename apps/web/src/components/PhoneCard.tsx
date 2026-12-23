import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Card } from "./ui";
import { isApp } from "../lib/server";
import { LOCK_KEY, Phone, QUICK_KEY } from "../lib/phone";

/** Setup → Phone (Android app only): app lock and the daily quick question. */
export function PhoneCard() {
  const [lock, setLock] = useState(() => localStorage.getItem(LOCK_KEY) === "on");
  const [quick, setQuick] = useState(() => localStorage.getItem(QUICK_KEY) === "on");
  const [note, setNote] = useState<string | null>(null);
  const can = useQuery({
    queryKey: ["phone", "lock"],
    queryFn: () => Phone.lockAvailable(),
    enabled: isApp(),
    retry: false,
  });
  if (!isApp()) return null;
  const toggleLock = async (on: boolean) => {
    setNote(null);
    if (on) {
      // Check once now, so you know it works before it guards the app.
      const r = await Phone.unlock({ reason: "Turn on the app lock" }).catch(() => ({
        ok: false,
        message: "This phone has no fingerprint, face or screen lock set up.",
      }));
      if (!r.ok) {
        setNote(r.message ?? "Not turned on.");
        return;
      }
    }
    localStorage.setItem(LOCK_KEY, on ? "on" : "off");
    setLock(on);
  };
  const toggleQuick = async (on: boolean) => {
    localStorage.setItem(QUICK_KEY, on ? "on" : "off");
    setQuick(on);
    const { scheduleQuickQuestion } = await import("../lib/native");
    await scheduleQuickQuestion();
  };
  return (
    <Card className="mt-4">
      <h2 className="font-medium">Phone</h2>
      <label className="mt-3 flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={lock}
          disabled={can.data?.available === false}
          onChange={(e) => void toggleLock(e.target.checked)}
        />
        <span>
          Lock AceIt with your fingerprint, face or screen lock
          {can.data?.available === false && (
            <span className="block text-xs text-muted">
              Set up a screen lock in Android settings first.
            </span>
          )}
        </span>
      </label>
      {note && <p className="mt-1 text-xs text-warn">{note}</p>}
      <label className="mt-2 flex min-h-11 items-center gap-3 text-sm">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={quick}
          onChange={(e) => void toggleQuick(e.target.checked)}
        />
        <span>
          A quick question every day at 7 pm
          <span className="block text-xs text-muted">
            Open the notification, tap Answer and type A, B, C or D.
          </span>
        </span>
      </label>
      <p className="mt-3 text-xs text-muted">
        Home-screen widget: long-press your home screen, tap Widgets, find AceIt. Share a question
        from any app (Share → AceIt) and it opens in the AI tutor.
      </p>
    </Card>
  );
}
