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
import { useEffect, useRef } from "react";
import { api, type CustomBackgroundDto } from "../lib/api";
import type { SceneId } from "./Scene";

/** The picture for this screen: one made for this scene first, then one for "all". */
export function useBackgroundFor(scene: SceneId, enabled: boolean): CustomBackgroundDto | null {
  const q = useQuery({
    queryKey: ["backgrounds"],
    queryFn: api.customBackgrounds,
    enabled,
    staleTime: 60_000,
    retry: false,
  });
  const list = q.data?.backgrounds ?? [];
  return list.find((b) => b.scene === scene) ?? list.find((b) => b.scene === "all") ?? null;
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
      <div className="ill-light" />
      <div className="ill-tone" />
      <div className="ill-dim" style={{ opacity: bg.dim }} />
    </div>
  );
}
