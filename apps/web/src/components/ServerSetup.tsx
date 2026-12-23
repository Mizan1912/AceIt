import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  isApp,
  normaliseAddress,
  serverAddress,
  setAppToken,
  setServerAddress,
  wakeServer,
  type ServerState,
} from "../lib/server";
import { Character } from "./Cast";
import { Card, btnPrimary, btnSecondary } from "./ui";

/** Ask the server at this address whether it is an AceIt server. */
async function check(address: string): Promise<string | null> {
  const lan = address.startsWith("http://");
  try {
    const res = await fetch(`${address}/api/health`, { signal: AbortSignal.timeout(75_000) });
    const json = (await res.json()) as { ok?: boolean };
    return res.ok && json.ok ? null : "That address answered, but it is not an AceIt server.";
  } catch {
    return lan
      ? "Can't reach your laptop. Check: the phone and laptop are on the same Wi-Fi, the laptop is awake with AceIt running, and the address (it changes if your Wi-Fi gives the laptop a new one: run ipconfig)."
      : "Can't reach that address. Check the spelling and your internet. A sleeping free server can take a minute to wake: try again.";
  }
}

/**
 * Android app, first run (and Setup → Server address): where is your server?
 * Form pattern: one labelled field, one action.
 */
export function ServerAddressForm({ onSaved }: { onSaved: () => void }) {
  const [value, setValue] = useState(serverAddress().replace(/^https?:\/\//, ""));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const address = normaliseAddress(value);
    if (!address) {
      setError(
        "Type an address like aceit-xxxx.onrender.com, or your laptop's like 192.168.1.10:5173.",
      );
      return;
    }
    setBusy(true);
    setError(null);
    const problem = await check(address);
    setBusy(false);
    if (problem) return setError(problem);
    if (address !== serverAddress()) setAppToken(null);
    setServerAddress(address);
    onSaved();
  };
  return (
    <form
      className="mt-4 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className="block text-sm">
        <span className="font-medium">Server address</span>
        <span className="block text-xs text-muted">
          Online server: the address Render gave you, like aceit-xxxx.onrender.com. Your laptop on
          the same Wi-Fi: its address and port, like 192.168.1.10:5173.
        </span>
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="url"
          className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-3"
          required
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      <button type="submit" className={`${btnPrimary} min-h-11 w-full`} disabled={busy}>
        {busy ? "Connecting… (a sleeping server takes up to a minute)" : "Connect to my server"}
      </button>
    </form>
  );
}

export function ServerSetupPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <Card>
        <div className="flex items-center gap-3">
          <Character id="aya" mood="happy" size={72} pose="idle" />
          <div>
            <h1 className="text-2xl">Welcome to AceIt</h1>
            <p className="text-sm text-muted">One step: connect the app to your server.</p>
          </div>
        </div>
        <ServerAddressForm onSaved={() => window.location.reload()} />
      </Card>
    </main>
  );
}

export const HELP_URL = "https://github.com/Mizan1912/AceIt/blob/main/docs/TROUBLESHOOTING.md";

/**
 * A strip at the top while the server is waking up (the free server sleeps
 * when unused and needs up to a minute), or when it cannot be reached at all.
 * The app checks when it opens and when you come back to it; every request
 * that fails also waits for the server and tries again (lib/api.ts).
 * Offline practice keeps working from the questions saved on the phone.
 */
export function ServerStatus() {
  const [state, setState] = useState<ServerState>("up");
  useEffect(() => {
    const on = (e: Event) => setState((e as CustomEvent<ServerState>).detail);
    window.addEventListener("aceit-server", on);
    if (!isApp()) return () => window.removeEventListener("aceit-server", on);
    const ping = () => {
      if (!navigator.onLine) return setState("down");
      void wakeServer();
    };
    const back = () => {
      if (document.visibilityState === "visible") ping();
    };
    ping();
    const t = setInterval(ping, 5 * 60_000);
    window.addEventListener("online", ping);
    window.addEventListener("offline", ping);
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      window.removeEventListener("aceit-server", on);
      window.removeEventListener("online", ping);
      window.removeEventListener("offline", ping);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);
  if (state === "up") return null;
  if (state === "waking")
    return (
      <div role="status" className="server-down">
        <span>Waking your server… this takes up to a minute after it has slept.</span>
      </div>
    );
  return (
    <div role="status" className="server-down">
      <span>
        {navigator.onLine
          ? "Can't reach your server right now. Saved offline questions still work."
          : "No internet on this phone. Saved offline questions still work."}
      </span>
      <span className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${btnPrimary} min-h-11`}
          onClick={() => void wakeServer().then((ok) => ok && window.location.reload())}
        >
          Try again
        </button>
        <a href={HELP_URL} target="_blank" rel="noreferrer" className={`${btnSecondary} min-h-11`}>
          Help: steps to fix
        </a>
        <Link to="/offline" className={`${btnSecondary} min-h-11`}>
          Practise offline
        </Link>
      </span>
    </div>
  );
}

/** Setup, Android app only: change which server the app talks to. */
export function ServerAddressCard() {
  const [open, setOpen] = useState(false);
  if (!isApp()) return null;
  return (
    <Card className="mt-4">
      <h2 className="font-semibold">Server address</h2>
      <p className="mt-1 text-sm text-muted">
        This app talks to <span className="break-all font-medium">{serverAddress()}</span>.
      </p>
      {open ? (
        <ServerAddressForm onSaved={() => window.location.reload()} />
      ) : (
        <button
          type="button"
          className={`${btnSecondary} mt-3 min-h-11`}
          onClick={() => setOpen(true)}
        >
          Change server address
        </button>
      )}
    </Card>
  );
}
