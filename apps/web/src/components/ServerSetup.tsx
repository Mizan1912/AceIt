import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  isApp,
  normaliseAddress,
  serverAddress,
  setAppToken,
  setServerAddress,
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

/**
 * Android app: a strip at the top when the server cannot be reached.
 * Offline practice keeps working from the questions saved on the phone.
 */
export function ServerStatus() {
  const [down, setDown] = useState(false);
  useEffect(() => {
    if (!isApp()) return;
    let stop = false;
    const ping = async () => {
      const problem = navigator.onLine ? await check(serverAddress()) : "offline";
      if (!stop) setDown(!!problem);
    };
    void ping();
    const t = setInterval(() => void ping(), 60_000);
    window.addEventListener("online", ping);
    window.addEventListener("offline", ping);
    return () => {
      stop = true;
      clearInterval(t);
      window.removeEventListener("online", ping);
      window.removeEventListener("offline", ping);
    };
  }, []);
  if (!down) return null;
  return (
    <div role="status" className="server-down">
      <span>Can't reach your server. Saved offline questions still work.</span>
      <Link to="/offline" className={`${btnSecondary} min-h-11`}>
        Practise offline
      </Link>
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
