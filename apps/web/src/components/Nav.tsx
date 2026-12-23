/**
 * Navigation, kept small on purpose: five main places (Today, Practise,
 * Tests, Mistakes, Progress) in the laptop top bar and the phone bottom bar,
 * and one "More" menu with a few plain groups. Rarely used tools sit behind
 * "Show tools" inside More, so nothing is lost but little is in the way.
 * Styled per world in index.css (.nav-*); all targets are at least 44 px.
 */
import { Link, useLocation } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";

type Item = { to: string; label: string; icon: IconName; also?: string[] };
/** The five main places. "also" lists pages that count as being there. */
export const PRIMARY: Item[] = [
  { to: "/", label: "Today", icon: "home" },
  { to: "/syllabus", label: "Practise", icon: "list", also: ["/topic", "/chapter", "/cards"] },
  { to: "/exam", label: "Tests", icon: "sword", also: ["/papers", "/attempt"] },
  { to: "/mistakes", label: "Mistakes", icon: "flame" },
  { to: "/progress", label: "Progress", icon: "chart", also: ["/skills", "/history"] },
];
/** Everything else, in "More". */
export const GROUPS: { title: string; items: Item[]; tools?: boolean }[] = [
  {
    title: "Study",
    items: [
      { to: "/plan", label: "My plan", icon: "map" },
      { to: "/focus", label: "Focus mode", icon: "clock" },
      { to: "/cards", label: "Flashcards", icon: "cards" },
      { to: "/papers", label: "Past papers", icon: "scroll" },
      { to: "/tutor", label: "AI tutor", icon: "spark" },
    ],
  },
  {
    title: "Know the exam",
    items: [
      { to: "/intel", label: "What papers ask", icon: "eye" },
      { to: "/skills", label: "Skill tree", icon: "tree" },
      { to: "/news", label: "Current affairs", icon: "news" },
    ],
  },
  {
    title: "My files",
    items: [
      { to: "/library", label: "Library", icon: "book" },
      { to: "/docs", label: "Notes & files", icon: "doc" },
    ],
  },
  {
    title: "Tools",
    tools: true,
    items: [
      { to: "/setup", label: "Setup", icon: "gear" },
      { to: "/history", label: "History", icon: "clock" },
      { to: "/intel/groups", label: "Chapter groups", icon: "list" },
      { to: "/bank", label: "Question bank", icon: "box" },
      { to: "/content", label: "Content", icon: "box" },
      { to: "/offline", label: "Offline", icon: "cloud" },
    ],
  },
];
const MORE_ITEMS = GROUPS.flatMap((g) => g.items);

const under = (pathname: string, to: string) =>
  to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);
const isActive = (pathname: string, i: Item) =>
  under(pathname, i.to) || (i.also ?? []).some((a) => under(pathname, a));
const primaryHere = (pathname: string) => PRIMARY.some((i) => isActive(pathname, i));

/** The groups inside More; tools stay folded until asked for (or you are on one). */
function MoreGroups({ pathname, link }: { pathname: string; link: string }) {
  const onTool = GROUPS.some((g) => g.tools && g.items.some((i) => isActive(pathname, i)));
  const [tools, setTools] = useState(onTool);
  return (
    <>
      {GROUPS.map((g) =>
        g.tools && !tools ? (
          <button
            key={g.title}
            type="button"
            className={`${link} nav-show-tools`}
            aria-expanded={false}
            onClick={() => setTools(true)}
          >
            <Icon name="gear" />
            Show tools and settings
          </button>
        ) : (
          <section key={g.title}>
            <p className="nav-group">{g.title}</p>
            <div className={link === "nav-drawer-link" ? "grid grid-cols-2 gap-2" : ""}>
              {g.items.map((i) => (
                <Link key={i.to} to={i.to} className={link} data-active={isActive(pathname, i)}>
                  <Icon name={i.icon} />
                  {i.label}
                </Link>
              ))}
            </div>
          </section>
        ),
      )}
    </>
  );
}

