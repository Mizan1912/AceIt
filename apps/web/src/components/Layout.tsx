import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useReminderNotifier } from "./Reminders";
import { AiUsageBadge } from "./AiUsage";
import { ErrorNote, Loading } from "./ui";
import { SceneBackground, sceneFor } from "./Scene";
import { battleOn } from "../lib/appearance";
import { SignInGate } from "./SignIn";
import { PageTransition } from "./Transitions";
import { FxLayer } from "./Effects";

const NAV = [
  { to: "/", label: "Today" },
  { to: "/exam", label: "My exam" },
  { to: "/syllabus", label: "Syllabus" },
  { to: "/plan", label: "Plan" },
  { to: "/intel", label: "Exam intelligence" },
  { to: "/papers", label: "Past papers" },
  { to: "/mistakes", label: "Mistakes" },
  { to: "/cards", label: "Flashcards" },
  { to: "/progress", label: "Progress" },
  { to: "/tutor", label: "AI tutor" },
] as const;
/** Used less often: under "More" on wide screens, listed after the rest in the phone menu. */
const MORE = [
  { to: "/bank", label: "Question bank" },
  { to: "/skills", label: "Skill tree" },
  { to: "/news", label: "Current affairs" },
  { to: "/library", label: "Library" },
  { to: "/docs", label: "Ask my PDF" },
  { to: "/history", label: "History" },
  { to: "/content", label: "Content" },
  { to: "/offline", label: "Offline" },
] as const;
const linkClass =
  "flex min-h-11 items-center rounded-md px-3 text-sm text-muted hover:bg-canvas md:min-h-0 md:py-1.5";
const activeClass = { className: "bg-blue-50 !text-brand font-medium" };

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
  const [menu, setMenu] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => {
    setMenu(false);
    setMore(false);
  }, [pathname]);
  useEffect(() => {
    if (!more) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [more]);
  const inMore = MORE.some((m) => pathname.startsWith(m.to));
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
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 md:py-3">
            <Link to="/" className="font-display text-lg font-semibold text-brand">
              StudyOS
            </Link>
            {profile.data?.profile && (
              <span className="md:ml-auto">
                <AiUsageBadge />
              </span>
            )}
            <button
              className="ml-auto inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-line px-3 text-sm md:hidden"
              aria-expanded={menu}
              aria-controls="main-nav"
              onClick={() => setMenu((m) => !m)}
            >
              {menu ? "Close" : "Menu"}
            </button>
            <nav
              id="main-nav"
              aria-label="Main"
              className={`${menu ? "flex" : "hidden"} w-full flex-col gap-1 pb-2 md:flex md:w-auto md:flex-row md:flex-wrap md:pb-0`}
            >
              {NAV.map((n) => (
                <Link
                  key={n.to}
                  to={n.to}
                  activeOptions={{ exact: n.to === "/" }}
                  className={linkClass}
                  activeProps={activeClass}
                >
                  {n.label}
                </Link>
              ))}
              {/* Phone menu: everything in one list. */}
              {MORE.map((n) => (
                <Link
                  key={n.to}
                  to={n.to}
                  className={`${linkClass} md:hidden`}
                  activeProps={activeClass}
                >
                  {n.label}
                </Link>
              ))}
              <div className="relative hidden md:block">
                <button
                  type="button"
                  aria-expanded={more}
                  aria-controls="more-nav"
                  onClick={() => setMore((m) => !m)}
                  className={`${linkClass} ${inMore ? "bg-blue-50 font-medium !text-brand" : ""}`}
                >
                  More ▾
                </button>
                {more && (
                  <div
                    id="more-nav"
                    className="absolute right-0 z-20 mt-1 flex w-44 flex-col rounded-md border border-line bg-surface p-1 shadow-md"
                  >
                    {MORE.map((n) => (
                      <Link
                        key={n.to}
                        to={n.to}
                        className="flex min-h-11 items-center rounded-md px-3 text-sm text-muted hover:bg-canvas"
                        activeProps={activeClass}
                      >
                        {n.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </nav>
            {profile.data?.profile && (
              <Link
                to="/setup"
                className="hidden text-sm text-muted hover:underline md:ml-auto md:inline"
              >
                {profile.data.profile.displayName}
              </Link>
            )}
          </div>
        </header>
      )}
      <PageTransition pathname={pathname} />
      <FxLayer />
      <main
        key={pathname.startsWith("/attempt") ? "/attempt" : pathname}
        className={`page-enter mx-auto px-4 py-6 ${focus ? "max-w-6xl" : "max-w-5xl"}`}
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
