/**
 * Anime moments over the whole screen:
 * - cut-in: a slanted panel slides across with your partner's picture, speed
 *   lines and a short line ("3 in a row!", "Level up!", "Critical hit!");
 * - impact: a white/ember flash and a short screen shake.
 *
 * Fire one from anywhere with fx({...}). Only with Full effects; reduced motion
 * and Plain mode skip it. Nothing here blocks clicks.
 */
import { useEffect, useState } from "react";
import { effectLevel } from "../lib/appearance";
import { Avatar, useSlot } from "./Avatar";
import { ART_CUTINS, ART_LAYERS, artUrl } from "../lib/art";
import { getWorld } from "../lib/appearance";

export type FxEvent =
  | { type: "cutin"; text: string; sub?: string; tone?: "win" | "hit" | "level" }
  | { type: "impact"; strong?: boolean }
  | { type: "hurt" };

/** Window event name; the backdrop listens too, so giants recoil on a hit. */
export const EVENT = "studyos-fx";

export function fx(e: FxEvent) {
  if (effectLevel() !== "full") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  window.dispatchEvent(new CustomEvent<FxEvent>(EVENT, { detail: e }));
}

/** Shake the page briefly (transform on <main> only, so fixed layers stay put). */
function shake(strong?: boolean) {
  const main = document.querySelector("main");
  if (!main) return;
  main.classList.remove("fx-shake", "fx-shake-strong");
  void (main as HTMLElement).offsetWidth;
  main.classList.add(strong ? "fx-shake-strong" : "fx-shake");
  window.setTimeout(() => main.classList.remove("fx-shake", "fx-shake-strong"), 450);
}

export function FxLayer() {
  const companion = useSlot("companion");
  const action = getWorld() === "scout" ? ART_CUTINS[companion] : undefined;
  const [cut, setCut] = useState<(FxEvent & { type: "cutin"; key: number }) | null>(null);
  const [flash, setFlash] = useState<{ key: number; strong?: boolean } | null>(null);
  const [hurt, setHurt] = useState<number | null>(null);
  const slash = getWorld() === "scout" ? ART_LAYERS.slash : undefined;
  useEffect(() => {
    let n = 0;
    const on = (ev: Event) => {
      const e = (ev as CustomEvent<FxEvent>).detail;
      n += 1;
      if (e.type === "impact") {
        setFlash({ key: n, strong: e.strong });
        shake(e.strong);
      } else if (e.type === "hurt") {
        setHurt(n);
        shake(false);
      } else setCut({ ...e, key: n });
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  useEffect(() => {
    if (!cut) return;
    const t = window.setTimeout(() => setCut(null), 1500);
    return () => window.clearTimeout(t);
  }, [cut]);
  useEffect(() => {
    if (hurt === null) return;
    const t = window.setTimeout(() => setHurt(null), 520);
    return () => window.clearTimeout(t);
  }, [hurt]);
  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 420);
    return () => window.clearTimeout(t);
  }, [flash]);
  return (
    <>
      {flash && (
        <div
          key={flash.key}
          aria-hidden
          className={`fx-flash ${flash.strong ? "fx-flash-strong" : ""}`}
        />
      )}
      {flash && slash && (
        <img key={`s${flash.key}`} className="fx-slash" src={artUrl(slash)} alt="" aria-hidden />
      )}
      {hurt !== null && <div key={hurt} aria-hidden className="fx-hurt" />}
      {cut && (
        <div
          key={cut.key}
          className={`fx-cutin fx-${cut.tone ?? "win"}`}
          role="status"
          aria-live="polite"
        >
          <div className="fx-band">
            {action && <img className="fx-art" src={artUrl(action)} alt="" aria-hidden />}
            <div className="fx-lines" aria-hidden />
            <div className={`fx-portrait ${action ? "hidden" : ""}`} aria-hidden>
              <Avatar
                slot="companion"
                mood={cut.tone === "hit" ? "fight" : "victory"}
                size={150}
                pose="none"
              />
            </div>
            <div className="fx-text">
              <strong>{cut.text}</strong>
              {cut.sub && <span>{cut.sub}</span>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
