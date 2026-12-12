import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useReminderNotifier } from "./Reminders";
import { ErrorNote, Loading } from "./ui";

const NAV = [
  { to: "/", label: "Today" },
  { to: "/exam", label: "My exam" },
  { to: "/syllabus", label: "Syllabus" },
  { to: "/bank", label: "Question bank" },
  { to: "/mistakes", label: "Mistakes" },
  { to: "/plan", label: "Plan" },
  { to: "/progress", label: "Progress" },
  { to: "/history", label: "History" },
  { to: "/content", label: "Content" },
  { to: "/tutor", label: "AI tutor" },
  { to: "/docs", label: "Ask my PDF" },
  { to: "/library", label: "Library" },
  { to: "/offline", label: "Offline" },
] as const;

export function Layout() {
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [pathname]);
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
      {!focus && (
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 md:py-3">
            <Link to="/" className="text-lg font-semibold text-brand">
              StudyOS
            </Link>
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
                  className="flex min-h-11 items-center rounded-md px-3 text-sm text-muted hover:bg-canvas md:min-h-0 md:py-1.5"
                  activeProps={{ className: "bg-blue-50 !text-brand font-medium" }}
                >
                  {n.label}
                </Link>
              ))}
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
      <main className={`mx-auto px-4 py-6 ${focus ? "max-w-6xl" : "max-w-5xl"}`}>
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
