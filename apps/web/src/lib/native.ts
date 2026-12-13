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
 */
import { BackgroundRunner } from "@capacitor/background-runner";
import { Focus } from "./focus";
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
    const link = (e.notification.extra as { link?: string } | undefined)?.link;
    if (link?.startsWith("/")) nav.go(link);
  });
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
  const onResume = async () => {
    void syncBackground();
    try {
      const s = await Focus.status();
      if (s.active && nav.path() !== "/focus") nav.go("/focus");
    } catch {
      /* focus plugin missing in an older build */
    }
  };
  void App.addListener("resume", () => void onResume());
  void onResume();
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
