import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, type CustomCharacterDto } from "../lib/api";
import { getCharacter } from "../lib/appearance";
import {
  BOSSES,
  Boss,
  CAST,
  Character,
  bossFor,
  isCastId,
  type BossId,
  type BossMood,
  type Pose,
} from "./Cast";
import type { Mood } from "./face";

/**
 * Who appears where: your companion (Today, reactions), your fighter (battles)
 * and the boss. Each is one of the original cast or a picture you added in
 * Setup → My characters ("custom:<id>"). Kept on this device.
 */
export type Slot = "companion" | "fighter" | "boss";
const KEYS: Record<Slot, string> = {
  companion: "studyos.character",
  fighter: "studyos.fighter",
  boss: "studyos.bossPick",
};
export function getSlot(slot: Slot): string {
  if (slot === "companion") return getCharacter();
  return localStorage.getItem(KEYS[slot]) ?? (slot === "fighter" ? getCharacter() : "auto");
}
export function setSlot(slot: Slot, value: string) {
  localStorage.setItem(KEYS[slot], value);
  window.dispatchEvent(new Event("studyos-character"));
}
export function useSlot(slot: Slot) {
  const [v, setV] = useState(() => getSlot(slot));
  useEffect(() => {
    const f = () => setV(getSlot(slot));
    window.addEventListener("studyos-character", f);
    return () => window.removeEventListener("studyos-character", f);
  }, [slot]);
  return v;
}

export function useCustomCharacters() {
  return useQuery({
    queryKey: ["custom-characters"],
    queryFn: api.customCharacters,
    staleTime: 60_000,
  });
}

/** A picture you added, cropped by its zoom and shift, moving with the same poses. */
export function CustomPicture({
  c,
  size,
  pose = "idle",
  flip,
  mood,
}: {
  c: CustomCharacterDto;
  size: number;
  pose?: Pose;
  flip?: boolean;
  mood?: string;
}) {
  return (
    <span
      className={`cast-pose cast-${pose} relative inline-block shrink-0 overflow-hidden rounded-2xl`}
      style={{ width: size, height: size }}
    >
      <img
        src={c.url}
        alt={`${c.name}${mood ? `, ${mood}` : ""}`}
        className="absolute inset-0 h-full w-full object-contain"
        style={{
          transform: `translate(${c.offsetX}%, ${c.offsetY}%) scale(${c.scale})${flip ? " scaleX(-1)" : ""}`,
          filter:
            mood === "hurt" || mood === "defeated" ? "grayscale(0.6) brightness(0.9)" : undefined,
        }}
        draggable={false}
      />
    </span>
  );
}

/** Your companion or fighter, falling back to Mira if a picture is missing. */
export function Avatar({
  slot,
  mood,
  size = 128,
  pose = "idle",
  flip,
}: {
  slot: "companion" | "fighter";
  mood: Mood;
  size?: number;
  pose?: Pose;
  flip?: boolean;
}) {
  const v = useSlot(slot);
  const custom = useCustomCharacters();
  if (v.startsWith("custom:")) {
    const c = custom.data?.characters.find((x) => `custom:${x.id}` === v);
    if (c) return <CustomPicture c={c} size={size} pose={pose} flip={flip} mood={mood} />;
  }
  return (
    <Character id={isCastId(v) ? v : "mira"} mood={mood} size={size} pose={pose} flip={flip} />
  );
}

/** The boss for a chapter: your chosen picture, or the original boss that chapter always meets. */
export function BossAvatar({
  chapterKey,
  mood,
  size = 128,
  pose = "idle",
}: {
  chapterKey: string;
  mood: BossMood;
  size?: number;
  pose?: Pose;
}) {
  const v = useSlot("boss");
  const custom = useCustomCharacters();
  if (v.startsWith("custom:")) {
    const c = custom.data?.characters.find((x) => `custom:${x.id}` === v);
    if (c) return <CustomPicture c={c} size={size} pose={pose} mood={mood} />;
  }
  const id = v in BOSSES ? (v as BossId) : bossFor(chapterKey);
  return <Boss id={id} mood={mood} size={size} pose={pose} />;
}

export function useFighterName(slot: "companion" | "fighter") {
  const v = useSlot(slot);
  const custom = useCustomCharacters();
  if (v.startsWith("custom:"))
    return custom.data?.characters.find((x) => `custom:${x.id}` === v)?.name ?? "Mira";
  return isCastId(v) ? CAST[v].name : "Mira";
}
