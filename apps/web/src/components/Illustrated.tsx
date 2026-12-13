/**
 * Illustrated backgrounds: a real picture or a short looping video behind the
 * app, brought to life with a slow camera move, scroll parallax, flickering
 * light, a manga screentone and drifting embers. The picture comes from
 * Setup → My backgrounds (kept only where StudyOS runs) or, later, the
 * built-in art pack.
 *
 * With Light effects the picture stays still and a video shows its first
 * frame; with effects Off nothing is shown.
 */
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, type CustomBackgroundDto } from "../lib/api";
import type { SceneId } from "./Scene";
import { ARENA_ROTATION, ART_SCENES, BATTLE_SCENES, artUrl } from "../lib/art";
import { EVENT, type FxEvent } from "./Effects";
import type { World } from "../lib/appearance";

/** The picture for this screen: one made for this scene first, then one for "all". */
export function useBackgroundFor(
  scene: SceneId,
  enabled: boolean,
  world?: World,
): CustomBackgroundDto | null {
  const q = useQuery({
    queryKey: ["backgrounds"],
    queryFn: api.customBackgrounds,
    enabled,
    staleTime: 60_000,
    retry: false,
  });
  const list = q.data?.backgrounds ?? [];
  const own = list.find((b) => b.scene === scene) ?? list.find((b) => b.scene === "all");
  if (own) return own;
  // Then the built-in art pack in the Scout world.
  const art = world === "scout" ? ART_SCENES[scene] : undefined;
  if (!art) return null;
  return {
    id: `art-${scene}`,
    name: scene,
    kind: "image",
    scene,
    focusY: art.focusY,
    dim: 0.45,
    url: artUrl(
      scene === "arena"
        ? ARENA_ROTATION[Math.floor(Date.now() / 86_400_000) % ARENA_ROTATION.length]!
        : art.file,
    ),
    createdAt: "",
  };
}

export function IllustratedBackdrop({ bg, moving }: { bg: CustomBackgroundDto; moving: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (moving) void v.play().catch(() => undefined);
    else v.pause();
  }, [moving, bg.id]);
  const pos = `50% ${bg.focusY}%`;
  // Built-in battle backdrops get distant cannon flashes and flare up on a hit;
  // your own pictures are left as they are.
  const battle = moving && bg.id.startsWith("art-") && BATTLE_SCENES.includes(bg.scene as never);
  const [hit, setHit] = useState(0);
  useEffect(() => {
    if (!battle) return;
    const on = (ev: Event) => {
      const e = (ev as CustomEvent<FxEvent>).detail;
      if (e.type === "impact") setHit((h) => h + 1);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [battle]);
  return (
    <div className={`ill ${moving ? "ill-moving" : ""}`} data-kind={bg.kind}>
      <div className="ill-cam">
        {bg.kind === "video" ? (
          <video
            ref={video}
            key={bg.id}
            className="ill-media"
            src={bg.url}
            muted
            loop
            playsInline
            autoPlay={moving}
            preload="auto"
            style={{ objectPosition: pos }}
          />
        ) : (
          <img
            key={bg.id}
            className="ill-media"
            src={bg.url}
            alt=""
            decoding="async"
            style={{ objectPosition: pos }}
          />
        )}
      </div>
      {battle && (
        <div aria-hidden className="ill-battle">
          <span className="ill-cannon ill-cannon-1" />
          <span className="ill-cannon ill-cannon-2" />
          <span className="ill-cannon ill-cannon-3" />
          {hit > 0 && <span key={hit} className="ill-flare" />}
        </div>
      )}
      <div className="ill-light" />
      <div className="ill-tone" />
      <div className="ill-dim" style={{ opacity: bg.dim }} />
    </div>
  );
}
