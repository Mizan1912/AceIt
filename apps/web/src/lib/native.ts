/**
 * Android app only (Capacitor): phone features the web page cannot do itself.
 * Loaded lazily, so the browser version never downloads this code.
 *
 * - Back button: goes back a page; on Today it leaves the app.
 * - Status bar: matches the dark Scout colours.
 * - Splash screen: hidden once the app has drawn.
 * - Effects: phones with few cores or little memory start on Light effects
 *   (still scenes), which you can switch back to Full in Setup → Appearance.
 * - Notifications: real Android notifications (Local Notifications plugin),
 *   in three channels you can tune in Android settings: Prayer (with the
 *   prayer sound), Exam Radar, Study reminders.
 * - Background check (Background Runner, public/runners/background.js): every
 *   ~30 minutes, also with the app closed, it asks your server for prayer
 *   times, Exam Radar changes and reminders.
 * - Shortcuts (long-press the icon) and aceit:// links open the right page.
 * - Focus mode: when it pulls you back from another app, you land on /focus.
 * - App lock (Setup → Phone): fingerprint, face or screen lock when you open the app.
 * - Share to AceIt: text or a picture shared from another app opens in the AI tutor.
 * - Home-screen widget: days to the exam and today's goal, refreshed when the app opens.
 * - Quick question: once a day a question arrives as a notification; type A–D to answer.
 */
import { BackgroundRunner } from "@capacitor/background-runner";
import { Focus } from "./focus";
import { LOCK_KEY, Phone, QUICK_KEY, SHARED_KEY, type Shared } from "./phone";
import { api } from "./api";
import { appToken, serverAddress } from "./server";
import { App } from "@capacitor/app";
import { Keyboard, KeyboardResize } from "@capacitor/keyboard";
import { LocalNotifications } from "@capacitor/local-notifications";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";

type Nav = { back: () => void; go: (to: string) => void; path: () => string };

export async function startNative(nav: Nav) {
  // Low-end phones: start on Light effects unless you already chose.
  try {
    const cores = navigator.hardwareConcurrency ?? 8;
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    if (!localStorage.getItem("studyos.fx") && (cores <= 4 || mem <= 3)) {
      localStorage.setItem("studyos.fx", "light");
      document.documentElement.dataset.fx = "light";
    }
  } catch {
    /* keep Full */
  }
  await Promise.allSettled([
    StatusBar.setStyle({ style: Style.Dark }),
    StatusBar.setBackgroundColor({ color: "#14110d" }),
    StatusBar.setOverlaysWebView({ overlay: false }),
    Keyboard.setResizeMode({ mode: KeyboardResize.Body }),
    Keyboard.setScroll({ isDisabled: false }),
  ]);
  void App.addListener("backButton", ({ canGoBack }) => {
    if (nav.path() === "/" || !canGoBack) void App.minimizeApp();
    else nav.back();
  });
  void LocalNotifications.addListener("localNotificationActionPerformed", (e) => {
    const extra = e.notification.extra as { link?: string; quick?: string } | undefined;
    if (extra?.quick) {
      const pick = /^[a-e]$/i.test((e.inputValue ?? "").trim())
        ? e.inputValue!.trim().toUpperCase()
        : "";
      nav.go(`/quick?q=${encodeURIComponent(extra.quick)}${pick ? `&pick=${pick}` : ""}`);
      return;
    }
    if (extra?.link?.startsWith("/")) nav.go(extra.link);
  });
  void LocalNotifications.registerActionTypes({
    types: [
      {
        id: "quick",
        actions: [
          {
            id: "answer",
            title: "Answer",
            input: true,
            inputButtonTitle: "Send",
            inputPlaceholder: "A, B, C or D",
          },
        ],
      },
    ],
  }).catch(() => undefined);
  // Shared from another app: open it in the AI tutor.
  const openShared = (sh?: Shared) => {
    if (!sh || (!sh.text && !sh.image)) return;
    sessionStorage.setItem(SHARED_KEY, JSON.stringify(sh));
    nav.go("/tutor?shared=1");
  };
  void Phone.takeShared()
    .then((r) => openShared(r.shared))
    .catch(() => undefined);
  void Phone.addListener("shared", (sh) => {
    openShared(sh);
    void Phone.takeShared().catch(() => undefined);
  }).catch(() => undefined);
  setTimeout(() => void SplashScreen.hide(), 300);

  void Promise.allSettled([
    LocalNotifications.createChannel({
      id: "prayer",
      name: "Prayer times",
      description: "A call at each prayer time",
      importance: 5,
      sound: "prayer_chime.wav",
      vibration: true,
      visibility: 1,
    }),
    LocalNotifications.createChannel({ id: "radar", name: "Exam Radar", importance: 4 }),
    LocalNotifications.createChannel({ id: "study", name: "Study reminders", importance: 3 }),
  ]);
  // Android 13+: prayer calls and alerts need the notification permission (asked once).
  void LocalNotifications.checkPermissions().then((p) =>
    p.display === "prompt" ? LocalNotifications.requestPermissions() : p,
  );
  void syncBackground();

  // Long-press shortcuts and aceit://page links.
  void App.addListener("appUrlOpen", ({ url }) => {
    const m = /^aceit:\/\/([a-z/-]*)/i.exec(url);
    if (m) nav.go(`/${m[1]}`);
  });
  // Coming back to the app: refresh the background check; during focus, show the timer.
  let hiddenAt = Date.now();
  void App.addListener("pause", () => {
    hiddenAt = Date.now();
  });
  const onResume = async () => {
    // Locked when you come back after more than half a minute away.
    if (Date.now() - hiddenAt > 30_000 || document.getElementById("aceit-lock")) void lockIfOn();
    void syncBackground();
    void refreshWidget();
    void scheduleQuickQuestion();
    try {
      const s = await Focus.status();
      if (s.active && nav.path() !== "/focus") nav.go("/focus");
    } catch {
      /* focus plugin missing in an older build */
    }
  };
  void App.addListener("resume", () => void onResume());
  hiddenAt = 0;
  void onResume();
}

