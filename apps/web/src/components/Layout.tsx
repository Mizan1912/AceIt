import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { api } from "../lib/api";
import { ErrorNote, Loading } from "./ui";

const NAV = [
  { to: "/", label: "Home" },
  { to: "/exam", label: "My exam" },
  { to: "/syllabus", label: "Syllabus" },
  { to: "/mistakes", label: "Mistakes" },
  { to: "/history", label: "History" },
  { to: "/content", label: "Content" },
] as const;

export function Layout() {
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const needsSetup = profile.data && (!profile.data.profile || !profile.data.profile.examId);

  useEffect(() => {
    if (needsSetup && pathname !== "/setup") void navigate({ to: "/setup" });
  }, [needsSetup, pathname, navigate]);

  // A running test needs the whole screen: hide the navigation.
  const focus = pathname.startsWith("/attempt/");

  return (
    <div className="min-h-screen">
      {!focus && (
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
            <Link to="/" className="text-lg font-semibold text-brand">
              StudyOS
            </Link>
            <nav aria-label="Main" className="flex flex-wrap gap-1">
              {NAV.map((n) => (
                <Link
                  key={n.to}
                  to={n.to}
                  activeOptions={{ exact: n.to === "/" }}
                  className="rounded-md px-3 py-1.5 text-sm text-muted hover:bg-canvas"
                  activeProps={{ className: "bg-blue-50 !text-brand font-medium" }}
                >
                  {n.label}
                </Link>
              ))}
            </nav>
            {profile.data?.profile && (
              <Link to="/setup" className="ml-auto text-sm text-muted hover:underline">
                {profile.data.profile.displayName}
              </Link>
            )}
          </div>
        </header>
      )}
      <main className={`mx-auto px-4 py-6 ${focus ? "max-w-6xl" : "max-w-5xl"}`}>
        {profile.isLoading && <Loading />}
        {profile.error && <ErrorNote error={profile.error} />}
        {profile.data && (needsSetup && pathname !== "/setup" ? null : <Outlet />)}
      </main>
    </div>
  );
}
