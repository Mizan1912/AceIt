import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { api } from "../lib/api";
import { useReminderNotifier } from "./Reminders";
import { AiUsageBadge } from "./AiUsage";
import { ErrorNote, Loading } from "./ui";
import { SceneBackground, sceneFor } from "./Scene";
import { battleOn } from "../lib/appearance";
import { SignInGate } from "./SignIn";
import { PageTransition } from "./Transitions";
import { FxLayer } from "./Effects";
import { PhoneNav, TopNav } from "./Nav";
import { ScoutEmblem } from "./ScoutScenes";
import { ServerStatus } from "./ServerSetup";

export function Layout() {
  return (
    <SignInGate>
      <AppShell />
    </SignInGate>
  );
}

function AppShell() {
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const needsSetup = profile.data && (!profile.data.profile || !profile.data.profile.examId);
  // Adding an exam is part of setting up, so it works before a profile exists.
  const setupPath = pathname === "/setup" || pathname === "/exams/new";
  useReminderNotifier(!!profile.data?.profile?.examId);

  useEffect(() => {
    if (needsSetup && !setupPath) void navigate({ to: "/setup" });
  }, [needsSetup, setupPath, navigate]);

  // A running test needs the whole screen: hide the navigation.
  const focus = pathname.startsWith("/attempt/");

  return (
    <div className="min-h-screen">
      {/* Mocks stay still unless Battle mode is on, so nothing moves near the questions. */}
      <SceneBackground scene={sceneFor(pathname)} calm={focus && !battleOn()} />
      {!focus && (
        <header className="app-header sticky top-0 z-30 border-b border-line bg-surface">
          <div className="mx-auto flex max-w-6xl items-center gap-x-4 px-4 py-2">
            <Link to="/" className="brand-mark" aria-label="StudyOS, Today">
              <ScoutEmblem size={30} className="brand-emblem" />
              <span className="brand-word">StudyOS</span>
            </Link>
            <TopNav pathname={pathname} />
            <div className="ml-auto flex items-center gap-3 whitespace-nowrap">
              {profile.data?.profile && <AiUsageBadge />}
              {profile.data?.profile && (
                <Link to="/setup" className="nav-profile" aria-label="Setup and profile">
                  <span aria-hidden>
                    {profile.data.profile.displayName.slice(0, 1).toUpperCase()}
                  </span>
                </Link>
              )}
            </div>
          </div>
        </header>
      )}
      {!focus && <PhoneNav />}
      <ServerStatus />
      <PageTransition pathname={pathname} />
      <FxLayer />
      <main
        key={pathname.startsWith("/attempt") ? "/attempt" : pathname}
        className={`page-enter mx-auto px-4 py-6 ${focus ? "max-w-6xl" : "max-w-5xl pb-28 lg:pb-6"}`}
      >
        {pathname === "/offline" ? (
          // Offline practice must work when StudyOS cannot be reached.
          <Outlet />
        ) : (
          <>
            {profile.isLoading && <Loading />}
            {profile.error && (
              <>
                <ErrorNote error={profile.error} />
                <p className="mt-3 text-sm">
                  No connection to StudyOS?{" "}
                  <Link to="/offline" className="text-brand underline">
                    Practise offline
                  </Link>{" "}
                  with questions saved on this device.
                </p>
              </>
            )}
            {profile.data && (needsSetup && !setupPath ? null : <Outlet />)}
          </>
        )}
      </main>
    </div>
  );
}
