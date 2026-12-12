/**
 * Small game sounds, made in the browser (no sound files). Off by default;
 * Setup → Appearance turns them on. Silent when effects are off.
 */
import { effectLevel, soundOn } from "./appearance";

let ctx: AudioContext | null = null;
type Kind = "correct" | "wrong" | "hit" | "win" | "lose" | "level";
const NOTES: Record<Kind, [number, number][]> = {
  correct: [
    [660, 0.08],
    [880, 0.12],
  ],
  wrong: [
    [300, 0.12],
    [220, 0.16],
  ],
  hit: [
    [180, 0.06],
    [120, 0.08],
  ],
  win: [
    [523, 0.1],
    [659, 0.1],
    [784, 0.1],
    [1047, 0.22],
  ],
  lose: [
    [392, 0.14],
    [330, 0.14],
    [262, 0.24],
  ],
  level: [
    [784, 0.08],
    [988, 0.08],
    [1175, 0.18],
  ],
};

export function play(kind: Kind) {
  if (!soundOn() || effectLevel() === "off") return;
  try {
    ctx ??= new AudioContext();
    let t = ctx.currentTime;
    for (const [f, d] of NOTES[kind]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = kind === "hit" ? "square" : "triangle";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + d + 0.02);
      t += d;
    }
  } catch {
    // No sound support: stay quiet.
  }
}