export function TopNav({ pathname }: { pathname: string }) {
  const [more, setMore] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setMore(false), [pathname]);
  useEffect(() => {
    if (!more) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    const click = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMore(false);
    window.addEventListener("keydown", key);
    window.addEventListener("mousedown", click);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("mousedown", click);
    };
  }, [more]);
  const inMore = !primaryHere(pathname) && MORE_ITEMS.some((i) => isActive(pathname, i));
  return (
    <nav aria-label="Main" className="nav-top hidden lg:flex">
      {PRIMARY.map((i) => (
        <Link key={i.to} to={i.to} className="nav-link" data-active={isActive(pathname, i)}>
          <Icon name={i.icon} size={16} />
          {i.label}
        </Link>
      ))}
      <div className="relative" ref={box}>
        <button
          type="button"
          className="nav-link"
          data-active={inMore}
          aria-expanded={more}
          aria-controls="more-nav"
          onClick={() => setMore((m) => !m)}
        >
          More <Icon name="down" size={14} />
        </button>
        {more && (
          <div id="more-nav" className="nav-menu">
            <MoreGroups pathname={pathname} link="nav-menu-link" />
          </div>
        )}
      </div>
    </nav>
  );
}

/** Phone: the same five places as bottom tabs, plus the "More" drawer. */
export function PhoneNav() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const back = opener.current;
    panel.current?.querySelector<HTMLElement>("a,button")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key !== "Tab" || !panel.current) return;
      const f = [...panel.current.querySelectorAll<HTMLElement>("a,button")];
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener("keydown", key);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", key);
      document.body.style.overflow = "";
      (prev ?? back)?.focus();
    };
  }, [open]);
  return (
    <>
      <nav aria-label="Main" className="nav-tabs">
        {PRIMARY.map((i) => (
          <Link key={i.to} to={i.to} className="nav-tab" data-active={isActive(pathname, i)}>
            <Icon name={i.icon} size={22} />
            <span>{i.label}</span>
          </Link>
        ))}
        <button
          ref={opener}
          type="button"
          className="nav-tab"
          data-active={!primaryHere(pathname)}
          aria-expanded={open}
          aria-controls="phone-menu"
          onClick={() => setOpen(true)}
        >
          <Icon name="menu" size={22} />
          <span>More</span>
        </button>
      </nav>
      {open && (
        <div className="nav-drawer-wrap" onClick={() => setOpen(false)}>
          <div
            id="phone-menu"
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label="More places"
            className="nav-drawer"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <p className="nav-drawer-title">More</p>
              <button type="button" className="nav-close" onClick={() => setOpen(false)}>
                <Icon name="close" size={20} />
                <span className="sr-only">Close menu</span>
              </button>
            </div>
            <MoreGroups pathname={pathname} link="nav-drawer-link" />
          </div>
        </div>
      )}
    </>
  );
}

export type IconName =
  | "home"
  | "map"
  | "list"
  | "cards"
  | "box"
  | "sword"
  | "scroll"
  | "flame"
  | "chart"
  | "tree"
  | "eye"
  | "clock"
  | "book"
  | "doc"
  | "news"
  | "spark"
  | "cloud"
  | "gear"
  | "menu"
  | "close"
  | "down";

const PATHS: Record<IconName, ReactNode> = {
  home: <path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  map: <path d="M9 4l-6 2v14l6-2 6 2 6-2V4l-6 2-6-2zm0 0v14m6-12v14" />,
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  cards: <path d="M4 7h12v13H4zM8 4h12v13" />,
  box: <path d="M3 7l9-4 9 4-9 4-9-4zm0 0v10l9 4 9-4V7M12 11v10" />,
  sword: <path d="M14.5 3H21v6.5L10 20.5 3.5 14zM6 15l-3 3 3 3 3-3M13 6l5 5" />,
  scroll: (
    <path d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7M6 3a2 2 0 0 0-2 2v2h4M6 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2M11 8h5M11 12h5" />
  ),
  flame: <path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-3-1-5 1-8z" />,
  chart: <path d="M4 20V10m6 10V4m6 16v-7m5 7H3" />,
  tree: <path d="M12 3v18M12 9l-5-3M12 9l5-3M12 15l-6-3M12 15l6-3" />,
  eye: <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />,
  clock: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-13v5l3 2" />,
  book: (
    <path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zm16 0h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z" />
  ),
  doc: <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6" />,
  news: <path d="M4 5h13v14H6a2 2 0 0 1-2-2zm13 4h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5" />,
  spark: <path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />,
  cloud: <path d="M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.5 2A3 3 0 0 0 7 18z" />,
  gear: (
    <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2.2-1.3L14.4 3h-4l-.4 2.4a7.5 7.5 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2.2 1.3l.4 2.4h4l.4-2.4a7.5 7.5 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3z" />
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  down: <path d="M6 9l6 6 6-6" />,
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
    >
      {PATHS[name]}
    </svg>
  );
}
