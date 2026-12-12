import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import {
  WORLDS,
  battleOn,
  getIntensity,
  getTheme,
  getWorld,
  isPlain,
  setBattle,
  setIntensity,
  setPlain,
  setSound,
  setTheme,
  setWorld,
  soundOn,
  type Intensity,
  type Theme,
  type World,
} from "../lib/appearance";
import { api } from "../lib/api";
import { play } from "../lib/sound";
import { Boss, BOSSES, CAST, Character, type BossId, type CastId } from "./Cast";
import { CustomPicture, setSlot, useCustomCharacters, useSlot, type Slot } from "./Avatar";
import { Card, ErrorNote } from "./ui";
import { BattleDemo } from "./Battle";

const pick = (on: boolean) =>
  `min-h-11 rounded-xl border px-3 py-2 text-left text-sm ${on ? "border-brand bg-blue-50 font-medium text-brand" : "border-line hover:border-brand"}`;

function Choice<T extends string>({
  legend,
  value,
  options,
  onPick,
  cols = "grid-cols-3",
}: {
  legend: string;
  value: T;
  options: readonly (readonly [T, string, string?])[];
  onPick: (v: T) => void;
  cols?: string;
}) {
  return (
    <fieldset className="mt-3 min-w-0">
      <legend className="text-sm font-medium">{legend}</legend>
      <div className={`mt-1 grid gap-2 ${cols}`}>
        {options.map(([v, label, sub]) => (
          <button
            key={v}
            type="button"
            aria-pressed={value === v}
            onClick={() => onPick(v)}
            className={pick(value === v)}
          >
            <span className="block">{label}</span>
            {sub && <span className="block text-xs font-normal text-muted">{sub}</span>}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Toggle({
  checked,
  onChange,
  title,
  sub,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  sub: string;
}) {
  return (
    <label className="mt-2 flex min-h-11 items-start gap-3">
      <input
        type="checkbox"
        className="mt-1 h-5 w-5"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted">{sub}</span>
      </span>
    </label>
  );
}

/** Theme, world, effects, sound and plain mode (PRD 15.1, GAME-06). Saved on this device. */
export function AppearanceCard() {
  const [theme, setThemeState] = useState<Theme>(getTheme());
  const [world, setWorldState] = useState<World>(getWorld());
  const [fx, setFx] = useState<Intensity>(getIntensity());
  const [plain, setPlainState] = useState(isPlain());
  const [sound, setSoundState] = useState(soundOn());
  const [battle, setBattleState] = useState(battleOn());
  return (
    <Card className="mt-4" id="appearance">
      <h2 className="font-semibold">Appearance</h2>
      <Choice
        legend="Light or dark"
        value={theme}
        options={[
          ["system", "Same as device"],
          ["light", "Light"],
          ["dark", "Dark"],
        ]}
        onPick={(v) => {
          setTheme(v);
          setThemeState(v);
        }}
      />
      <Choice
        legend="World"
        value={world}
        cols="grid-cols-2 sm:grid-cols-4"
        options={WORLDS.map((w) => [w.id, w.label, w.sub] as const)}
        onPick={(v) => {
          setWorld(v);
          setWorldState(v);
        }}
      />
      <Choice
        legend="Effects"
        value={fx}
        options={[
          ["full", "Full", "Moving scenes, glow, fights"],
          ["light", "Light", "Still scenes, no motion"],
          ["off", "Off", "Plain screens"],
        ]}
        onPick={(v) => {
          setIntensity(v);
          setFx(v);
        }}
      />
      <p className="mt-1 text-xs text-muted">
        If your device asks for less motion, everything stays still whatever you pick here.
      </p>
      <Toggle
        checked={battle}
        onChange={(v) => {
          setBattle(v);
          setBattleState(v);
        }}
        title="Battle mode in mocks"
        sub="Your fighter battles a boss above the questions. Off keeps mocks still, like the real exam. Boss tests always battle."
      />
      <Toggle
        checked={sound}
        onChange={(v) => {
          setSound(v);
          setSoundState(v);
          if (v) play("correct");
        }}
        title="Game sounds"
        sub="Little beeps for right, wrong and wins. Off by default."
      />
      <Toggle
        checked={plain}
        onChange={(v) => {
          setPlain(v);
          setPlainState(v);
        }}
        title="Plain mode"
        sub="Hide characters, levels, XP and quests, and turn every effect off."
      />
    </Card>
  );
}

const SLOTS: { slot: Slot; label: string; sub: string }[] = [
  { slot: "companion", label: "Companion", sub: "On Today and after each practice answer" },
  { slot: "fighter", label: "Fighter", sub: "Your side in boss tests and Battle-mode mocks" },
  { slot: "boss", label: "Boss", sub: "Who you fight" },
];

function SlotPicker({ slot, label, sub }: { slot: Slot; label: string; sub: string }) {
  const value = useSlot(slot);
  const custom = useCustomCharacters();
  const options: { id: string; name: string; art: ReactNode }[] =
    slot === "boss"
      ? [
          {
            id: "auto",
            name: "Changes by chapter",
            art: <Boss id="inko" mood="idle" size={48} pose="none" />,
          },
          ...(Object.keys(BOSSES) as BossId[]).map((id) => ({
            id,
            name: BOSSES[id].name.split(" the ")[0]!,
            art: <Boss id={id} mood="idle" size={48} pose="none" />,
          })),
        ]
      : (Object.keys(CAST) as CastId[]).map((id) => ({
          id,
          name: `${CAST[id].name} · ${CAST[id].role}`,
          art: <Character id={id} mood="happy" size={48} pose="none" />,
        }));
  for (const c of custom.data?.characters ?? [])
    options.push({
      id: `custom:${c.id}`,
      name: c.name,
      art: <CustomPicture c={c} size={48} pose="none" />,
    });
  return (
    <fieldset className="mt-3 min-w-0">
      <legend className="text-sm font-medium">
        {label} <span className="font-normal text-muted">· {sub}</span>
      </legend>
      <div className="mt-1 flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={value === o.id}
            onClick={() => setSlot(slot, o.id)}
            className={`${pick(value === o.id)} flex items-center gap-2`}
          >
            {o.art}
            <span>{o.name}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Pick who appears where, and add your own character pictures (kept only on this PC). */
export function CharactersCard() {
  const qc = useQueryClient();
  const custom = useCustomCharacters();
  const [name, setName] = useState("");
  const done = () => void qc.invalidateQueries({ queryKey: ["custom-characters"] });
  const add = useMutation({
    mutationFn: (f: File) =>
      api.addCustomCharacter(name.trim() || f.name.replace(/\.\w+$/, "").slice(0, 40), f),
    onSuccess: () => {
      setName("");
      done();
    },
  });
  const update = useMutation({
    mutationFn: (v: { id: string; scale?: number; offsetX?: number; offsetY?: number }) =>
      api.updateCustomCharacter(v.id, {
        scale: v.scale,
        offsetX: v.offsetX,
        offsetY: v.offsetY,
      }),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: api.deleteCustomCharacter, onSuccess: done });
  const own = custom.data?.characters ?? [];
  return (
    <Card className="mt-4" id="characters">
      <h2 className="font-semibold">My characters</h2>
      <p className="mt-1 text-xs text-muted">
        The cast is original to StudyOS. You can also add your own pictures: they are saved only on
        this PC (D:\AceIt\storage\characters), shown only in this app, and never uploaded or sent to
        an AI.
      </p>
      {SLOTS.map((s) => (
        <SlotPicker key={s.slot} {...s} />
      ))}
      <details className="mt-3">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-brand">
          Preview a battle
        </summary>
        <BattleDemo />
      </details>
      <div className="mt-4 rounded-xl border border-dashed border-line p-3">
        <h3 className="text-sm font-medium">Add a picture</h3>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="char-name">
            Name for the picture
          </label>
          <input
            id="char-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name (optional)"
            maxLength={40}
            className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-sm"
          />
          <label className="btn-fx inline-flex min-h-11 cursor-pointer items-center rounded-md border border-line bg-surface px-4 text-sm font-medium">
            Choose PNG, JPG or WebP
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) add.mutate(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <p className="mt-1 text-xs text-muted">
          Up to 5 MB. A transparent background looks best but is not needed. Then pick it above as
          companion, fighter or boss.
        </p>
        {add.error && <ErrorNote error={add.error} />}
      </div>
      {own.length > 0 && (
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {own.map((c) => (
            <li key={c.id} className="rounded-xl border border-line p-3 text-sm">
              <div className="flex items-center gap-3">
                <CustomPicture c={c} size={72} pose="none" />
                <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                <button
                  className="min-h-11 px-2 text-xs text-bad underline"
                  onClick={() => {
                    if (confirm(`Delete the picture “${c.name}” from this PC?`))
                      remove.mutate(c.id);
                  }}
                >
                  Delete
                </button>
              </div>
              {(
                [
                  ["scale", "Zoom", 0.5, 3, 0.05],
                  ["offsetX", "Left / right", -50, 50, 1],
                  ["offsetY", "Up / down", -50, 50, 1],
                ] as const
              ).map(([k, label, min, max, step]) => (
                <label key={k} className="mt-1 flex min-h-11 items-center gap-2 text-xs">
                  <span className="w-20 shrink-0">{label}</span>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    defaultValue={c[k]}
                    onPointerUp={(e) =>
                      update.mutate({ id: c.id, [k]: Number((e.target as HTMLInputElement).value) })
                    }
                    onKeyUp={(e) =>
                      update.mutate({ id: c.id, [k]: Number((e.target as HTMLInputElement).value) })
                    }
                    className="min-w-0 flex-1"
                  />
                </label>
              ))}
            </li>
          ))}
        </ul>
      )}
      {(update.error || remove.error) && <ErrorNote error={update.error ?? remove.error} />}
    </Card>
  );
}
