import { useState } from "react";
import {
  getStyle,
  getTheme,
  isPlain,
  setPlain,
  setStyle,
  setTheme,
  type Style,
  type Theme,
} from "../lib/appearance";
import { Mira } from "./Companion";
import { Card } from "./ui";

/** Light or dark, and plain mode without XP (PRD 15.1, GAME-06). Saved on this device. */
export function AppearanceCard() {
  const [theme, setThemeState] = useState<Theme>(getTheme());
  const [plain, setPlainState] = useState(isPlain());
  const [style, setStyleState] = useState<Style>(getStyle());
  return (
    <Card className="mt-4">
      <h2 className="font-semibold">Appearance</h2>
      <fieldset className="mt-2 min-w-0">
        <legend className="text-sm font-medium">Theme</legend>
        <div className="mt-1 grid grid-cols-3 gap-2">
          {(
            [
              ["system", "Same as device"],
              ["light", "Light"],
              ["dark", "Dark"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              aria-pressed={theme === v}
              onClick={() => {
                setTheme(v);
                setThemeState(v);
              }}
              className={`min-h-11 rounded-md border px-2 text-sm ${theme === v ? "border-brand bg-blue-50 font-medium text-brand" : "border-line hover:border-brand"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="mt-3 min-w-0">
        <legend className="text-sm font-medium">Style</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          {(
            [
              ["anime", "Anime", "Pastel colours and Mira, your study companion on Today"],
              ["classic", "Classic", "The plain blue look, no companion"],
            ] as const
          ).map(([v, label, sub]) => (
            <button
              key={v}
              type="button"
              aria-pressed={style === v}
              onClick={() => {
                setStyle(v);
                setStyleState(v);
              }}
              className={`flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 text-left text-sm ${style === v ? "border-brand bg-blue-50" : "border-line hover:border-brand"}`}
            >
              {v === "anime" && <Mira mood="happy" size={44} />}
              <span>
                <span className={`block ${style === v ? "font-medium text-brand" : ""}`}>
                  {label}
                </span>
                <span className="block text-xs text-muted">{sub}</span>
              </span>
            </button>
          ))}
        </div>
      </fieldset>
      <label className="mt-3 flex min-h-11 items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-5 w-5"
          checked={plain}
          onChange={(e) => {
            setPlain(e.target.checked);
            setPlainState(e.target.checked);
          }}
        />
        <span>
          <span className="block text-sm font-medium">Plain mode</span>
          <span className="block text-xs text-muted">
            Hide the companion, levels, XP and quests.
          </span>
        </span>
      </label>
    </Card>
  );
}