let unlocking = false;
/** Cover the app until the fingerprint, face or screen lock says it is you. */
export async function lockIfOn() {
  if (localStorage.getItem(LOCK_KEY) !== "on" || unlocking) return;
  let cover = document.getElementById("aceit-lock");
  if (!cover) {
    cover = document.createElement("div");
    cover.id = "aceit-lock";
    cover.setAttribute("role", "dialog");
    cover.setAttribute("aria-label", "AceIt is locked");
    cover.style.cssText =
      "position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#14110d;color:#f1e6d2;font:16px system-ui";
    const p = document.createElement("p");
    p.textContent = "AceIt is locked";
    const b = document.createElement("button");
    b.textContent = "Unlock";
    b.style.cssText =
      "min-height:48px;padding:0 24px;border-radius:10px;border:1px solid #e0a458;background:#e0a458;color:#14110d;font-weight:600";
    b.onclick = () => void lockIfOn();
    cover.append(p, b);
    document.body.append(cover);
  }
  unlocking = true;
  try {
    const r = await Phone.unlock({ reason: "Use your fingerprint, face or screen lock" });
    if (r.ok) cover.remove();
  } catch {
    cover.remove(); // the phone has no lock set up: nothing to check against
  } finally {
    unlocking = false;
  }
}

/** Home-screen widget: days to the exam and today's goal. */
async function refreshWidget() {
  try {
    const t = await api.today();
    await Phone.setWidget({
      title: "AceIt",
      line1:
        t.daysLeft === null ? "Set your exam date in AceIt" : `${t.daysLeft} days to your exam`,
      line2: `Today: ${t.answeredToday} of ${t.dailyTarget} questions${t.streak ? ` · ${t.streak}-day streak` : ""}`,
    });
  } catch {
    /* offline or older app build */
  }
}

const QUICK_ID = 424242;
/** Quick question: one notification a day at 7 pm with a question to answer from the shade. */
export async function scheduleQuickQuestion() {
  try {
    if (localStorage.getItem(QUICK_KEY) !== "on") {
      await LocalNotifications.cancel({ notifications: [{ id: QUICK_ID }] });
      return;
    }
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.some((n) => n.id === QUICK_ID)) return;
    const { question: q } = await api.quickQuestion();
    if (!q) return;
    const at = new Date();
    at.setHours(19, 0, 0, 0);
    if (at.getTime() < Date.now() + 60_000) at.setDate(at.getDate() + 1);
    const plain = q.stem.replace(/__|\*\*|<\/?u>/g, "");
    const choices = q.options.map((o) => `${o.key}) ${o.text}`).join("\n");
    await LocalNotifications.schedule({
      notifications: [
        {
          id: QUICK_ID,
          channelId: "study",
          title: "Quick question",
          body: plain.slice(0, 120),
          largeBody: `${plain}\n\n${choices}`,
          actionTypeId: "quick",
          extra: { quick: q.id },
          schedule: { at, allowWhileIdle: true },
        },
      ],
    });
  } catch {
    /* no permission yet or offline: tried again next time */
  }
}

/** Give the background check the server address and sign-in, then run it once now. */
export async function syncBackground() {
  const label = "app.aceit.study.check";
  try {
    await BackgroundRunner.dispatchEvent({
      label,
      event: "configure",
      details: { server: serverAddress(), token: appToken() ?? "" },
    });
    await BackgroundRunner.dispatchEvent({ label, event: "check", details: {} });
  } catch {
    /* not signed in yet, or offline: the next run tries again */
  }
}

export async function notificationPermission(): Promise<NotificationPermission> {
  const p = await LocalNotifications.checkPermissions();
  return p.display === "granted" ? "granted" : p.display === "denied" ? "denied" : "default";
}

export async function askNotificationPermission(): Promise<NotificationPermission> {
  const p = await LocalNotifications.requestPermissions();
  return p.display === "granted" ? "granted" : "denied";
}

let nextId = Math.floor(Date.now() / 1000) % 1_000_000;
export async function showNotification(title: string, body: string, link: string) {
  await LocalNotifications.schedule({
    notifications: [
      {
        id: nextId++,
        title,
        body,
        extra: { link },
        schedule: { at: new Date(Date.now() + 300), allowWhileIdle: true },
      },
    ],
  });
}
