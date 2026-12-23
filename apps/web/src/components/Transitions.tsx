/**
 * Anime-style page transitions, played over the screen when you move between
 * pages: manga panels sliding across, an ink wipe, a speed-line cut, or a fade
 * with embers. Purely visual (no clicks blocked), under half a second, and
 * only with Full effects; reduced motion and Plain mode skip it. Moving
 * within a test never plays one.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFx } from "./Scene";

export type TransitionKind = "panels" | "ink" | "speed" | "embers";
const KINDS: TransitionKind[] = ["panels", "ink", "speed", "embers"];

/** Which transition for a move: tests open with a speed cut, the rest take turns. */
export function pickTransition(to: string, n: number): TransitionKind {
  if (/^\/(attempt|exam)/.test(to)) return "speed";
  if (to === "/mistakes") return "ink";
  return KINDS[n % KINDS.length]!;
}

export function PageTransition({ pathname }: { pathname: string }) {
  const { level, world } = useFx();
  const [play, setPlay] = useState<{ kind: TransitionKind; key: number } | null>(null);
  const first = useRef(true);
  const count = useRef(0);
  const last = useRef(pathname);
  // Layout effect: the sweep starts in the same frame as the new page, never after it.
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const from = last.current;
    last.current = pathname;
    if (from === pathname) return;
    if (level !== "full") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Inside a test the questions must stay put.
    if (from.startsWith("/attempt") && pathname.startsWith("/attempt")) return;
    count.current += 1;
    setPlay({ kind: pickTransition(pathname, count.current), key: count.current });
  }, [pathname, level]);
  useEffect(() => {
    if (!play) return;
    const t = window.setTimeout(() => setPlay(null), 620);
    return () => window.clearTimeout(t);
  }, [play]);
  if (!play) return null;
  return (
    <div key={play.key} aria-hidden className={`pt pt-${play.kind}`} data-world={world}>
      {play.kind === "panels" && (
        <>
          <span className="pt-panel" style={{ animationDelay: "0ms" }} />
          <span className="pt-panel" style={{ animationDelay: "60ms" }} />
          <span className="pt-panel" style={{ animationDelay: "120ms" }} />
        </>
      )}
      {play.kind === "ink" && (
        <svg className="pt-ink" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice">
          <path d="M50 8 C70 6 88 20 92 40 C98 60 86 84 64 92 C44 98 18 90 10 68 C2 46 20 10 50 8Z M84 16 a5 5 0 1 0 0.1 0 M14 86 a4 4 0 1 0 0.1 0 M90 80 a3 3 0 1 0 0.1 0" />
        </svg>
      )}
      {play.kind === "speed" && (
        <svg className="pt-speed" viewBox="-50 -50 100 100" preserveAspectRatio="xMidYMid slice">
          {Array.from({ length: 36 }, (_, i) => {
            const a = (i / 36) * Math.PI * 2 + (i % 3) * 0.03;
            const r1 = 14 + (i % 4) * 4;
            return (
              <path
                key={i}
                d={`M${Math.cos(a) * r1} ${Math.sin(a) * r1} L${Math.cos(a - 0.025) * 90} ${Math.sin(a - 0.025) * 90} L${Math.cos(a + 0.025) * 90} ${Math.sin(a + 0.025) * 90}Z`}
              />
            );
          })}
        </svg>
      )}
      {play.kind === "embers" && (
        <>
          <span className="pt-fade" />
          {Array.from({ length: 14 }, (_, i) => (
            <span
              key={i}
              className="pt-ember"
              style={{
                left: `${(i * 37) % 100}%`,
                animationDelay: `${(i % 5) * 40}ms`,
                ["--dx" as string]: `${((i % 7) - 3) * 18}px`,
              }}
            />
          ))}
        </>
      )}
    </div>
  );
}
