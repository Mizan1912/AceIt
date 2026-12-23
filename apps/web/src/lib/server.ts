/**
 * Where the app finds its server.
 *
 * - In a browser the web app comes from the server itself, so API paths stay
 *   relative ("/api/...") and the sign-in cookie does the rest.
 * - In the Android app the pages ship inside the app (https://localhost), so
 *   every API call goes to the server address you typed on first run, and the
 *   session travels as a token kept on the phone ("Authorization: Bearer").
 */
const KEY_SERVER = "aceit.server";
const KEY_TOKEN = "aceit.token";

type CapacitorGlobal = { isNativePlatform?: () => boolean };
export const isApp = () =>
  typeof window !== "undefined" &&
  !!(window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor?.isNativePlatform?.();

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      /* storage blocked: the app asks again next time */
    }
  },
};

/** "aceit.onrender.com" → "https://aceit.onrender.com" (no trailing slash). */
export function normaliseAddress(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  // A laptop on your own Wi-Fi (192.168.x.x and friends) speaks plain http.
  const lan = /^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
  if (!/^https?:\/\//i.test(s)) s = `${lan.test(s) ? "http" : "https"}://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && !lan.test(u.hostname)) return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

export const serverAddress = () => (isApp() ? (store.get(KEY_SERVER) ?? "") : "");
export const setServerAddress = (a: string | null) => store.set(KEY_SERVER, a);
/** The Android app needs a server address before anything else. */
export const needsServerAddress = () => isApp() && !store.get(KEY_SERVER);

export const appToken = () => (isApp() ? store.get(KEY_TOKEN) : null);
export const setAppToken = (t: string | null | undefined) => store.set(KEY_TOKEN, t ?? null);

/** Full URL for an API path ("/api/..."). */
export const apiUrl = (path: string) => `${serverAddress()}${path}`;

/** Headers that identify the app and carry its session (none needed in a browser). */
export function sessionHeaders(): Record<string, string> {
  const t = appToken();
  return isApp() ? { "x-studyos-app": "1", ...(t ? { authorization: `Bearer ${t}` } : {}) } : {};
}

/** A picture or video from the server, for <img>/<video> (which cannot send headers). */
export function mediaUrl(path: string): string {
  if (!isApp() || !path.startsWith("/api/")) return path;
  const t = appToken();
  return `${serverAddress()}${path}${t ? `${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(t)}` : ""}`;
}

/**
 * The free server sleeps when nobody uses it and takes up to about a minute to
 * wake. Ask /api/health again and again (up to ~90 s) until it answers, telling
 * the screen what is happening ("aceit-server" event: "waking" | "up" | "down").
 * One wake at a time: callers share the same attempt.
 */
let waking: Promise<boolean> | null = null;
export type ServerState = "waking" | "up" | "down";
const say = (s: ServerState) =>
  window.dispatchEvent(new CustomEvent<ServerState>("aceit-server", { detail: s }));

export function wakeServer(): Promise<boolean> {
  if (waking) return waking;
  waking = (async () => {
    say("waking");
    const until = Date.now() + 90_000;
    while (Date.now() < until) {
      try {
        const res = await fetch(apiUrl("/api/health"), {
          cache: "no-store",
          signal: AbortSignal.timeout(30_000),
        });
        if (res.ok) {
          say("up");
          return true;
        }
      } catch {
        /* still asleep, or no internet: try again */
      }
      await new Promise((r) => setTimeout(r, 3000));
    }
    say("down");
    return false;
  })().finally(() => {
    waking = null;
  });
  return waking;
}
