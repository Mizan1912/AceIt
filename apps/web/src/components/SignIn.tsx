import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { Character } from "./Cast";
import { Card, ErrorNote, btnPrimary } from "./ui";

/**
 * Shows the sign-in screen when the server asks for it (online copy of
 * StudyOS). On this PC sign-in is off, so this lets everything through.
 */
export function SignInGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["auth"], queryFn: api.authStatus, retry: false });
  useEffect(() => {
    const f = () => void qc.invalidateQueries({ queryKey: ["auth"] });
    window.addEventListener("studyos-login", f);
    return () => window.removeEventListener("studyos-login", f);
  }, [qc]);
  // If the server cannot be reached, the app's own offline handling takes over.
  if (!status.data || !status.data.required || status.data.loggedIn) return <>{children}</>;
  return <SignInPage firstRun={!status.data.passwordSet} />;
}

function SignInPage({ firstRun }: { firstRun: boolean }) {
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [token, setToken] = useState("");
  const go = useMutation({
    mutationFn: () => (firstRun ? api.setupPassword(token.trim(), password) : api.login(password)),
    onSuccess: () => void qc.invalidateQueries(),
  });
  const mismatch = firstRun && again.length > 0 && again !== password;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <Card>
        <div className="flex items-center gap-3">
          <Character id="mira" mood={go.error ? "sad" : "happy"} size={72} pose="idle" />
          <div>
            <h1 className="text-2xl">StudyOS</h1>
            <p className="text-sm text-muted">
              {firstRun ? "Choose your password to finish setting up." : "Sign in to continue."}
            </p>
          </div>
        </div>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!mismatch) go.mutate();
          }}
        >
          {firstRun && (
            <label className="block text-sm">
              <span className="font-medium">Setup code</span>
              <span className="block text-xs text-muted">
                The STUDYOS_SETUP_TOKEN you saved in the server's secrets.
              </span>
              <input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                autoComplete="off"
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-3"
                required
              />
            </label>
          )}
          <label className="block text-sm">
            <span className="font-medium">{firstRun ? "New password" : "Password"}</span>
            {firstRun && (
              <span className="block text-xs text-muted">
                At least 12 characters. A short sentence works well.
              </span>
            )}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={firstRun ? "new-password" : "current-password"}
              minLength={firstRun ? 12 : 1}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-3"
              required
            />
          </label>
          {firstRun && (
            <label className="block text-sm">
              <span className="font-medium">Type it again</span>
              <input
                type="password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                autoComplete="new-password"
                className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface px-3"
                required
              />
              {mismatch && (
                <span className="mt-1 block text-xs text-bad">The two passwords differ.</span>
              )}
            </label>
          )}
          <button className={`${btnPrimary} min-h-11 w-full`} disabled={go.isPending || mismatch}>
            {firstRun ? "Save password and open StudyOS" : "Sign in"}
          </button>
          {go.error && <ErrorNote error={go.error} />}
        </form>
      </Card>
    </main>
  );
}

/** Sign out and change password, shown in Setup only when sign-in is on. */
export function AccountCard() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["auth"], queryFn: api.authStatus, retry: false });
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const change = useMutation({
    mutationFn: () => api.changePassword(current, next),
    onSuccess: () => {
      setCurrent("");
      setNext("");
    },
  });
  const out = useMutation({ mutationFn: api.logout, onSuccess: () => void qc.invalidateQueries() });
  if (!status.data?.required) return null;
  return (
    <Card className="mt-4" id="account">
      <h2 className="font-semibold">Sign-in</h2>
      <form
        className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          change.mutate();
        }}
      >
        <label className="text-sm">
          <span className="sr-only">Current password</span>
          <input
            type="password"
            placeholder="Current password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            className="min-h-11 w-full rounded-md border border-line bg-surface px-3"
            required
          />
        </label>
        <label className="text-sm">
          <span className="sr-only">New password</span>
          <input
            type="password"
            placeholder="New password (12+ characters)"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            minLength={12}
            className="min-h-11 w-full rounded-md border border-line bg-surface px-3"
            required
          />
        </label>
        <button className={btnPrimary} disabled={change.isPending}>
          Change password
        </button>
      </form>
      {change.isSuccess && (
        <p className="mt-1 text-sm text-ok">Password changed. Other devices are signed out.</p>
      )}
      {change.error && <ErrorNote error={change.error} />}
      <button className="mt-3 min-h-11 text-sm underline" onClick={() => out.mutate()}>
        Sign out on this device
      </button>
    </Card>
  );
}
